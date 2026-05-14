import { eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { connectedAccounts, providerAuthorizations } from "@/lib/db/schema";
import {
  PermanentPublishError,
  ReconnectRequiredError,
  RetryablePublishError,
} from "@/lib/publishing/errors";

const TIKTOK_TOKEN_ENDPOINT = "https://open.tiktokapis.com/v2/oauth/token/";
const TIKTOK_CREATOR_INFO_ENDPOINT =
  "https://open.tiktokapis.com/v2/post/publish/creator_info/query/";
const TIKTOK_TOKEN_REFRESH_SKEW_MS = 5 * 60 * 1000;

type TikTokTokenResponse = {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  scope?: string;
  error?: string;
  error_description?: string;
};

type TikTokCreatorInfoResponse = {
  data?: {
    privacy_level_options?: string[];
    comment_disabled?: boolean;
  };
  error?: {
    code?: string;
    message?: string;
  };
};

export type TikTokApiAccount = {
  authorizationId: number;
  connectedAccountId: number;
  accessToken: string | null;
  refreshToken: string | null;
  tokenExpiresAt: Date | null;
};

export type TikTokCreatorInfoResult = {
  privacyLevelOptions: string[];
  commentDisabled: boolean;
};

function getTikTokClientConfig() {
  return {
    clientKey: process.env.TIKTOK_CLIENT_KEY?.trim() || null,
    clientSecret: process.env.TIKTOK_CLIENT_SECRET?.trim() || null,
  };
}

function buildTikTokErrorMessage(
  fallback: string,
  payload?: TikTokTokenResponse | TikTokCreatorInfoResponse | Record<string, unknown> | null,
) {
  if (
    payload &&
    "error_description" in payload &&
    typeof payload.error_description === "string" &&
    payload.error_description.trim()
  ) {
    return payload.error_description;
  }

  if (
    payload &&
    "error" in payload &&
    typeof payload.error === "object" &&
    payload.error &&
    "message" in payload.error &&
    typeof payload.error.message === "string" &&
    payload.error.message.trim()
  ) {
    return payload.error.message;
  }

  if (
    payload &&
    "error" in payload &&
    typeof payload.error === "string" &&
    payload.error.trim()
  ) {
    return payload.error;
  }

  return fallback;
}

async function updateAuthorization(
  authorizationId: number,
  values: Partial<typeof providerAuthorizations.$inferInsert>,
) {
  const db = getDb();

  await db
    .update(providerAuthorizations)
    .set({
      ...values,
      updatedAt: new Date(),
    })
    .where(eq(providerAuthorizations.id, authorizationId));
}

async function updateConnectedAccount(
  connectedAccountId: number,
  values: Partial<typeof connectedAccounts.$inferInsert>,
) {
  const db = getDb();

  await db
    .update(connectedAccounts)
    .set({
      ...values,
      updatedAt: new Date(),
    })
    .where(eq(connectedAccounts.id, connectedAccountId));
}

async function markTikTokReconnectRequired(
  account: TikTokApiAccount,
  authorizationStatus: "expired" | "revoked" | "error",
) {
  const now = new Date();
  const db = getDb();

  await db
    .update(providerAuthorizations)
    .set({
      status: authorizationStatus,
      lastValidatedAt: now,
      updatedAt: now,
    })
    .where(eq(providerAuthorizations.id, account.authorizationId));

  await db
    .update(connectedAccounts)
    .set({
      status: "reconnect_needed",
      lastValidatedAt: now,
      updatedAt: now,
    })
    .where(eq(connectedAccounts.id, account.connectedAccountId));
}

async function refreshTikTokAccessToken(account: TikTokApiAccount) {
  const refreshToken = account.refreshToken?.trim();

  if (!refreshToken) {
    await markTikTokReconnectRequired(account, "expired");

    throw new ReconnectRequiredError(
      "The TikTok connection does not have a refresh token. Reconnect the account to continue.",
      "tiktok_refresh_token_missing",
    );
  }

  const { clientKey, clientSecret } = getTikTokClientConfig();

  if (!clientKey || !clientSecret) {
    throw new PermanentPublishError(
      "TikTok client credentials are missing. Add TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET.",
      "tiktok_client_credentials_missing",
    );
  }

  let response: Response;

  try {
    response = await fetch(TIKTOK_TOKEN_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "Cache-Control": "no-cache",
      },
      body: new URLSearchParams({
        client_key: clientKey,
        client_secret: clientSecret,
        grant_type: "refresh_token",
        refresh_token: refreshToken,
      }),
    });
  } catch {
    throw new RetryablePublishError(
      "The TikTok token endpoint could not be reached.",
      "tiktok_token_endpoint_unreachable",
      null,
    );
  }

  const payload = (await response.json().catch(() => null)) as TikTokTokenResponse | null;

  if (!response.ok || !payload?.access_token) {
    if (response.status === 400 || response.status === 401) {
      await markTikTokReconnectRequired(account, "revoked");

      throw new ReconnectRequiredError(
        buildTikTokErrorMessage(
          "TikTok rejected the refresh token. Reconnect the account to continue.",
          payload,
        ),
        "tiktok_refresh_rejected",
        payload as Record<string, unknown> | null,
      );
    }

    if (response.status === 429 || response.status >= 500) {
      throw new RetryablePublishError(
        buildTikTokErrorMessage(
          "TikTok token refresh is temporarily unavailable.",
          payload,
        ),
        "tiktok_token_refresh_retryable",
        payload as Record<string, unknown> | null,
      );
    }

    throw new PermanentPublishError(
      buildTikTokErrorMessage("TikTok token refresh failed unexpectedly.", payload),
      "tiktok_token_refresh_failed",
      payload as Record<string, unknown> | null,
    );
  }

  const nextTokenExpiresAt =
    typeof payload.expires_in === "number" && Number.isFinite(payload.expires_in)
      ? new Date(Date.now() + payload.expires_in * 1000)
      : null;

  await updateAuthorization(account.authorizationId, {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token ?? refreshToken,
    tokenExpiresAt: nextTokenExpiresAt,
    scopes: payload.scope ? payload.scope.split(",").map((v) => v.trim()).filter(Boolean) : [],
    status: "active",
    lastValidatedAt: new Date(),
  });

  await updateConnectedAccount(account.connectedAccountId, {
    status: "active",
    lastValidatedAt: new Date(),
  });

  account.accessToken = payload.access_token;
  account.tokenExpiresAt = nextTokenExpiresAt;

  return payload.access_token;
}

export async function getUsableTikTokAccessToken(account: TikTokApiAccount) {
  const accessToken = account.accessToken?.trim() ?? null;

  if (!accessToken) {
    return refreshTikTokAccessToken(account);
  }

  if (
    account.tokenExpiresAt &&
    account.tokenExpiresAt.getTime() <= Date.now() + TIKTOK_TOKEN_REFRESH_SKEW_MS
  ) {
    return refreshTikTokAccessToken(account);
  }

  return accessToken;
}

export async function listTikTokCreatorInfo(
  account: TikTokApiAccount,
): Promise<TikTokCreatorInfoResult> {
  const accessToken = await getUsableTikTokAccessToken(account);

  let response: Response;

  try {
    response = await fetch(TIKTOK_CREATOR_INFO_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
      },
    });
  } catch {
    throw new RetryablePublishError(
      "TikTok creator info could not be loaded right now.",
      "tiktok_creator_info_unreachable",
      null,
    );
  }

  const payload = (await response.json().catch(() => null)) as TikTokCreatorInfoResponse | null;

  if (response.ok && payload?.data) {
    const options = Array.isArray(payload.data.privacy_level_options)
      ? payload.data.privacy_level_options.filter((v): v is string => typeof v === "string")
      : [];

    return {
      privacyLevelOptions: options,
      commentDisabled: payload.data.comment_disabled === true,
    };
  }

  const errorCode =
    payload?.error && typeof payload.error === "object" && typeof payload.error.code === "string"
      ? payload.error.code.trim()
      : null;

  if (
    response.status === 401 ||
    errorCode === "access_token_invalid" ||
    errorCode === "scope_not_authorized"
  ) {
    await markTikTokReconnectRequired(account, "expired");

    throw new ReconnectRequiredError(
      buildTikTokErrorMessage(
        "TikTok rejected the current access token. Reconnect the account to continue.",
        payload,
      ),
      "tiktok_access_token_rejected",
      payload as Record<string, unknown> | null,
    );
  }

  if (response.status === 429 || response.status >= 500) {
    throw new RetryablePublishError(
      buildTikTokErrorMessage(
        "TikTok creator info is temporarily unavailable.",
        payload,
      ),
      "tiktok_creator_info_retryable",
      payload as Record<string, unknown> | null,
    );
  }

  throw new PermanentPublishError(
    buildTikTokErrorMessage("TikTok rejected the creator info request.", payload),
    "tiktok_creator_info_rejected",
    payload as Record<string, unknown> | null,
  );
}
