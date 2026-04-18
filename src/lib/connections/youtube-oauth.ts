import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const DEFAULT_APP_URL = "http://127.0.0.1:3000";
const YOUTUBE_AUTHORIZE_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const YOUTUBE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const YOUTUBE_CHANNELS_ENDPOINT =
  "https://www.googleapis.com/youtube/v3/channels?part=id,snippet&mine=true";
const YOUTUBE_STATE_MAX_AGE_SECONDS = 60 * 10;

export const YOUTUBE_OAUTH_SCOPES = [
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.force-ssl",
] as const;

type YouTubeStatePayload = {
  iat: number;
  nonce: string;
};

type YouTubeTokenResponse = {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  scope?: string;
  error?: string;
  error_description?: string;
};

type YouTubeChannelsResponse = {
  items?: Array<{
    id?: string;
    snippet?: {
      title?: string;
      customUrl?: string;
      thumbnails?: {
        default?: { url?: string };
        medium?: { url?: string };
        high?: { url?: string };
      };
    };
  }>;
  error?: {
    message?: string;
  };
};

export type YouTubeAuthenticatedChannel = {
  id: string;
  title: string | null;
  customUrl: string | null;
  thumbnailUrl: string | null;
};

export type YouTubeOAuthTokens = {
  accessToken: string;
  refreshToken: string | null;
  tokenExpiresAt: Date | null;
  scope: string | null;
};

export class YouTubeOAuthError extends Error {
  code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = "YouTubeOAuthError";
    this.code = code;
  }
}

function getYouTubeClientConfig() {
  return {
    clientId: process.env.YOUTUBE_CLIENT_ID?.trim() || null,
    clientSecret: process.env.YOUTUBE_CLIENT_SECRET?.trim() || null,
  };
}

function getPrimaryAppUrl() {
  const configuredAppUrl = process.env.APP_URL?.trim();

  if (!configuredAppUrl) {
    return DEFAULT_APP_URL;
  }

  return configuredAppUrl.replace(/\/$/, "");
}

function getConfiguredYouTubeCallbackAppUrl() {
  const configuredYouTubeAppUrl = process.env.YOUTUBE_APP_URL?.trim();

  if (configuredYouTubeAppUrl) {
    return configuredYouTubeAppUrl.replace(/\/$/, "");
  }

  return getPrimaryAppUrl();
}

function getYouTubeStateSecret() {
  const { clientSecret } = getYouTubeClientConfig();

  if (!clientSecret) {
    throw new YouTubeOAuthError(
      "YOUTUBE_CLIENT_SECRET is missing. Add it before starting the YouTube connect flow.",
      "youtube_client_secret_missing",
    );
  }

  return clientSecret;
}

function buildYouTubeErrorMessage(
  fallback: string,
  payload?: YouTubeTokenResponse | YouTubeChannelsResponse | null,
) {
  if (!payload) {
    return fallback;
  }

  if ("error_description" in payload && payload.error_description) {
    return payload.error_description;
  }

  if ("error" in payload && typeof payload.error === "object" && payload.error?.message) {
    return payload.error.message;
  }

  if ("error" in payload && typeof payload.error === "string" && payload.error) {
    return payload.error;
  }

  return fallback;
}

export function getConfiguredYouTubeAppUrl() {
  return getConfiguredYouTubeCallbackAppUrl();
}

export function getYouTubeCallbackUrl(requestUrl: string) {
  const callbackUrl = new URL("/api/auth/youtube/callback", getConfiguredYouTubeCallbackAppUrl());

  if (!process.env.APP_URL && !process.env.YOUTUBE_APP_URL) {
    const requestBase = new URL(requestUrl);
    callbackUrl.host = requestBase.host;
    callbackUrl.protocol = requestBase.protocol;
  }

  return callbackUrl.toString();
}

export function getDisplayedYouTubeCallbackUrl() {
  return new URL("/api/auth/youtube/callback", getConfiguredYouTubeCallbackAppUrl()).toString();
}

export function getYouTubeConnectStartUrl() {
  return new URL("/api/auth/youtube/start", getPrimaryAppUrl()).toString();
}

export function getYouTubeConnectionsReturnUrl() {
  return new URL("/connections", getPrimaryAppUrl()).toString();
}

function encodeYouTubeStatePayload(payload: YouTubeStatePayload) {
  return Buffer.from(JSON.stringify(payload)).toString("base64url");
}

function signYouTubeStatePayload(encodedPayload: string) {
  return createHmac("sha256", getYouTubeStateSecret())
    .update(encodedPayload)
    .digest("base64url");
}

export function createYouTubeStateToken(now = new Date()) {
  const payload = encodeYouTubeStatePayload({
    iat: Math.floor(now.getTime() / 1000),
    nonce: randomBytes(24).toString("base64url"),
  });
  const signature = signYouTubeStatePayload(payload);

  return `${payload}.${signature}`;
}

export function validateYouTubeStateToken(state: string, now = new Date()) {
  const [encodedPayload, encodedSignature, ...remainder] = state.split(".");

  if (!encodedPayload || !encodedSignature || remainder.length > 0) {
    return false;
  }

  const expectedSignature = signYouTubeStatePayload(encodedPayload);
  const providedSignatureBuffer = Buffer.from(encodedSignature);
  const expectedSignatureBuffer = Buffer.from(expectedSignature);

  if (
    providedSignatureBuffer.length !== expectedSignatureBuffer.length ||
    !timingSafeEqual(providedSignatureBuffer, expectedSignatureBuffer)
  ) {
    return false;
  }

  let payload: YouTubeStatePayload;

  try {
    payload = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8"),
    ) as YouTubeStatePayload;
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

  return tokenAgeSeconds >= 0 && tokenAgeSeconds <= YOUTUBE_STATE_MAX_AGE_SECONDS;
}

export function createYouTubeAuthorizationRequest(requestUrl: string) {
  const { clientId } = getYouTubeClientConfig();

  if (!clientId) {
    throw new YouTubeOAuthError(
      "YOUTUBE_CLIENT_ID is missing. Add it before starting the YouTube connect flow.",
      "youtube_client_id_missing",
    );
  }

  const state = createYouTubeStateToken();
  const authorizeUrl = new URL(YOUTUBE_AUTHORIZE_ENDPOINT);

  authorizeUrl.searchParams.set("client_id", clientId);
  authorizeUrl.searchParams.set("redirect_uri", getYouTubeCallbackUrl(requestUrl));
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("scope", YOUTUBE_OAUTH_SCOPES.join(" "));
  authorizeUrl.searchParams.set("state", state);
  authorizeUrl.searchParams.set("access_type", "offline");
  authorizeUrl.searchParams.set("include_granted_scopes", "true");
  authorizeUrl.searchParams.set("prompt", "consent");

  return {
    authorizeUrl: authorizeUrl.toString(),
    state,
  };
}

export async function exchangeYouTubeAuthorizationCode(params: {
  code: string;
  requestUrl: string;
}) {
  const { clientId, clientSecret } = getYouTubeClientConfig();

  if (!clientId) {
    throw new YouTubeOAuthError(
      "YOUTUBE_CLIENT_ID is missing. Add it before completing the YouTube connect flow.",
      "youtube_client_id_missing",
    );
  }

  if (!clientSecret) {
    throw new YouTubeOAuthError(
      "YOUTUBE_CLIENT_SECRET is missing. Add it before completing the YouTube connect flow.",
      "youtube_client_secret_missing",
    );
  }

  const body = new URLSearchParams({
    code: params.code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: getYouTubeCallbackUrl(params.requestUrl),
    grant_type: "authorization_code",
  });

  let response: Response;

  try {
    response = await fetch(YOUTUBE_TOKEN_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    });
  } catch {
    throw new YouTubeOAuthError(
      "The Google token endpoint could not be reached. Try again when the network is available.",
      "youtube_token_endpoint_unreachable",
    );
  }

  const payload = (await response.json().catch(() => null)) as YouTubeTokenResponse | null;

  if (!response.ok || !payload?.access_token) {
    if (response.status === 400 || response.status === 401) {
      throw new YouTubeOAuthError(
        buildYouTubeErrorMessage(
          "Google rejected the YouTube authorization code. Start the connection flow again.",
          payload,
        ),
        "youtube_authorization_code_rejected",
      );
    }

    if (response.status === 429 || response.status >= 500) {
      throw new YouTubeOAuthError(
        buildYouTubeErrorMessage(
          "The Google token exchange is temporarily unavailable. Try the connection again shortly.",
          payload,
        ),
        "youtube_token_exchange_retryable",
      );
    }

    throw new YouTubeOAuthError(
      buildYouTubeErrorMessage("The YouTube token exchange failed unexpectedly.", payload),
      "youtube_token_exchange_failed",
    );
  }

  return {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token ?? null,
    tokenExpiresAt:
      typeof payload.expires_in === "number"
        ? new Date(Date.now() + payload.expires_in * 1000)
        : null,
    scope: payload.scope ?? YOUTUBE_OAUTH_SCOPES.join(" "),
  } satisfies YouTubeOAuthTokens;
}

export async function getAuthenticatedYouTubeChannel(accessToken: string) {
  let response: Response;

  try {
    response = await fetch(YOUTUBE_CHANNELS_ENDPOINT, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch {
    throw new YouTubeOAuthError(
      "The YouTube channel endpoint could not be reached. Try the connection again shortly.",
      "youtube_channels_endpoint_unreachable",
    );
  }

  const payload = (await response.json().catch(() => null)) as YouTubeChannelsResponse | null;
  const channel = payload?.items?.[0];

  if (!response.ok || !channel?.id) {
    if (response.status === 401 || response.status === 403) {
      throw new YouTubeOAuthError(
        buildYouTubeErrorMessage(
          "Google did not authorize access to the connected YouTube channel.",
          payload,
        ),
        "youtube_channel_unauthorized",
      );
    }

    if (response.status === 429 || response.status >= 500) {
      throw new YouTubeOAuthError(
        buildYouTubeErrorMessage(
          "The YouTube channel lookup is temporarily unavailable. Try again shortly.",
          payload,
        ),
        "youtube_channel_lookup_retryable",
      );
    }

    throw new YouTubeOAuthError(
      buildYouTubeErrorMessage(
        "The connected Google account did not return a YouTube channel we can save yet.",
        payload,
      ),
      "youtube_channel_lookup_failed",
    );
  }

  return {
    id: channel.id,
    title: channel.snippet?.title ?? null,
    customUrl: channel.snippet?.customUrl ?? null,
    thumbnailUrl:
      channel.snippet?.thumbnails?.high?.url ??
      channel.snippet?.thumbnails?.medium?.url ??
      channel.snippet?.thumbnails?.default?.url ??
      null,
  } satisfies YouTubeAuthenticatedChannel;
}
