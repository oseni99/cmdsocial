import { createHash, randomBytes } from "node:crypto";

const DEFAULT_APP_URL = "http://127.0.0.1:3000";
const X_AUTHORIZE_ENDPOINT = "https://x.com/i/oauth2/authorize";
const X_TOKEN_ENDPOINT = "https://api.x.com/2/oauth2/token";
const X_ME_ENDPOINT = "https://api.x.com/2/users/me";

export const X_OAUTH_SCOPES = [
  "tweet.read",
  "tweet.write",
  "users.read",
  "offline.access",
  "media.write",
] as const;
export const X_OAUTH_COOKIE_STATE = "cmdsocial_x_oauth_state";
export const X_OAUTH_COOKIE_VERIFIER = "cmdsocial_x_oauth_code_verifier";

type XTokenResponse = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  token_type?: string;
  error?: string;
  error_description?: string;
};

type XApiErrors = {
  errors?: Array<{
    title?: string;
    type?: string;
    detail?: string;
    status?: number;
  }>;
};

type XAuthenticatedUserResponse = XApiErrors & {
  data?: {
    id?: string;
    name?: string;
    username?: string;
  };
};

export type XAuthenticatedUser = {
  id: string;
  name: string | null;
  username: string | null;
};

export type XOAuthTokens = {
  accessToken: string;
  refreshToken: string | null;
  tokenExpiresAt: Date | null;
  scope: string | null;
};

export type XOAuth1AccessTokens = {
  oauthToken: string;
  oauthTokenSecret: string;
  userId: string;
  screenName: string | null;
};

export class XOAuthError extends Error {
  code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = "XOAuthError";
    this.code = code;
  }
}

function getXClientConfig() {
  return {
    clientId: process.env.X_CLIENT_ID?.trim() || null,
    clientSecret: process.env.X_CLIENT_SECRET?.trim() || null,
  };
}

function getConfiguredAppUrl() {
  const configuredAppUrl = process.env.APP_URL?.trim();

  if (!configuredAppUrl) {
    return DEFAULT_APP_URL;
  }

  return configuredAppUrl.replace(/\/$/, "");
}

export function getConfiguredXAppUrl() {
  return getConfiguredAppUrl();
}

function buildXErrorMessage(
  fallback: string,
  payload?: XTokenResponse | XApiErrors | null,
) {
  if (!payload) {
    return fallback;
  }

  if ("errors" in payload && Array.isArray(payload.errors) && payload.errors[0]) {
    return payload.errors[0].detail || payload.errors[0].title || fallback;
  }

  if ("error_description" in payload && payload.error_description) {
    return payload.error_description;
  }

  if ("error" in payload && payload.error) {
    return payload.error;
  }

  return fallback;
}

function createCodeVerifier() {
  return randomBytes(48).toString("base64url");
}

function createCodeChallenge(codeVerifier: string) {
  return createHash("sha256").update(codeVerifier).digest("base64url");
}

export function getXCallbackUrl(requestUrl: string) {
  const callbackUrl = new URL("/api/auth/x/callback", getConfiguredAppUrl());

  if (!process.env.APP_URL) {
    callbackUrl.host = new URL(requestUrl).host;
    callbackUrl.protocol = new URL(requestUrl).protocol;
  }

  return callbackUrl.toString();
}

export function getDisplayedXCallbackUrl() {
  return new URL("/api/auth/x/callback", getConfiguredAppUrl()).toString();
}

export function getXConnectStartUrl() {
  return new URL("/api/auth/x/start", getConfiguredAppUrl()).toString();
}

export function createXAuthorizationRequest(requestUrl: string) {
  const { clientId } = getXClientConfig();

  if (!clientId) {
    throw new XOAuthError(
      "X_CLIENT_ID is missing. Add it before starting the X connect flow.",
      "x_client_id_missing",
    );
  }

  const state = randomBytes(24).toString("base64url");
  const codeVerifier = createCodeVerifier();
  const authorizeUrl = new URL(X_AUTHORIZE_ENDPOINT);

  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("client_id", clientId);
  authorizeUrl.searchParams.set("redirect_uri", getXCallbackUrl(requestUrl));
  authorizeUrl.searchParams.set("scope", X_OAUTH_SCOPES.join(" "));
  authorizeUrl.searchParams.set("state", state);
  authorizeUrl.searchParams.set("code_challenge", createCodeChallenge(codeVerifier));
  authorizeUrl.searchParams.set("code_challenge_method", "S256");

  return {
    authorizeUrl: authorizeUrl.toString(),
    state,
    codeVerifier,
  };
}


export async function exchangeXAuthorizationCode(params: {
  code: string;
  codeVerifier: string;
  requestUrl: string;
}) {
  const { clientId, clientSecret } = getXClientConfig();

  if (!clientId) {
    throw new XOAuthError(
      "X_CLIENT_ID is missing. Add it before completing the X connect flow.",
      "x_client_id_missing",
    );
  }

  const body = new URLSearchParams({
    code: params.code,
    grant_type: "authorization_code",
    redirect_uri: getXCallbackUrl(params.requestUrl),
    code_verifier: params.codeVerifier,
  });

  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
  };

  if (clientSecret) {
    headers.Authorization = `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`;
  } else {
    body.set("client_id", clientId);
  }

  let response: Response;

  try {
    response = await fetch(X_TOKEN_ENDPOINT, {
      method: "POST",
      headers,
      body,
    });
  } catch {
    throw new XOAuthError(
      "The X token endpoint could not be reached. Try again when the network is available.",
      "x_token_endpoint_unreachable",
    );
  }

  const payload = (await response.json().catch(() => null)) as XTokenResponse | null;

  if (!response.ok || !payload?.access_token) {
    if (response.status === 400 || response.status === 401) {
      throw new XOAuthError(
        buildXErrorMessage(
          "X rejected the authorization code. Start the connection flow again.",
          payload,
        ),
        "x_authorization_code_rejected",
      );
    }

    if (response.status === 429 || response.status >= 500) {
      throw new XOAuthError(
        buildXErrorMessage(
          "The X token exchange is temporarily unavailable. Try the connection again shortly.",
          payload,
        ),
        "x_token_exchange_retryable",
      );
    }

    throw new XOAuthError(
      buildXErrorMessage("X token exchange failed unexpectedly.", payload),
      "x_token_exchange_failed",
    );
  }

  return {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token ?? null,
    tokenExpiresAt:
      typeof payload.expires_in === "number"
        ? new Date(Date.now() + payload.expires_in * 1000)
        : null,
    scope: payload.scope ?? null,
  } satisfies XOAuthTokens;
}

export async function getAuthenticatedXUser(accessToken: string) {
  let response: Response;

  try {
    response = await fetch(X_ME_ENDPOINT, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch {
    throw new XOAuthError(
      "The X user lookup endpoint could not be reached. Try the connection again shortly.",
      "x_user_lookup_unreachable",
    );
  }

  const payload = (await response.json().catch(() => null)) as XAuthenticatedUserResponse | null;

  if (!response.ok || !payload?.data?.id) {
    if (response.status === 401) {
      throw new XOAuthError(
        buildXErrorMessage(
          "X did not accept the access token returned by the connect flow.",
          payload,
        ),
        "x_user_lookup_unauthorized",
      );
    }

    if (response.status === 429 || response.status >= 500) {
      throw new XOAuthError(
        buildXErrorMessage(
          "X user lookup is temporarily unavailable. Try the connection again shortly.",
          payload,
        ),
        "x_user_lookup_retryable",
      );
    }

    throw new XOAuthError(
      buildXErrorMessage("X user lookup failed unexpectedly.", payload),
      "x_user_lookup_failed",
    );
  }

  return {
    id: payload.data.id,
    name: payload.data.name ?? null,
    username: payload.data.username ?? null,
  } satisfies XAuthenticatedUser;
}
