import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const DEFAULT_APP_URL = "http://127.0.0.1:3000";
const GOOGLE_AUTHORIZE_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_ENDPOINT = "https://openidconnect.googleapis.com/v1/userinfo";
const GOOGLE_STATE_MAX_AGE_SECONDS = 60 * 10;
const AUTH_REDIRECT_PATH_MAX_LENGTH = 1024;

export const GOOGLE_AUTH_SCOPES = [
  "openid",
  "email",
  "profile",
] as const;

type GoogleStatePayload = {
  iat: number;
  nonce: string;
  redirectTo: string;
};

type GoogleTokenResponse = {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  scope?: string;
  error?: string;
  error_description?: string;
};

type GoogleUserInfoResponse = {
  sub?: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
  error?: string;
  error_description?: string;
};

export type AuthenticatedGoogleUser = {
  subject: string;
  email: string;
  emailVerified: boolean;
  displayName: string | null;
  avatarUrl: string | null;
};

export class GoogleOAuthError extends Error {
  code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = "GoogleOAuthError";
    this.code = code;
  }
}

function getGoogleClientConfig() {
  return {
    clientId:
      process.env.GOOGLE_CLIENT_ID?.trim() ||
      process.env.YOUTUBE_CLIENT_ID?.trim() ||
      null,
    clientSecret:
      process.env.GOOGLE_CLIENT_SECRET?.trim() ||
      process.env.YOUTUBE_CLIENT_SECRET?.trim() ||
      null,
  };
}

function getPrimaryAppUrl() {
  const configuredAppUrl = process.env.APP_URL?.trim();

  if (!configuredAppUrl) {
    return DEFAULT_APP_URL;
  }

  return configuredAppUrl.replace(/\/$/, "");
}

function getConfiguredGoogleCallbackAppUrl() {
  const configuredGoogleAppUrl = process.env.GOOGLE_APP_URL?.trim();

  if (configuredGoogleAppUrl) {
    return configuredGoogleAppUrl.replace(/\/$/, "");
  }

  const configuredYouTubeAppUrl = process.env.YOUTUBE_APP_URL?.trim();

  if (configuredYouTubeAppUrl) {
    return configuredYouTubeAppUrl.replace(/\/$/, "");
  }

  return getPrimaryAppUrl();
}

function getGoogleStateSecret() {
  const { clientSecret } = getGoogleClientConfig();

  if (!clientSecret) {
    throw new GoogleOAuthError(
      "GOOGLE_CLIENT_SECRET is missing. Add it before starting Google sign-in.",
      "google_client_secret_missing",
    );
  }

  return clientSecret;
}

function buildGoogleErrorMessage(
  fallback: string,
  payload?: GoogleTokenResponse | GoogleUserInfoResponse | null,
) {
  if (!payload) {
    return fallback;
  }

  if ("error_description" in payload && payload.error_description) {
    return payload.error_description;
  }

  if ("error" in payload && typeof payload.error === "string" && payload.error) {
    return payload.error;
  }

  return fallback;
}

export function normalizeAuthRedirectPath(redirectTo: string | null | undefined) {
  const value = redirectTo?.trim();

  if (value && value.startsWith("/") && !value.startsWith("//")) {
    return value.slice(0, AUTH_REDIRECT_PATH_MAX_LENGTH);
  }

  return "/content";
}

export function getGoogleCallbackUrl(requestUrl: string) {
  const callbackUrl = new URL("/api/auth/google/callback", getConfiguredGoogleCallbackAppUrl());

  if (!process.env.APP_URL && !process.env.GOOGLE_APP_URL) {
    const requestBase = new URL(requestUrl);
    callbackUrl.host = requestBase.host;
    callbackUrl.protocol = requestBase.protocol;
  }

  return callbackUrl.toString();
}

export function getGoogleSignInStartUrl(redirectTo?: string | null) {
  const startUrl = new URL("/api/auth/google/start", getPrimaryAppUrl());
  const safeRedirectTo = normalizeAuthRedirectPath(redirectTo);

  if (safeRedirectTo !== "/content") {
    startUrl.searchParams.set("redirectTo", safeRedirectTo);
  }

  return startUrl.toString();
}

function encodeGoogleStatePayload(payload: GoogleStatePayload) {
  return Buffer.from(JSON.stringify(payload)).toString("base64url");
}

function signGoogleStatePayload(encodedPayload: string) {
  return createHmac("sha256", getGoogleStateSecret())
    .update(encodedPayload)
    .digest("base64url");
}

export function createGoogleStateToken(redirectTo?: string | null, now = new Date()) {
  const payload = encodeGoogleStatePayload({
    iat: Math.floor(now.getTime() / 1000),
    nonce: randomBytes(24).toString("base64url"),
    redirectTo: normalizeAuthRedirectPath(redirectTo),
  });
  const signature = signGoogleStatePayload(payload);

  return `${payload}.${signature}`;
}

export function readGoogleStateToken(state: string, now = new Date()) {
  const [encodedPayload, encodedSignature, ...remainder] = state.split(".");

  if (!encodedPayload || !encodedSignature || remainder.length > 0) {
    return null;
  }

  const expectedSignature = signGoogleStatePayload(encodedPayload);
  const providedSignatureBuffer = Buffer.from(encodedSignature);
  const expectedSignatureBuffer = Buffer.from(expectedSignature);

  if (
    providedSignatureBuffer.length !== expectedSignatureBuffer.length ||
    !timingSafeEqual(providedSignatureBuffer, expectedSignatureBuffer)
  ) {
    return null;
  }

  let payload: GoogleStatePayload;

  try {
    payload = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8"),
    ) as GoogleStatePayload;
  } catch {
    return null;
  }

  if (
    typeof payload.iat !== "number" ||
    !Number.isFinite(payload.iat) ||
    typeof payload.nonce !== "string" ||
    payload.nonce.length === 0 ||
    typeof payload.redirectTo !== "string"
  ) {
    return null;
  }

  const tokenAgeSeconds = Math.floor(now.getTime() / 1000) - payload.iat;

  if (tokenAgeSeconds < 0 || tokenAgeSeconds > GOOGLE_STATE_MAX_AGE_SECONDS) {
    return null;
  }

  return {
    redirectTo: normalizeAuthRedirectPath(payload.redirectTo),
  };
}

export function createGoogleAuthorizationRequest(params: {
  requestUrl: string;
  redirectTo?: string | null;
}) {
  const { clientId } = getGoogleClientConfig();

  if (!clientId) {
    throw new GoogleOAuthError(
      "GOOGLE_CLIENT_ID is missing. Add it before starting Google sign-in.",
      "google_client_id_missing",
    );
  }

  const state = createGoogleStateToken(params.redirectTo);
  const authorizeUrl = new URL(GOOGLE_AUTHORIZE_ENDPOINT);

  authorizeUrl.searchParams.set("client_id", clientId);
  authorizeUrl.searchParams.set("redirect_uri", getGoogleCallbackUrl(params.requestUrl));
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("scope", GOOGLE_AUTH_SCOPES.join(" "));
  authorizeUrl.searchParams.set("state", state);
  authorizeUrl.searchParams.set("access_type", "offline");
  authorizeUrl.searchParams.set("include_granted_scopes", "true");
  authorizeUrl.searchParams.set("prompt", "select_account");

  return {
    authorizeUrl: authorizeUrl.toString(),
    state,
  };
}

export async function exchangeGoogleAuthorizationCode(params: {
  code: string;
  requestUrl: string;
}) {
  const { clientId, clientSecret } = getGoogleClientConfig();

  if (!clientId) {
    throw new GoogleOAuthError(
      "GOOGLE_CLIENT_ID is missing. Add it before completing Google sign-in.",
      "google_client_id_missing",
    );
  }

  if (!clientSecret) {
    throw new GoogleOAuthError(
      "GOOGLE_CLIENT_SECRET is missing. Add it before completing Google sign-in.",
      "google_client_secret_missing",
    );
  }

  const response = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: new URLSearchParams({
      code: params.code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: getGoogleCallbackUrl(params.requestUrl),
      grant_type: "authorization_code",
    }),
  });

  const payload = (await response.json().catch(() => null)) as GoogleTokenResponse | null;

  if (!response.ok || !payload?.access_token) {
    throw new GoogleOAuthError(
      buildGoogleErrorMessage(
        "Google did not return an access token. Check the Google OAuth configuration and try again.",
        payload,
      ),
      "google_token_exchange_failed",
    );
  }

  return {
    accessToken: payload.access_token,
  };
}

export async function getAuthenticatedGoogleUser(accessToken: string) {
  const response = await fetch(GOOGLE_USERINFO_ENDPOINT, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
    cache: "no-store",
  });

  const payload = (await response.json().catch(() => null)) as GoogleUserInfoResponse | null;

  if (!response.ok || !payload?.sub || !payload.email) {
    throw new GoogleOAuthError(
      buildGoogleErrorMessage(
        "Google sign-in did not return the authenticated user profile.",
        payload,
      ),
      "google_userinfo_failed",
    );
  }

  return {
    subject: payload.sub,
    email: payload.email,
    emailVerified: payload.email_verified === true,
    displayName: payload.name?.trim() || null,
    avatarUrl: payload.picture?.trim() || null,
  } satisfies AuthenticatedGoogleUser;
}
