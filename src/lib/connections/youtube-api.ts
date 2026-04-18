import { eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { connectedAccounts, providerAuthorizations } from "@/lib/db/schema";
import { YOUTUBE_OAUTH_SCOPES } from "@/lib/connections/youtube-oauth";
import {
  PermanentPublishError,
  ReconnectRequiredError,
  RetryablePublishError,
} from "@/lib/publishing/errors";

const YOUTUBE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const YOUTUBE_PLAYLISTS_ENDPOINT = "https://www.googleapis.com/youtube/v3/playlists";
const YOUTUBE_PLAYLIST_ITEMS_ENDPOINT = "https://www.googleapis.com/youtube/v3/playlistItems";
const YOUTUBE_TOKEN_REFRESH_SKEW_MS = 5 * 60 * 1000;

type YouTubeRefreshTokenResponse = {
  access_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
};

type YouTubePlaylistsResponse = {
  items?: Array<{
    id?: string;
    snippet?: {
      title?: string;
    };
  }>;
  nextPageToken?: string;
  error?: {
    message?: string;
  };
};

type YouTubePlaylistInsertResponse = {
  id?: string;
  error?: {
    code?: number;
    message?: string;
    errors?: Array<{
      reason?: string;
    }>;
  };
};

export type YouTubeApiAccount = {
  authorizationId: number;
  connectedAccountId: number;
  accessToken: string | null;
  refreshToken: string | null;
  tokenExpiresAt: Date | null;
};

export type YouTubePlaylistOption = {
  id: string;
  title: string;
};

const YOUTUBE_PLAYLIST_WRITE_SCOPES = new Set([
  "https://www.googleapis.com/auth/youtube",
  "https://www.googleapis.com/auth/youtube.force-ssl",
  "https://www.googleapis.com/auth/youtubepartner",
]);

export function hasYouTubePlaylistWriteScope(scopes: readonly string[] | null | undefined) {
  return (scopes ?? []).some((scope) => YOUTUBE_PLAYLIST_WRITE_SCOPES.has(scope));
}

export function getYouTubePlaylistReconnectMessage() {
  return "Reconnect this YouTube channel to grant playlist permissions before choosing a playlist.";
}

export function getMissingYouTubeReconnectScopes(scopes: readonly string[] | null | undefined) {
  const existingScopes = new Set(scopes ?? []);

  return YOUTUBE_OAUTH_SCOPES.filter((scope) => !existingScopes.has(scope));
}

function isYouTubePlaylistScopeError(
  payload: YouTubePlaylistInsertResponse | Record<string, unknown> | null,
) {
  if (!payload || !("error" in payload) || typeof payload.error !== "object" || !payload.error) {
    return false;
  }

  const error = payload.error as {
    message?: string;
    errors?: Array<{ reason?: string }>;
  };
  const message = error.message?.toLowerCase() ?? "";
  const reasons = (error.errors ?? [])
    .map((item) => item.reason?.toLowerCase() ?? "")
    .filter(Boolean);

  return (
    message.includes("insufficient authentication scopes")
    || reasons.includes("insufficientpermissions")
    || reasons.includes("forbidden")
  );
}

function buildYouTubeErrorMessage(
  fallback: string,
  payload?:
    | YouTubeRefreshTokenResponse
    | YouTubePlaylistsResponse
    | YouTubePlaylistInsertResponse
    | Record<string, unknown>
    | null,
) {
  if (!payload) {
    return fallback;
  }

  if (
    "error_description" in payload
    && typeof payload.error_description === "string"
    && payload.error_description.trim()
  ) {
    return payload.error_description;
  }

  if ("error" in payload && typeof payload.error === "object" && payload.error) {
    const errorMessage =
      "message" in payload.error && typeof payload.error.message === "string"
        ? payload.error.message
        : null;

    if (errorMessage?.trim()) {
      return errorMessage;
    }
  }

  if ("error" in payload && typeof payload.error === "string" && payload.error.trim()) {
    return payload.error;
  }

  const directMessage =
    "message" in payload && typeof payload.message === "string" ? payload.message : null;

  if (directMessage?.trim()) {
    return directMessage;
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

export async function markYouTubeReconnectRequired(
  account: YouTubeApiAccount,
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

async function refreshYouTubeAccessToken(account: YouTubeApiAccount) {
  if (!account.refreshToken) {
    await markYouTubeReconnectRequired(account, "expired");

    throw new ReconnectRequiredError(
      "The YouTube connection no longer has a refresh token. Reconnect the Google account to continue.",
      "youtube_refresh_token_missing",
      null,
    );
  }

  let response: Response;

  try {
    response = await fetch(YOUTUBE_TOKEN_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        client_id: process.env.YOUTUBE_CLIENT_ID?.trim() ?? "",
        client_secret: process.env.YOUTUBE_CLIENT_SECRET?.trim() ?? "",
        grant_type: "refresh_token",
        refresh_token: account.refreshToken,
      }),
    });
  } catch {
    throw new RetryablePublishError(
      "The Google token refresh endpoint could not be reached.",
      "youtube_token_refresh_network_error",
      null,
    );
  }

  const payload = (await response.json().catch(() => null)) as YouTubeRefreshTokenResponse | null;

  if (response.status === 400 || response.status === 401) {
    await markYouTubeReconnectRequired(account, "expired");

    throw new ReconnectRequiredError(
      buildYouTubeErrorMessage(
        "Google rejected the saved YouTube refresh token. Reconnect the YouTube account to continue.",
        payload as Record<string, unknown> | null,
      ),
      "youtube_refresh_token_rejected",
      payload as Record<string, unknown> | null,
    );
  }

  if (response.status === 429 || response.status >= 500) {
    throw new RetryablePublishError(
      buildYouTubeErrorMessage(
        "Google temporarily rejected the YouTube token refresh.",
        payload as Record<string, unknown> | null,
      ),
      response.status === 429 ? "youtube_token_refresh_rate_limited" : "youtube_token_refresh_retryable",
      payload as Record<string, unknown> | null,
    );
  }

  const accessToken = payload?.access_token?.trim();

  if (!response.ok || !accessToken) {
    throw new PermanentPublishError(
      buildYouTubeErrorMessage(
        "Google did not return a usable YouTube access token.",
        payload as Record<string, unknown> | null,
      ),
      "youtube_token_refresh_invalid",
      payload as Record<string, unknown> | null,
    );
  }

  const expiresInSeconds =
    typeof payload?.expires_in === "number" && Number.isFinite(payload.expires_in)
      ? payload.expires_in
      : null;
  const tokenExpiresAt =
    expiresInSeconds != null ? new Date(Date.now() + expiresInSeconds * 1000) : null;
  const now = new Date();

  await updateAuthorization(account.authorizationId, {
    accessToken,
    refreshToken: account.refreshToken,
    tokenExpiresAt,
    scopes: payload?.scope ? payload.scope.split(" ").filter(Boolean) : [],
    status: "active",
    lastValidatedAt: now,
  });

  await updateConnectedAccount(account.connectedAccountId, {
    status: "active",
    lastValidatedAt: now,
  });

  account.accessToken = accessToken;
  account.tokenExpiresAt = tokenExpiresAt;

  return accessToken;
}

export async function getUsableYouTubeAccessToken(account: YouTubeApiAccount) {
  const accessToken = account.accessToken?.trim() ?? null;

  if (!accessToken) {
    return refreshYouTubeAccessToken(account);
  }

  if (
    account.tokenExpiresAt &&
    account.tokenExpiresAt.getTime() <= Date.now() + YOUTUBE_TOKEN_REFRESH_SKEW_MS
  ) {
    return refreshYouTubeAccessToken(account);
  }

  return accessToken;
}

export async function listYouTubePlaylists(account: YouTubeApiAccount) {
  const accessToken = await getUsableYouTubeAccessToken(account);
  const playlists: YouTubePlaylistOption[] = [];
  let pageToken: string | null = null;

  do {
    const playlistsUrl = new URL(YOUTUBE_PLAYLISTS_ENDPOINT);
    playlistsUrl.searchParams.set("part", "id,snippet");
    playlistsUrl.searchParams.set("mine", "true");
    playlistsUrl.searchParams.set("maxResults", "50");

    if (pageToken) {
      playlistsUrl.searchParams.set("pageToken", pageToken);
    }

    let response: Response;

    try {
      response = await fetch(playlistsUrl.toString(), {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });
    } catch {
      throw new RetryablePublishError(
        "The YouTube playlists endpoint could not be reached.",
        "youtube_playlists_network_error",
        null,
      );
    }

    const payload = (await response.json().catch(() => null)) as YouTubePlaylistsResponse | null;

    if (response.status === 401) {
      await markYouTubeReconnectRequired(account, "expired");

      throw new ReconnectRequiredError(
        buildYouTubeErrorMessage(
          "Google rejected the YouTube playlists lookup. Reconnect the Google account to continue.",
          payload as Record<string, unknown> | null,
        ),
        "youtube_playlists_token_rejected",
        payload as Record<string, unknown> | null,
      );
    }

    if (response.status === 429 || response.status >= 500) {
      throw new RetryablePublishError(
        buildYouTubeErrorMessage(
          "The YouTube playlists lookup is temporarily unavailable.",
          payload as Record<string, unknown> | null,
        ),
        response.status === 429 ? "youtube_playlists_rate_limited" : "youtube_playlists_retryable",
        payload as Record<string, unknown> | null,
      );
    }

    if (!response.ok) {
      throw new PermanentPublishError(
        buildYouTubeErrorMessage(
          "YouTube did not return a usable playlist list.",
          payload as Record<string, unknown> | null,
        ),
        "youtube_playlists_rejected",
        payload as Record<string, unknown> | null,
      );
    }

    for (const item of payload?.items ?? []) {
      const id = item.id?.trim();
      const title = item.snippet?.title?.trim();

      if (!id || !title) {
        continue;
      }

      playlists.push({ id, title });
    }

    pageToken = payload?.nextPageToken?.trim() || null;
  } while (pageToken);

  return playlists;
}

export async function insertYouTubeVideoIntoPlaylist(params: {
  account: YouTubeApiAccount;
  playlistId: string;
  videoId: string;
}) {
  const accessToken = await getUsableYouTubeAccessToken(params.account);
  const insertUrl = new URL(YOUTUBE_PLAYLIST_ITEMS_ENDPOINT);
  insertUrl.searchParams.set("part", "snippet");

  let response: Response;

  try {
    response = await fetch(insertUrl.toString(), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
      },
      body: JSON.stringify({
        snippet: {
          playlistId: params.playlistId,
          resourceId: {
            kind: "youtube#video",
            videoId: params.videoId,
          },
        },
      }),
    });
  } catch {
    throw new RetryablePublishError(
      "The YouTube playlist endpoint could not be reached.",
      "youtube_playlist_insert_network_error",
      null,
    );
  }

  const payload = (await response.json().catch(() => null)) as YouTubePlaylistInsertResponse | null;

  if (response.status === 401) {
    await markYouTubeReconnectRequired(params.account, "expired");

    throw new ReconnectRequiredError(
      buildYouTubeErrorMessage(
        "Google rejected the YouTube playlist insert. Reconnect the Google account to continue.",
        payload as Record<string, unknown> | null,
      ),
      "youtube_playlist_insert_token_rejected",
      payload as Record<string, unknown> | null,
    );
  }

  if (response.status === 403 && isYouTubePlaylistScopeError(payload as Record<string, unknown> | null)) {
    throw new ReconnectRequiredError(
      getYouTubePlaylistReconnectMessage(),
      "youtube_playlist_insert_scope_missing",
      payload as Record<string, unknown> | null,
    );
  }

  if (response.status === 429 || response.status >= 500) {
    throw new RetryablePublishError(
      buildYouTubeErrorMessage(
        "The YouTube playlist insert is temporarily unavailable.",
        payload as Record<string, unknown> | null,
      ),
      response.status === 429
        ? "youtube_playlist_insert_rate_limited"
        : "youtube_playlist_insert_retryable",
      payload as Record<string, unknown> | null,
    );
  }

  if (!response.ok) {
    throw new PermanentPublishError(
      buildYouTubeErrorMessage(
        "YouTube rejected adding the uploaded video to the selected playlist.",
        payload as Record<string, unknown> | null,
      ),
      "youtube_playlist_insert_rejected",
      payload as Record<string, unknown> | null,
    );
  }

  return payload as Record<string, unknown> | null;
}
