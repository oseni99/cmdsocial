import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const DEFAULT_APP_URL = "http://127.0.0.1:3000";
const THREADS_AUTHORIZE_ENDPOINT = "https://threads.net/oauth/authorize";
const THREADS_TOKEN_ENDPOINT = "https://graph.threads.net/oauth/access_token";
const THREADS_LONG_LIVED_TOKEN_ENDPOINT = "https://graph.threads.net/access_token";
const THREADS_ME_ENDPOINT = "https://graph.threads.net/me?fields=id,username,name";
const THREADS_STATE_MAX_AGE_SECONDS = 60 * 10;

export const THREADS_OAUTH_SCOPES = ["threads_basic", "threads_content_publish"] as const;

type ThreadsGraphErrorPayload = {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    fbtrace_id?: string;
  };
};

type ThreadsShortLivedTokenResponse = ThreadsGraphErrorPayload & {
  access_token?: string;
  user_id?: string;
};

type ThreadsLongLivedTokenResponse = ThreadsGraphErrorPayload & {
  access_token?: string;
  token_type?: string;
  expires_in?: number;
};

type ThreadsUserResponse = ThreadsGraphErrorPayload & {
  id?: string;
  username?: string;
  name?: string;
};

export type ThreadsAuthenticatedUser = {
  id: string;
  username: string | null;
  name: string | null;
};

export type ThreadsOAuthTokens = {
  accessToken: string;
  refreshToken: null;
  tokenExpiresAt: Date | null;
  scope: string | null;
};

type ThreadsStatePayload = {
  iat: number;
  nonce: string;
};

export class ThreadsOAuthError extends Error {
  code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = "ThreadsOAuthError";
    this.code = code;
  }
}

function getThreadsClientConfig() {
  return {
    appId: process.env.THREADS_APP_ID?.trim() || null,
    appSecret: process.env.THREADS_APP_SECRET?.trim() || null,
  };
}

function getPrimaryAppUrl() {
  const configuredAppUrl = process.env.APP_URL?.trim();

  if (!configuredAppUrl) {
    return DEFAULT_APP_URL;
  }

  return configuredAppUrl.replace(/\/$/, "");
}

function getConfiguredThreadsCallbackAppUrl() {
  const configuredThreadsAppUrl = process.env.THREADS_APP_URL?.trim();

  if (configuredThreadsAppUrl) {
    return configuredThreadsAppUrl.replace(/\/$/, "");
  }

  return getPrimaryAppUrl();
}

function getThreadsStateSecret() {
  const { appSecret } = getThreadsClientConfig();

  if (!appSecret) {
    throw new ThreadsOAuthError(
      "THREADS_APP_SECRET is missing. Add it before starting the Threads connect flow.",
      "threads_app_secret_missing",
    );
  }

  return appSecret;
}

function buildThreadsErrorMessage(
  fallback: string,
  payload?:
    | ThreadsGraphErrorPayload
    | ThreadsShortLivedTokenResponse
    | ThreadsLongLivedTokenResponse
    | ThreadsUserResponse
    | null,
) {
  return payload?.error?.message || fallback;
}

export function getConfiguredThreadsConnectAppUrl() {
  return getConfiguredThreadsCallbackAppUrl();
}

export function getThreadsCallbackUrl(requestUrl: string) {
  const callbackUrl = new URL("/api/auth/threads/callback", getConfiguredThreadsCallbackAppUrl());

  if (!process.env.APP_URL && !process.env.THREADS_APP_URL) {
    const requestBase = new URL(requestUrl);
    callbackUrl.host = requestBase.host;
    callbackUrl.protocol = requestBase.protocol;
  }

  return callbackUrl.toString();
}

export function getDisplayedThreadsCallbackUrl() {
  return new URL("/api/auth/threads/callback", getConfiguredThreadsCallbackAppUrl()).toString();
}

export function getThreadsConnectStartUrl() {
  return new URL("/api/auth/threads/start", getPrimaryAppUrl()).toString();
}

export function getThreadsConnectionsReturnUrl() {
  return new URL("/connections", getPrimaryAppUrl()).toString();
}

function encodeThreadsStatePayload(payload: ThreadsStatePayload) {
  return Buffer.from(JSON.stringify(payload)).toString("base64url");
}

function signThreadsStatePayload(encodedPayload: string) {
  return createHmac("sha256", getThreadsStateSecret())
    .update(encodedPayload)
    .digest("base64url");
}

export function createThreadsStateToken(now = new Date()) {
  const payload = encodeThreadsStatePayload({
    iat: Math.floor(now.getTime() / 1000),
    nonce: randomBytes(24).toString("base64url"),
  });
  const signature = signThreadsStatePayload(payload);

  return `${payload}.${signature}`;
}

export function validateThreadsStateToken(state: string, now = new Date()) {
  const [encodedPayload, encodedSignature, ...remainder] = state.split(".");

  if (!encodedPayload || !encodedSignature || remainder.length > 0) {
    return false;
  }

  const expectedSignature = signThreadsStatePayload(encodedPayload);
  const providedSignatureBuffer = Buffer.from(encodedSignature);
  const expectedSignatureBuffer = Buffer.from(expectedSignature);

  if (
    providedSignatureBuffer.length !== expectedSignatureBuffer.length ||
    !timingSafeEqual(providedSignatureBuffer, expectedSignatureBuffer)
  ) {
    return false;
  }

  let payload: ThreadsStatePayload;

  try {
    payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8")) as ThreadsStatePayload;
  } catch {
    return false;
  }

  if (
    typeof payload.iat !== "number" ||
    !Number.isFinite(payload.iat) ||
    typeof payload.nonce !== "string" ||
    payload.nonce.length === 0
  ) {
    return false;
  }

  const tokenAgeSeconds = Math.floor(now.getTime() / 1000) - payload.iat;

  return tokenAgeSeconds >= 0 && tokenAgeSeconds <= THREADS_STATE_MAX_AGE_SECONDS;
}

export function createThreadsAuthorizationRequest(requestUrl: string) {
  const { appId } = getThreadsClientConfig();

  if (!appId) {
    throw new ThreadsOAuthError(
      "THREADS_APP_ID is missing. Add it before starting the Threads connect flow.",
      "threads_app_id_missing",
    );
  }

  const state = createThreadsStateToken();
  const authorizeUrl = new URL(THREADS_AUTHORIZE_ENDPOINT);

  authorizeUrl.searchParams.set("client_id", appId);
  authorizeUrl.searchParams.set("redirect_uri", getThreadsCallbackUrl(requestUrl));
  authorizeUrl.searchParams.set("scope", THREADS_OAUTH_SCOPES.join(","));
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("state", state);

  return {
    authorizeUrl: authorizeUrl.toString(),
    state,
  };
}

async function exchangeThreadsShortLivedAuthorizationCode(params: {
  code: string;
  requestUrl: string;
}) {
  const { appId, appSecret } = getThreadsClientConfig();

  if (!appId) {
    throw new ThreadsOAuthError(
      "THREADS_APP_ID is missing. Add it before completing the Threads connect flow.",
      "threads_app_id_missing",
    );
  }

  if (!appSecret) {
    throw new ThreadsOAuthError(
      "THREADS_APP_SECRET is missing. Add it before completing the Threads connect flow.",
      "threads_app_secret_missing",
    );
  }

  const tokenUrl = new URL(THREADS_TOKEN_ENDPOINT);
  tokenUrl.searchParams.set("client_id", appId);
  tokenUrl.searchParams.set("client_secret", appSecret);
  tokenUrl.searchParams.set("code", params.code);
  tokenUrl.searchParams.set("grant_type", "authorization_code");
  tokenUrl.searchParams.set("redirect_uri", getThreadsCallbackUrl(params.requestUrl));

  let response: Response;

  try {
    response = await fetch(tokenUrl.toString(), {
      method: "POST",
    });
  } catch {
    throw new ThreadsOAuthError(
      "The Threads token endpoint could not be reached. Try again when the network is available.",
      "threads_token_endpoint_unreachable",
    );
  }

  const payload = (await response.json().catch(() => null)) as ThreadsShortLivedTokenResponse | null;

  if (!response.ok || !payload?.access_token) {
    if (response.status === 400 || response.status === 401) {
      throw new ThreadsOAuthError(
        buildThreadsErrorMessage(
          "Threads rejected the authorization code. Start the connection flow again.",
          payload,
        ),
        "threads_authorization_code_rejected",
      );
    }

    if (response.status === 429 || response.status >= 500) {
      throw new ThreadsOAuthError(
        buildThreadsErrorMessage(
          "The Threads token exchange is temporarily unavailable. Try the connection again shortly.",
          payload,
        ),
        "threads_token_exchange_retryable",
      );
    }

    throw new ThreadsOAuthError(
      buildThreadsErrorMessage("Threads token exchange failed unexpectedly.", payload),
      "threads_token_exchange_failed",
    );
  }

  return payload.access_token;
}

async function exchangeThreadsLongLivedToken(shortLivedAccessToken: string) {
  const { appSecret } = getThreadsClientConfig();

  if (!appSecret) {
    throw new ThreadsOAuthError(
      "THREADS_APP_SECRET is missing. Add it before completing the Threads connect flow.",
      "threads_app_secret_missing",
    );
  }

  const exchangeUrl = new URL(THREADS_LONG_LIVED_TOKEN_ENDPOINT);
  exchangeUrl.searchParams.set("grant_type", "th_exchange_token");
  exchangeUrl.searchParams.set("client_secret", appSecret);
  exchangeUrl.searchParams.set("access_token", shortLivedAccessToken);

  let response: Response;

  try {
    response = await fetch(exchangeUrl.toString());
  } catch {
    throw new ThreadsOAuthError(
      "The Threads long-lived token endpoint could not be reached. Try again when the network is available.",
      "threads_long_lived_token_unreachable",
    );
  }

  const payload = (await response.json().catch(() => null)) as ThreadsLongLivedTokenResponse | null;

  if (!response.ok || !payload?.access_token) {
    if (response.status === 400 || response.status === 401) {
      throw new ThreadsOAuthError(
        buildThreadsErrorMessage(
          "Threads did not accept the short-lived access token for exchange.",
          payload,
        ),
        "threads_long_lived_token_rejected",
      );
    }

    if (response.status === 429 || response.status >= 500) {
      throw new ThreadsOAuthError(
        buildThreadsErrorMessage(
          "The Threads long-lived token exchange is temporarily unavailable. Try again shortly.",
          payload,
        ),
        "threads_long_lived_token_retryable",
      );
    }

    throw new ThreadsOAuthError(
      buildThreadsErrorMessage("Threads long-lived token exchange failed unexpectedly.", payload),
      "threads_long_lived_token_failed",
    );
  }

  return {
    accessToken: payload.access_token,
    tokenExpiresAt:
      typeof payload.expires_in === "number"
        ? new Date(Date.now() + payload.expires_in * 1000)
        : null,
  };
}

export async function exchangeThreadsAuthorizationCode(params: {
  code: string;
  requestUrl: string;
}) {
  const shortLivedAccessToken = await exchangeThreadsShortLivedAuthorizationCode(params);
  const longLivedToken = await exchangeThreadsLongLivedToken(shortLivedAccessToken);

  return {
    accessToken: longLivedToken.accessToken,
    refreshToken: null,
    tokenExpiresAt: longLivedToken.tokenExpiresAt,
    scope: THREADS_OAUTH_SCOPES.join(","),
  } satisfies ThreadsOAuthTokens;
}

export async function getAuthenticatedThreadsUser(accessToken: string) {
  let response: Response;

  try {
    response = await fetch(THREADS_ME_ENDPOINT, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch {
    throw new ThreadsOAuthError(
      "The Threads profile endpoint could not be reached. Try the connection again shortly.",
      "threads_profile_unreachable",
    );
  }

  const payload = (await response.json().catch(() => null)) as ThreadsUserResponse | null;

  if (!response.ok || !payload?.id) {
    if (response.status === 401) {
      throw new ThreadsOAuthError(
        buildThreadsErrorMessage(
          "Threads did not accept the access token returned by the connect flow.",
          payload,
        ),
        "threads_profile_unauthorized",
      );
    }

    if (response.status === 429 || response.status >= 500) {
      throw new ThreadsOAuthError(
        buildThreadsErrorMessage(
          "The Threads profile endpoint is temporarily unavailable. Try the connection again shortly.",
          payload,
        ),
        "threads_profile_retryable",
      );
    }

    throw new ThreadsOAuthError(
      buildThreadsErrorMessage("Threads profile lookup failed unexpectedly.", payload),
      "threads_profile_failed",
    );
  }

  return {
    id: payload.id,
    username: payload.username ?? null,
    name: payload.name ?? null,
  } satisfies ThreadsAuthenticatedUser;
}
