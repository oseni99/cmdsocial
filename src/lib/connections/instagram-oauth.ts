import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { and, eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { requireDefaultWorkspace } from "@/lib/db/workspace";
import { connectedAccounts, providerAuthorizations } from "@/lib/db/schema";
import {
  buildConnectedAccountLabelCandidate,
  normalizeConnectedAccountStorageText,
  normalizeProviderAuthorizationStorageId,
  normalizeProviderAuthorizationStorageText,
} from "@/lib/connections/service";

const DEFAULT_APP_URL = "http://127.0.0.1:3000";
const DEFAULT_INSTAGRAM_API_VERSION = "v25.0";
const INSTAGRAM_AUTHORIZE_ENDPOINT = "https://www.instagram.com/oauth/authorize";
const INSTAGRAM_SHORT_LIVED_TOKEN_ENDPOINT = "https://api.instagram.com/oauth/access_token";
const INSTAGRAM_LONG_LIVED_TOKEN_ENDPOINT = "https://graph.instagram.com/access_token";
const INSTAGRAM_ME_ENDPOINT_BASE = "https://graph.instagram.com";
const INSTAGRAM_STATE_MAX_AGE_SECONDS = 60 * 10;

export const INSTAGRAM_OAUTH_SCOPES = [
  "instagram_business_basic",
  "instagram_business_content_publish",
] as const;

type InstagramGraphErrorPayload = {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    fbtrace_id?: string;
  };
  error_type?: string;
  error_message?: string;
  code?: number;
};

type InstagramShortLivedTokenResponse = InstagramGraphErrorPayload & {
  access_token?: string;
  user_id?: string;
};

type InstagramLongLivedTokenResponse = InstagramGraphErrorPayload & {
  access_token?: string;
  token_type?: string;
  expires_in?: number;
};

type InstagramUserResponse = InstagramGraphErrorPayload & {
  id?: string;
  username?: string;
  name?: string;
};

export type InstagramAuthenticatedUser = {
  id: string;
  username: string | null;
  name: string | null;
};

export type InstagramOAuthTokens = {
  accessToken: string;
  refreshToken: null;
  tokenExpiresAt: Date | null;
  scope: string | null;
};

type InstagramStatePayload = {
  iat: number;
  nonce: string;
};

type ExistingProviderAuthorization = {
  id: number;
};

type ExistingConnectedAccount = {
  id: number;
  userLabel: string;
};

export class InstagramOAuthError extends Error {
  code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = "InstagramOAuthError";
    this.code = code;
  }
}

function getInstagramClientConfig() {
  return {
    appId: process.env.INSTAGRAM_APP_ID?.trim() || null,
    appSecret: process.env.INSTAGRAM_APP_SECRET?.trim() || null,
    apiVersion: process.env.INSTAGRAM_API_VERSION?.trim() || DEFAULT_INSTAGRAM_API_VERSION,
  };
}

function getPrimaryAppUrl() {
  const configuredAppUrl = process.env.APP_URL?.trim();

  if (!configuredAppUrl) {
    return DEFAULT_APP_URL;
  }

  return configuredAppUrl.replace(/\/$/, "");
}

function getConfiguredInstagramCallbackAppUrl() {
  const configuredInstagramAppUrl = process.env.INSTAGRAM_APP_URL?.trim();

  if (configuredInstagramAppUrl) {
    return configuredInstagramAppUrl.replace(/\/$/, "");
  }

  return getPrimaryAppUrl();
}

function getInstagramStateSecret() {
  const { appSecret } = getInstagramClientConfig();

  if (!appSecret) {
    throw new InstagramOAuthError(
      "INSTAGRAM_APP_SECRET is missing. Add it before starting the Instagram connect flow.",
      "instagram_app_secret_missing",
    );
  }

  return appSecret;
}

function buildInstagramErrorMessage(
  fallback: string,
  payload?:
    | InstagramGraphErrorPayload
    | InstagramShortLivedTokenResponse
    | InstagramLongLivedTokenResponse
    | InstagramUserResponse
    | null,
) {
  return payload?.error?.message || payload?.error_message || fallback;
}

export function getInstagramCallbackUrl(requestUrl: string) {
  const callbackUrl = new URL("/api/auth/instagram/callback", getConfiguredInstagramCallbackAppUrl());

  if (!process.env.APP_URL && !process.env.INSTAGRAM_APP_URL) {
    const requestBase = new URL(requestUrl);
    callbackUrl.host = requestBase.host;
    callbackUrl.protocol = requestBase.protocol;
  }

  return callbackUrl.toString();
}

export function getConfiguredInstagramAppUrl() {
  return getConfiguredInstagramCallbackAppUrl();
}

export function getDisplayedInstagramCallbackUrl() {
  return new URL("/api/auth/instagram/callback", getConfiguredInstagramCallbackAppUrl()).toString();
}

export function getInstagramConnectStartUrl() {
  return new URL("/api/auth/instagram/start", getPrimaryAppUrl()).toString();
}

export function getInstagramConnectionsReturnUrl() {
  return new URL("/connections", getPrimaryAppUrl()).toString();
}

function encodeInstagramStatePayload(payload: InstagramStatePayload) {
  return Buffer.from(JSON.stringify(payload)).toString("base64url");
}

function signInstagramStatePayload(encodedPayload: string) {
  return createHmac("sha256", getInstagramStateSecret())
    .update(encodedPayload)
    .digest("base64url");
}

export function createInstagramStateToken(now = new Date()) {
  const payload = encodeInstagramStatePayload({
    iat: Math.floor(now.getTime() / 1000),
    nonce: randomBytes(24).toString("base64url"),
  });
  const signature = signInstagramStatePayload(payload);

  return `${payload}.${signature}`;
}

export function validateInstagramStateToken(state: string, now = new Date()) {
  const [encodedPayload, encodedSignature, ...remainder] = state.split(".");

  if (!encodedPayload || !encodedSignature || remainder.length > 0) {
    return false;
  }

  const expectedSignature = signInstagramStatePayload(encodedPayload);
  const providedSignatureBuffer = Buffer.from(encodedSignature);
  const expectedSignatureBuffer = Buffer.from(expectedSignature);

  if (
    providedSignatureBuffer.length !== expectedSignatureBuffer.length ||
    !timingSafeEqual(providedSignatureBuffer, expectedSignatureBuffer)
  ) {
    return false;
  }

  let payload: InstagramStatePayload;

  try {
    payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8")) as InstagramStatePayload;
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

  return tokenAgeSeconds >= 0 && tokenAgeSeconds <= INSTAGRAM_STATE_MAX_AGE_SECONDS;
}

export function createInstagramAuthorizationRequest(requestUrl: string) {
  const { appId } = getInstagramClientConfig();

  if (!appId) {
    throw new InstagramOAuthError(
      "INSTAGRAM_APP_ID is missing. Add it before starting the Instagram connect flow.",
      "instagram_app_id_missing",
    );
  }

  const state = createInstagramStateToken();
  const authorizeUrl = new URL(INSTAGRAM_AUTHORIZE_ENDPOINT);

  authorizeUrl.searchParams.set("client_id", appId);
  authorizeUrl.searchParams.set("redirect_uri", getInstagramCallbackUrl(requestUrl));
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("scope", INSTAGRAM_OAUTH_SCOPES.join(","));
  authorizeUrl.searchParams.set("force_reauth", "true");
  authorizeUrl.searchParams.set("state", state);

  return {
    authorizeUrl: authorizeUrl.toString(),
    state,
  };
}

async function exchangeInstagramShortLivedAuthorizationCode(params: {
  code: string;
  requestUrl: string;
}) {
  const { appId, appSecret } = getInstagramClientConfig();

  if (!appId) {
    throw new InstagramOAuthError(
      "INSTAGRAM_APP_ID is missing. Add it before completing the Instagram connect flow.",
      "instagram_app_id_missing",
    );
  }

  if (!appSecret) {
    throw new InstagramOAuthError(
      "INSTAGRAM_APP_SECRET is missing. Add it before completing the Instagram connect flow.",
      "instagram_app_secret_missing",
    );
  }

  const body = new URLSearchParams({
    client_id: appId,
    client_secret: appSecret,
    grant_type: "authorization_code",
    code: params.code,
    redirect_uri: getInstagramCallbackUrl(params.requestUrl),
  });

  let response: Response;

  try {
    response = await fetch(INSTAGRAM_SHORT_LIVED_TOKEN_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    });
  } catch {
    throw new InstagramOAuthError(
      "The Instagram token endpoint could not be reached. Try again when the network is available.",
      "instagram_token_endpoint_unreachable",
    );
  }

  const payload =
    (await response.json().catch(() => null)) as InstagramShortLivedTokenResponse | null;

  if (!response.ok || !payload?.access_token) {
    if (response.status === 400 || response.status === 401) {
      throw new InstagramOAuthError(
        buildInstagramErrorMessage(
          "Instagram rejected the authorization code. Start the connection flow again.",
          payload,
        ),
        "instagram_authorization_code_rejected",
      );
    }

    if (response.status === 429 || response.status >= 500) {
      throw new InstagramOAuthError(
        buildInstagramErrorMessage(
          "The Instagram token exchange is temporarily unavailable. Try the connection again shortly.",
          payload,
        ),
        "instagram_token_exchange_retryable",
      );
    }

    throw new InstagramOAuthError(
      buildInstagramErrorMessage("Instagram token exchange failed unexpectedly.", payload),
      "instagram_token_exchange_failed",
    );
  }

  return {
    accessToken: payload.access_token,
  } as const;
}

async function exchangeInstagramLongLivedAccessToken(shortLivedAccessToken: string) {
  const { appSecret } = getInstagramClientConfig();

  if (!appSecret) {
    throw new InstagramOAuthError(
      "INSTAGRAM_APP_SECRET is missing. Add it before completing the Instagram connect flow.",
      "instagram_app_secret_missing",
    );
  }

  const tokenUrl = new URL(INSTAGRAM_LONG_LIVED_TOKEN_ENDPOINT);
  tokenUrl.searchParams.set("grant_type", "ig_exchange_token");
  tokenUrl.searchParams.set("client_secret", appSecret);
  tokenUrl.searchParams.set("access_token", shortLivedAccessToken);

  let response: Response;

  try {
    response = await fetch(tokenUrl.toString());
  } catch {
    throw new InstagramOAuthError(
      "The Instagram long-lived token endpoint could not be reached. Try again when the network is available.",
      "instagram_long_lived_token_endpoint_unreachable",
    );
  }

  const payload =
    (await response.json().catch(() => null)) as InstagramLongLivedTokenResponse | null;

  if (!response.ok || !payload?.access_token) {
    if (response.status === 400 || response.status === 401) {
      throw new InstagramOAuthError(
        buildInstagramErrorMessage(
          "Instagram did not accept the short-lived token returned by the connect flow.",
          payload,
        ),
        "instagram_long_lived_token_rejected",
      );
    }

    if (response.status === 429 || response.status >= 500) {
      throw new InstagramOAuthError(
        buildInstagramErrorMessage(
          "Instagram long-lived token exchange is temporarily unavailable. Try the connection again shortly.",
          payload,
        ),
        "instagram_long_lived_token_retryable",
      );
    }

    throw new InstagramOAuthError(
      buildInstagramErrorMessage("Instagram long-lived token exchange failed unexpectedly.", payload),
      "instagram_long_lived_token_failed",
    );
  }

  return {
    accessToken: payload.access_token,
    expiresIn: payload.expires_in ?? null,
  } as const;
}

export async function exchangeInstagramAuthorizationCode(params: {
  code: string;
  requestUrl: string;
}) {
  const shortLivedToken = await exchangeInstagramShortLivedAuthorizationCode(params);
  const longLivedToken = await exchangeInstagramLongLivedAccessToken(shortLivedToken.accessToken);

  return {
    accessToken: longLivedToken.accessToken,
    refreshToken: null,
    tokenExpiresAt:
      typeof longLivedToken.expiresIn === "number"
        ? new Date(Date.now() + longLivedToken.expiresIn * 1000)
        : null,
    scope: INSTAGRAM_OAUTH_SCOPES.join(","),
  } satisfies InstagramOAuthTokens;
}

export async function getAuthenticatedInstagramUser(accessToken: string) {
  const { apiVersion } = getInstagramClientConfig();
  const meUrl = new URL(`${INSTAGRAM_ME_ENDPOINT_BASE}/${apiVersion}/me`);
  meUrl.searchParams.set("fields", "id,username");
  meUrl.searchParams.set("access_token", accessToken);

  let response: Response;

  try {
    response = await fetch(meUrl.toString());
  } catch {
    throw new InstagramOAuthError(
      "The Instagram profile endpoint could not be reached. Try the connection again shortly.",
      "instagram_user_lookup_unreachable",
    );
  }

  const payload = (await response.json().catch(() => null)) as InstagramUserResponse | null;

  if (!response.ok || !payload?.id) {
    if (response.status === 401) {
      throw new InstagramOAuthError(
        buildInstagramErrorMessage(
          "Instagram did not accept the access token returned by the connect flow.",
          payload,
        ),
        "instagram_user_lookup_unauthorized",
      );
    }

    if (response.status === 429 || response.status >= 500) {
      throw new InstagramOAuthError(
        buildInstagramErrorMessage(
          "Instagram profile lookup is temporarily unavailable. Try again shortly.",
          payload,
        ),
        "instagram_user_lookup_retryable",
      );
    }

    throw new InstagramOAuthError(
      buildInstagramErrorMessage(
        "Instagram did not return a usable account identity for this connection.",
        payload,
      ),
      "instagram_user_lookup_failed",
    );
  }

  return {
    id: payload.id,
    username: payload.username?.trim() || null,
    name: payload.name?.trim() || null,
  } satisfies InstagramAuthenticatedUser;
}

async function findInstagramAuthorization(workspaceId: number, providerUserId: string) {
  const db = getDb();

  const rows = await db
    .select({
      id: providerAuthorizations.id,
    })
    .from(providerAuthorizations)
    .where(
      and(
        eq(providerAuthorizations.workspaceId, workspaceId),
        eq(providerAuthorizations.provider, "instagram"),
        eq(providerAuthorizations.providerUserId, providerUserId),
      ),
    );

  return rows[0] satisfies ExistingProviderAuthorization | undefined;
}

async function findInstagramConnectedAccount(workspaceId: number, platformAccountId: string) {
  const db = getDb();

  const rows = await db
    .select({
      id: connectedAccounts.id,
      userLabel: connectedAccounts.userLabel,
    })
    .from(connectedAccounts)
    .where(
      and(
        eq(connectedAccounts.workspaceId, workspaceId),
        eq(connectedAccounts.platform, "instagram"),
        eq(connectedAccounts.platformAccountId, platformAccountId),
      ),
    );

  return rows[0] satisfies ExistingConnectedAccount | undefined;
}

async function buildUniqueUserLabel(workspaceId: number, preferredLabel: string) {
  const db = getDb();
  const normalizedPreferredLabel = buildConnectedAccountLabelCandidate(preferredLabel);

  const existingRows = await db
    .select({
      userLabel: connectedAccounts.userLabel,
    })
    .from(connectedAccounts)
    .where(eq(connectedAccounts.workspaceId, workspaceId));

  const existingLabels = new Set(existingRows.map((row) => row.userLabel.toLowerCase()));

  if (!existingLabels.has(normalizedPreferredLabel.toLowerCase())) {
    return normalizedPreferredLabel;
  }

  let suffix = 2;

  while (
    existingLabels.has(
      buildConnectedAccountLabelCandidate(normalizedPreferredLabel, suffix).toLowerCase(),
    )
  ) {
    suffix += 1;
  }

  return buildConnectedAccountLabelCandidate(normalizedPreferredLabel, suffix);
}

function buildDefaultInstagramAccountLabel(user: InstagramAuthenticatedUser) {
  if (user.username?.trim()) {
    return `@${user.username.trim()}`;
  }

  if (user.name?.trim()) {
    return user.name.trim();
  }

  return `instagram_${user.id}`;
}

export async function saveInstagramConnectionForDefaultWorkspace(params: {
  user: InstagramAuthenticatedUser;
  tokens: InstagramOAuthTokens;
}) {
  const workspace = await requireDefaultWorkspace();
  const db = getDb();
  const now = new Date();
  const provider = "instagram" as const;
  const existingAuthorization = await findInstagramAuthorization(workspace.id, params.user.id);

  let authorizationId = existingAuthorization?.id ?? null;

  if (authorizationId) {
    await db
      .update(providerAuthorizations)
      .set({
        providerUserName: normalizeProviderAuthorizationStorageText(
          params.user.name ?? params.user.username,
        ),
        accessToken: params.tokens.accessToken,
        refreshToken: null,
        tokenExpiresAt: params.tokens.tokenExpiresAt,
        scopes: params.tokens.scope ? params.tokens.scope.split(",").filter(Boolean) : [],
        status: "active",
        lastValidatedAt: now,
        updatedAt: now,
      })
      .where(eq(providerAuthorizations.id, authorizationId));
  } else {
    const insertedAuthorizationRows = await db
      .insert(providerAuthorizations)
      .values({
        workspaceId: workspace.id,
        provider,
        providerUserId: normalizeProviderAuthorizationStorageId(params.user.id),
        providerUserName: normalizeProviderAuthorizationStorageText(
          params.user.name ?? params.user.username,
        ),
        accessToken: params.tokens.accessToken,
        refreshToken: null,
        tokenExpiresAt: params.tokens.tokenExpiresAt,
        scopes: params.tokens.scope ? params.tokens.scope.split(",").filter(Boolean) : [],
        status: "active",
        lastValidatedAt: now,
      })
      .returning({
        id: providerAuthorizations.id,
      });

    authorizationId = insertedAuthorizationRows[0].id;
  }

  const exactAccount = await findInstagramConnectedAccount(workspace.id, params.user.id);

  if (exactAccount) {
    await db
      .update(connectedAccounts)
      .set({
        providerAuthorizationId: authorizationId,
        platform: "instagram",
        accountType: "instagram_business",
        platformAccountId: buildConnectedAccountLabelCandidate(params.user.id),
        platformHandle: normalizeConnectedAccountStorageText(
          params.user.username ? `@${params.user.username}` : null,
        ),
        platformDisplayName: normalizeConnectedAccountStorageText(
          params.user.name ?? params.user.username,
        ),
        userLabel: exactAccount.userLabel,
        status: "active",
        lastValidatedAt: now,
        metadata: {
          connectionMethod: "instagram_login",
        },
        updatedAt: now,
      })
      .where(eq(connectedAccounts.id, exactAccount.id));

    return {
      action: existingAuthorization ? "refreshed" : "created",
      accountLabel: exactAccount.userLabel,
    } as const;
  }

  const generatedUserLabel = await buildUniqueUserLabel(
    workspace.id,
    buildDefaultInstagramAccountLabel(params.user),
  );

  await db.insert(connectedAccounts).values({
    workspaceId: workspace.id,
    providerAuthorizationId: authorizationId,
    platform: "instagram",
    accountType: "instagram_business",
    platformAccountId: buildConnectedAccountLabelCandidate(params.user.id),
    platformHandle: normalizeConnectedAccountStorageText(
      params.user.username ? `@${params.user.username}` : null,
    ),
    platformDisplayName: normalizeConnectedAccountStorageText(
      params.user.name ?? params.user.username,
    ),
    userLabel: generatedUserLabel,
    status: "active",
    lastValidatedAt: now,
    metadata: {
      connectionMethod: "instagram_login",
    },
  });

  return {
    action: existingAuthorization ? "refreshed" : "created",
    accountLabel: generatedUserLabel,
  } as const;
}
