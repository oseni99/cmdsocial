import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const DEFAULT_APP_URL = "http://127.0.0.1:3000";
const TIKTOK_AUTHORIZE_ENDPOINT = "https://www.tiktok.com/v2/auth/authorize/";
const TIKTOK_TOKEN_ENDPOINT = "https://open.tiktokapis.com/v2/oauth/token/";
const TIKTOK_USER_INFO_ENDPOINT = "https://open.tiktokapis.com/v2/user/info/";
const TIKTOK_STATE_MAX_AGE_SECONDS = 60 * 10;

export const TIKTOK_OAUTH_SCOPES = ["user.info.basic", "video.publish"] as const;

type TikTokTokenResponse = {
  access_token?: string;
  expires_in?: number;
  open_id?: string;
  refresh_expires_in?: number;
  refresh_token?: string;
  scope?: string;
  token_type?: string;
  error?: string;
  error_description?: string;
  log_id?: string;
};

type TikTokUserInfoResponse = {
  data?: {
    user?: {
      open_id?: string;
      display_name?: string;
      avatar_url?: string;
    };
  };
  error?: {
    code?: string;
    message?: string;
    log_id?: string;
  };
};

type TikTokStatePayload = {
  iat: number;
  nonce: string;
  codeVerifier: string;
};

export type TikTokAuthenticatedUser = {
  id: string;
  displayName: string | null;
  avatarUrl: string | null;
};

export type TikTokOAuthTokens = {
  accessToken: string;
  refreshToken: string | null;
  tokenExpiresAt: Date | null;
  refreshTokenExpiresAt: Date | null;
  scope: string | null;
  openId: string;
};

export class TikTokOAuthError extends Error {
  code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = "TikTokOAuthError";
    this.code = code;
  }
}

function getTikTokClientConfig() {
  return {
    clientKey: process.env.TIKTOK_CLIENT_KEY?.trim() || null,
    clientSecret: process.env.TIKTOK_CLIENT_SECRET?.trim() || null,
  };
}

function getPrimaryAppUrl() {
  const configuredAppUrl = process.env.APP_URL?.trim();

  if (!configuredAppUrl) {
    return DEFAULT_APP_URL;
  }

  return configuredAppUrl.replace(/\/$/, "");
}

function getConfiguredTikTokCallbackAppUrl() {
  const configuredTikTokAppUrl = process.env.TIKTOK_APP_URL?.trim();

  if (configuredTikTokAppUrl) {
    return configuredTikTokAppUrl.replace(/\/$/, "");
  }

  return getPrimaryAppUrl();
}

function getTikTokStateSecret() {
  const { clientSecret } = getTikTokClientConfig();

  if (!clientSecret) {
    throw new TikTokOAuthError(
      "TIKTOK_CLIENT_SECRET is missing. Add it before starting the TikTok connect flow.",
      "tiktok_client_secret_missing",
    );
  }

  return clientSecret;
}

function encodeTikTokStatePayload(payload: TikTokStatePayload) {
  return Buffer.from(JSON.stringify(payload)).toString("base64url");
}

function signTikTokStatePayload(encodedPayload: string) {
  return createHmac("sha256", getTikTokStateSecret())
    .update(encodedPayload)
    .digest("base64url");
}

function createTikTokCodeVerifier() {
  return randomBytes(32).toString("base64url");
}

function createTikTokCodeChallenge(codeVerifier: string) {
  return createHash("sha256").update(codeVerifier).digest("base64url");
}

function buildTikTokErrorMessage(
  fallback: string,
  payload?: TikTokTokenResponse | TikTokUserInfoResponse | null,
) {
  if (
    payload &&
    "error_description" in payload &&
    typeof payload.error_description === "string" &&
    payload.error_description.length > 0
  ) {
    return payload.error_description;
  }

  if (
    payload?.error &&
    typeof payload.error === "object" &&
    typeof payload.error.message === "string" &&
    payload.error.message.length > 0
  ) {
    return payload.error.message;
  }

  return fallback;
}

export function getConfiguredTikTokConnectAppUrl() {
  return getConfiguredTikTokCallbackAppUrl();
}

export function getTikTokCallbackUrl(requestUrl: string) {
  const callbackUrl = new URL("/api/auth/tiktok/callback", getConfiguredTikTokCallbackAppUrl());

  if (!process.env.APP_URL && !process.env.TIKTOK_APP_URL) {
    const requestBase = new URL(requestUrl);
    callbackUrl.host = requestBase.host;
    callbackUrl.protocol = requestBase.protocol;
  }

  return callbackUrl.toString();
}

export function getDisplayedTikTokCallbackUrl() {
  return new URL("/api/auth/tiktok/callback", getConfiguredTikTokCallbackAppUrl()).toString();
}

export function getTikTokConnectStartUrl() {
  return new URL("/api/auth/tiktok/start", getPrimaryAppUrl()).toString();
}

export function getTikTokConnectionsReturnUrl() {
  return new URL("/connections", getPrimaryAppUrl()).toString();
}

export function createTikTokStateToken(codeVerifier: string, now = new Date()) {
  const payload = encodeTikTokStatePayload({
    iat: Math.floor(now.getTime() / 1000),
    nonce: randomBytes(24).toString("base64url"),
    codeVerifier,
  });
  const signature = signTikTokStatePayload(payload);

  return `${payload}.${signature}`;
}

export function readTikTokStateToken(state: string, now = new Date()) {
  const [encodedPayload, encodedSignature, ...remainder] = state.split(".");

  if (!encodedPayload || !encodedSignature || remainder.length > 0) {
    return null;
  }

  const expectedSignature = signTikTokStatePayload(encodedPayload);
  const providedSignatureBuffer = Buffer.from(encodedSignature);
  const expectedSignatureBuffer = Buffer.from(expectedSignature);

  if (
    providedSignatureBuffer.length !== expectedSignatureBuffer.length ||
    !timingSafeEqual(providedSignatureBuffer, expectedSignatureBuffer)
  ) {
    return null;
  }

  let payload: TikTokStatePayload;

  try {
    payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8")) as TikTokStatePayload;
  } catch {
    return null;
  }

  if (
    typeof payload.iat !== "number" ||
    !Number.isFinite(payload.iat) ||
    typeof payload.nonce !== "string" ||
    payload.nonce.length === 0 ||
    typeof payload.codeVerifier !== "string" ||
    payload.codeVerifier.length === 0
  ) {
    return null;
  }

  const tokenAgeSeconds = Math.floor(now.getTime() / 1000) - payload.iat;

  if (tokenAgeSeconds < 0 || tokenAgeSeconds > TIKTOK_STATE_MAX_AGE_SECONDS) {
    return null;
  }

  return payload;
}

export function validateTikTokStateToken(state: string, now = new Date()) {
  return readTikTokStateToken(state, now) !== null;
}

export function createTikTokAuthorizationRequest(requestUrl: string) {
  const { clientKey } = getTikTokClientConfig();

  if (!clientKey) {
    throw new TikTokOAuthError(
      "TIKTOK_CLIENT_KEY is missing. Add it before starting the TikTok connect flow.",
      "tiktok_client_key_missing",
    );
  }

  const codeVerifier = createTikTokCodeVerifier();
  const state = createTikTokStateToken(codeVerifier);
  const authorizeUrl = new URL(TIKTOK_AUTHORIZE_ENDPOINT);

  authorizeUrl.searchParams.set("client_key", clientKey);
  authorizeUrl.searchParams.set("scope", TIKTOK_OAUTH_SCOPES.join(","));
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("redirect_uri", getTikTokCallbackUrl(requestUrl));
  authorizeUrl.searchParams.set("state", state);
  authorizeUrl.searchParams.set("code_challenge", createTikTokCodeChallenge(codeVerifier));
  authorizeUrl.searchParams.set("code_challenge_method", "S256");

  return {
    authorizeUrl: authorizeUrl.toString(),
    state,
  };
}

export async function exchangeTikTokAuthorizationCode(params: {
  code: string;
  requestUrl: string;
  state: string;
}) {
  const { clientKey, clientSecret } = getTikTokClientConfig();

  if (!clientKey) {
    throw new TikTokOAuthError(
      "TIKTOK_CLIENT_KEY is missing. Add it before completing the TikTok connect flow.",
      "tiktok_client_key_missing",
    );
  }

  if (!clientSecret) {
    throw new TikTokOAuthError(
      "TIKTOK_CLIENT_SECRET is missing. Add it before completing the TikTok connect flow.",
      "tiktok_client_secret_missing",
    );
  }

  const parsedState = readTikTokStateToken(params.state);

  if (!parsedState) {
    throw new TikTokOAuthError(
      "The TikTok connect session expired or could not be validated. Start the connect flow again.",
      "tiktok_state_invalid",
    );
  }

  const body = new URLSearchParams({
    client_key: clientKey,
    client_secret: clientSecret,
    code: params.code,
    grant_type: "authorization_code",
    redirect_uri: getTikTokCallbackUrl(params.requestUrl),
    code_verifier: parsedState.codeVerifier,
  });

  let response: Response;

  try {
    response = await fetch(TIKTOK_TOKEN_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    });
  } catch (error) {
    throw new TikTokOAuthError(
      error instanceof Error
        ? `TikTok token exchange failed: ${error.message}`
        : "TikTok token exchange failed. Try again.",
      "tiktok_token_exchange_failed",
    );
  }

  const payload = (await response.json().catch(() => null)) as TikTokTokenResponse | null;

  if (!response.ok || !payload?.access_token || !payload.open_id) {
    throw new TikTokOAuthError(
      buildTikTokErrorMessage(
        "TikTok did not return a valid access token. Check the app configuration and try again.",
        payload,
      ),
      "tiktok_token_response_invalid",
    );
  }

  return {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token ?? null,
    tokenExpiresAt:
      typeof payload.expires_in === "number"
        ? new Date(Date.now() + payload.expires_in * 1000)
        : null,
    refreshTokenExpiresAt:
      typeof payload.refresh_expires_in === "number"
        ? new Date(Date.now() + payload.refresh_expires_in * 1000)
        : null,
    scope: payload.scope ?? null,
    openId: payload.open_id,
  } satisfies TikTokOAuthTokens;
}

export async function getAuthenticatedTikTokUser(accessToken: string) {
  const userInfoUrl = new URL(TIKTOK_USER_INFO_ENDPOINT);
  userInfoUrl.searchParams.set("fields", "open_id,display_name,avatar_url");

  let response: Response;

  try {
    response = await fetch(userInfoUrl.toString(), {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch (error) {
    throw new TikTokOAuthError(
      error instanceof Error
        ? `TikTok user lookup failed: ${error.message}`
        : "TikTok user lookup failed. Try again.",
      "tiktok_user_lookup_failed",
    );
  }

  const payload = (await response.json().catch(() => null)) as TikTokUserInfoResponse | null;
  const user = payload?.data?.user;

  if (!response.ok || !user?.open_id) {
    throw new TikTokOAuthError(
      buildTikTokErrorMessage(
        "TikTok did not return account details for this connection.",
        payload,
      ),
      "tiktok_user_response_invalid",
    );
  }

  return {
    id: user.open_id,
    displayName: user.display_name ?? null,
    avatarUrl: user.avatar_url ?? null,
  } satisfies TikTokAuthenticatedUser;
}
