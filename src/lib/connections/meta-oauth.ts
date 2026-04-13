import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const DEFAULT_APP_URL = "http://127.0.0.1:3000";
const DEFAULT_META_API_VERSION = "v23.0";
const META_AUTHORIZE_BASE = "https://www.facebook.com";
const META_GRAPH_BASE = "https://graph.facebook.com";
const META_STATE_MAX_AGE_SECONDS = 60 * 10;

export const META_OAUTH_SCOPES = [
  "pages_show_list",
  "pages_manage_posts",
  "pages_read_engagement",
  "instagram_basic",
  "instagram_content_publish",
] as const;
export const META_FACEBOOK_OAUTH_SCOPES = [
  "pages_show_list",
  "pages_manage_posts",
  "pages_manage_metadata",
  "pages_read_engagement",
] as const;
export const META_OAUTH_COOKIE_STATE = "cmdsocial_meta_oauth_state";

export type MetaOAuthScopeSet = "all" | "facebook";

type MetaGraphErrorPayload = {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    fbtrace_id?: string;
  };
};

type MetaTokenResponse = MetaGraphErrorPayload & {
  access_token?: string;
  token_type?: string;
  expires_in?: number;
};

type MetaUserResponse = MetaGraphErrorPayload & {
  id?: string;
  name?: string;
  email?: string;
};

type MetaAccountsResponse = MetaGraphErrorPayload & {
  data?: Array<{
    id?: string;
    name?: string;
    access_token?: string;
    instagram_business_account?: {
      id?: string;
      username?: string;
      name?: string;
    };
  }>;
};

export type MetaAuthenticatedUser = {
  id: string;
  name: string | null;
  email: string | null;
};

export type MetaOAuthTokens = {
  accessToken: string;
  refreshToken: null;
  tokenExpiresAt: Date | null;
  scope: string | null;
};

export type MetaFacebookPageDestination = {
  id: string;
  name: string | null;
  accessToken: string | null;
};

export type MetaInstagramDestination = {
  id: string;
  username: string | null;
  name: string | null;
  linkedPageId: string;
  linkedPageName: string | null;
  pageAccessToken: string | null;
};

export type MetaDiscoveredDestinations = {
  facebookPages: MetaFacebookPageDestination[];
  instagramAccounts: MetaInstagramDestination[];
};

type MetaStatePayload = {
  iat: number;
  nonce: string;
  scopeSet: MetaOAuthScopeSet;
};

export class MetaOAuthError extends Error {
  code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = "MetaOAuthError";
    this.code = code;
  }
}

function getMetaClientConfig() {
  return {
    appId: process.env.META_APP_ID?.trim() || null,
    appSecret: process.env.META_APP_SECRET?.trim() || null,
    apiVersion: process.env.META_API_VERSION?.trim() || DEFAULT_META_API_VERSION,
  };
}

function getPrimaryAppUrl() {
  const configuredAppUrl = process.env.APP_URL?.trim();

  if (!configuredAppUrl) {
    return DEFAULT_APP_URL;
  }

  return configuredAppUrl.replace(/\/$/, "");
}

function getConfiguredCallbackAppUrl() {
  const providerSpecificAppUrl = process.env.META_APP_URL?.trim();

  if (providerSpecificAppUrl) {
    return providerSpecificAppUrl.replace(/\/$/, "");
  }

  return getPrimaryAppUrl();
}

function getMetaStateSecret() {
  const { appSecret } = getMetaClientConfig();

  if (!appSecret) {
    throw new MetaOAuthError(
      "META_APP_SECRET is missing. Add it before starting the Meta connect flow.",
      "meta_app_secret_missing",
    );
  }

  return appSecret;
}

function getMetaAuthorizeEndpoint() {
  const { apiVersion } = getMetaClientConfig();
  return `${META_AUTHORIZE_BASE}/${apiVersion}/dialog/oauth`;
}

function getMetaTokenEndpoint() {
  const { apiVersion } = getMetaClientConfig();
  return `${META_GRAPH_BASE}/${apiVersion}/oauth/access_token`;
}

function getMetaMeEndpoint() {
  const { apiVersion } = getMetaClientConfig();
  return `${META_GRAPH_BASE}/${apiVersion}/me?fields=id,name,email`;
}

function getMetaAccountsEndpoint() {
  const { apiVersion } = getMetaClientConfig();
  const url = new URL(`${META_GRAPH_BASE}/${apiVersion}/me/accounts`);
  url.searchParams.set(
    "fields",
    "id,name,access_token,instagram_business_account{id,username,name}",
  );
  url.searchParams.set("limit", "100");
  return url.toString();
}

function buildMetaErrorMessage(
  fallback: string,
  payload?: MetaGraphErrorPayload | null,
) {
  return payload?.error?.message || fallback;
}

export function getConfiguredMetaAppUrl() {
  return getConfiguredCallbackAppUrl();
}

export function getConfiguredMetaStartAppUrl() {
  return getPrimaryAppUrl();
}

export function getMetaCallbackUrl(requestUrl: string) {
  const callbackUrl = new URL("/api/auth/meta/callback", getConfiguredCallbackAppUrl());

  if (!process.env.APP_URL && !process.env.META_APP_URL) {
    const requestBase = new URL(requestUrl);
    callbackUrl.host = requestBase.host;
    callbackUrl.protocol = requestBase.protocol;
  }

  return callbackUrl.toString();
}

export function getDisplayedMetaCallbackUrl() {
  return new URL("/api/auth/meta/callback", getConfiguredCallbackAppUrl()).toString();
}

function resolveMetaOAuthScopeSet(value: string | null | undefined): MetaOAuthScopeSet {
  return value === "facebook" ? "facebook" : "all";
}

function getMetaOAuthScopes(scopeSet: MetaOAuthScopeSet) {
  return scopeSet === "facebook" ? META_FACEBOOK_OAUTH_SCOPES : META_OAUTH_SCOPES;
}

export function getMetaConnectStartUrl(scopeSet: MetaOAuthScopeSet = "all") {
  const startUrl = new URL("/api/auth/meta/start", getPrimaryAppUrl());

  if (scopeSet !== "all") {
    startUrl.searchParams.set("scope", scopeSet);
  }

  return startUrl.toString();
}

export function getMetaConnectionsReturnUrl() {
  return new URL("/connections", getPrimaryAppUrl()).toString();
}

function encodeMetaStatePayload(payload: MetaStatePayload) {
  return Buffer.from(JSON.stringify(payload)).toString("base64url");
}

function signMetaStatePayload(encodedPayload: string) {
  return createHmac("sha256", getMetaStateSecret())
    .update(encodedPayload)
    .digest("base64url");
}

export function createMetaStateToken(
  scopeSet: MetaOAuthScopeSet = "all",
  now = new Date(),
) {
  const payload = encodeMetaStatePayload({
    iat: Math.floor(now.getTime() / 1000),
    nonce: randomBytes(24).toString("base64url"),
    scopeSet,
  });
  const signature = signMetaStatePayload(payload);

  return `${payload}.${signature}`;
}

export function readMetaStateToken(state: string, now = new Date()) {
  const [encodedPayload, encodedSignature, ...remainder] = state.split(".");

  if (!encodedPayload || !encodedSignature || remainder.length > 0) {
    return null;
  }

  const expectedSignature = signMetaStatePayload(encodedPayload);
  const providedSignatureBuffer = Buffer.from(encodedSignature);
  const expectedSignatureBuffer = Buffer.from(expectedSignature);

  if (
    providedSignatureBuffer.length !== expectedSignatureBuffer.length ||
    !timingSafeEqual(providedSignatureBuffer, expectedSignatureBuffer)
  ) {
    return null;
  }

  let payload: MetaStatePayload;

  try {
    payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8")) as MetaStatePayload;
  } catch {
    return null;
  }

  if (
    typeof payload.iat !== "number" ||
    !Number.isFinite(payload.iat) ||
    typeof payload.nonce !== "string" ||
    payload.nonce.length === 0 ||
    (payload.scopeSet !== "all" && payload.scopeSet !== "facebook")
  ) {
    return null;
  }

  const tokenAgeSeconds = Math.floor(now.getTime() / 1000) - payload.iat;

  if (!(tokenAgeSeconds >= 0 && tokenAgeSeconds <= META_STATE_MAX_AGE_SECONDS)) {
    return null;
  }

  return payload;
}

export function validateMetaStateToken(state: string, now = new Date()) {
  return readMetaStateToken(state, now) !== null;
}

export function createMetaAuthorizationRequest(
  requestUrl: string,
  scopeSet: MetaOAuthScopeSet = "all",
) {
  const { appId } = getMetaClientConfig();

  if (!appId) {
    throw new MetaOAuthError(
      "META_APP_ID is missing. Add it before starting the Meta connect flow.",
      "meta_app_id_missing",
    );
  }

  const normalizedScopeSet = resolveMetaOAuthScopeSet(scopeSet);
  const state = createMetaStateToken(normalizedScopeSet);
  const authorizeUrl = new URL(getMetaAuthorizeEndpoint());

  authorizeUrl.searchParams.set("client_id", appId);
  authorizeUrl.searchParams.set("redirect_uri", getMetaCallbackUrl(requestUrl));
  authorizeUrl.searchParams.set("state", state);
  authorizeUrl.searchParams.set("scope", getMetaOAuthScopes(normalizedScopeSet).join(","));
  authorizeUrl.searchParams.set("response_type", "code");

  return {
    authorizeUrl: authorizeUrl.toString(),
    state,
  };
}

export async function exchangeMetaAuthorizationCode(params: {
  code: string;
  requestUrl: string;
  scopeSet?: MetaOAuthScopeSet;
}) {
  const { appId, appSecret } = getMetaClientConfig();

  if (!appId) {
    throw new MetaOAuthError(
      "META_APP_ID is missing. Add it before completing the Meta connect flow.",
      "meta_app_id_missing",
    );
  }

  if (!appSecret) {
    throw new MetaOAuthError(
      "META_APP_SECRET is missing. Add it before completing the Meta connect flow.",
      "meta_app_secret_missing",
    );
  }

  const tokenUrl = new URL(getMetaTokenEndpoint());
  tokenUrl.searchParams.set("client_id", appId);
  tokenUrl.searchParams.set("client_secret", appSecret);
  tokenUrl.searchParams.set("redirect_uri", getMetaCallbackUrl(params.requestUrl));
  tokenUrl.searchParams.set("code", params.code);

  let response: Response;

  try {
    response = await fetch(tokenUrl.toString());
  } catch {
    throw new MetaOAuthError(
      "The Meta token endpoint could not be reached. Try again when the network is available.",
      "meta_token_endpoint_unreachable",
    );
  }

  const payload = (await response.json().catch(() => null)) as MetaTokenResponse | null;

  if (!response.ok || !payload?.access_token) {
    if (response.status === 400 || response.status === 401) {
      throw new MetaOAuthError(
        buildMetaErrorMessage(
          "Meta rejected the authorization code. Start the connection flow again.",
          payload,
        ),
        "meta_authorization_code_rejected",
      );
    }

    if (response.status === 429 || response.status >= 500) {
      throw new MetaOAuthError(
        buildMetaErrorMessage(
          "The Meta token exchange is temporarily unavailable. Try the connection again shortly.",
          payload,
        ),
        "meta_token_exchange_retryable",
      );
    }

    throw new MetaOAuthError(
      buildMetaErrorMessage("Meta token exchange failed unexpectedly.", payload),
      "meta_token_exchange_failed",
    );
  }

  return {
    accessToken: payload.access_token,
    refreshToken: null,
    tokenExpiresAt:
      typeof payload.expires_in === "number"
        ? new Date(Date.now() + payload.expires_in * 1000)
        : null,
    scope: getMetaOAuthScopes(resolveMetaOAuthScopeSet(params.scopeSet)).join(","),
  } satisfies MetaOAuthTokens;
}

export async function getAuthenticatedMetaUser(accessToken: string) {
  let response: Response;

  try {
    response = await fetch(getMetaMeEndpoint(), {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch {
    throw new MetaOAuthError(
      "The Meta profile endpoint could not be reached. Try the connection again shortly.",
      "meta_user_lookup_unreachable",
    );
  }

  const payload = (await response.json().catch(() => null)) as MetaUserResponse | null;

  if (!response.ok || !payload?.id) {
    if (response.status === 401) {
      throw new MetaOAuthError(
        buildMetaErrorMessage(
          "Meta did not accept the access token returned by the connect flow.",
          payload,
        ),
        "meta_user_lookup_unauthorized",
      );
    }

    if (response.status === 429 || response.status >= 500) {
      throw new MetaOAuthError(
        buildMetaErrorMessage(
          "Meta profile lookup is temporarily unavailable. Try again shortly.",
          payload,
        ),
        "meta_user_lookup_retryable",
      );
    }

    throw new MetaOAuthError(
      buildMetaErrorMessage(
        "Meta did not return a usable account identity for this connection.",
        payload,
      ),
      "meta_user_lookup_failed",
    );
  }

  return {
    id: payload.id,
    name: payload.name?.trim() || null,
    email: payload.email?.trim() || null,
  } satisfies MetaAuthenticatedUser;
}

export async function discoverMetaDestinations(accessToken: string) {
  let response: Response;

  try {
    response = await fetch(getMetaAccountsEndpoint(), {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch {
    throw new MetaOAuthError(
      "The Meta Pages endpoint could not be reached. Try the connection again shortly.",
      "meta_destination_lookup_unreachable",
    );
  }

  const payload = (await response.json().catch(() => null)) as MetaAccountsResponse | null;

  if (!response.ok) {
    if (response.status === 401) {
      throw new MetaOAuthError(
        buildMetaErrorMessage(
          "Meta did not accept the access token while discovering Pages and Instagram accounts.",
          payload,
        ),
        "meta_destination_lookup_unauthorized",
      );
    }

    if (response.status === 429 || response.status >= 500) {
      throw new MetaOAuthError(
        buildMetaErrorMessage(
          "Meta destination discovery is temporarily unavailable. Try again shortly.",
          payload,
        ),
        "meta_destination_lookup_retryable",
      );
    }

    throw new MetaOAuthError(
      buildMetaErrorMessage("Meta destination discovery failed unexpectedly.", payload),
      "meta_destination_lookup_failed",
    );
  }

  const pageMap = new Map<string, MetaFacebookPageDestination>();
  const instagramMap = new Map<string, MetaInstagramDestination>();

  for (const page of payload?.data ?? []) {
    if (!page.id) {
      continue;
    }

    pageMap.set(page.id, {
      id: page.id,
      name: page.name?.trim() || null,
      accessToken: page.access_token?.trim() || null,
    });

    const instagram = page.instagram_business_account;

    if (!instagram?.id) {
      continue;
    }

    instagramMap.set(instagram.id, {
      id: instagram.id,
      username: instagram.username?.trim() || null,
      name: instagram.name?.trim() || null,
      linkedPageId: page.id,
      linkedPageName: page.name?.trim() || null,
      pageAccessToken: page.access_token?.trim() || null,
    });
  }

  return {
    facebookPages: Array.from(pageMap.values()),
    instagramAccounts: Array.from(instagramMap.values()),
  } satisfies MetaDiscoveredDestinations;
}
