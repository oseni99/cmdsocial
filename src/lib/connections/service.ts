import { isRedirectError } from "next/dist/client/components/redirect-error";
import { and, desc, eq } from "drizzle-orm";

import { AuthRequiredError } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { getDatabaseSetupHint } from "@/lib/db/config";
import {
  requireCurrentUserWorkspaceAccess,
  requireDefaultWorkspace,
  requireWorkspaceOwner,
} from "@/lib/db/workspace";
import {
  connectedAccounts,
  providerAuthorizations,
} from "@/lib/db/schema";
import {
  getConnectionPlatformCardCopy,
  type ConnectablePlatform,
} from "@/lib/connections/platform-config";
import type {
  LinkedInAuthenticatedUser,
  LinkedInOAuthTokens,
} from "@/lib/connections/linkedin-oauth";
import type {
  MetaAuthenticatedUser,
  MetaDiscoveredDestinations,
  MetaOAuthTokens,
} from "@/lib/connections/meta-oauth";
import type {
  ThreadsAuthenticatedUser,
  ThreadsOAuthTokens,
} from "@/lib/connections/threads-oauth";
import type {
  TikTokAuthenticatedUser,
  TikTokOAuthTokens,
} from "@/lib/connections/tiktok-oauth";
import type {
  YouTubeAuthenticatedChannel,
  YouTubeOAuthTokens,
} from "@/lib/connections/youtube-oauth";
import type {
  XAuthenticatedUser,
  XOAuth1AccessTokens,
  XOAuthTokens,
} from "@/lib/connections/x-oauth";

type DefaultWorkspace = Awaited<ReturnType<typeof requireDefaultWorkspace>>;
type WorkspaceAccess = Awaited<ReturnType<typeof requireCurrentUserWorkspaceAccess>>;

export type WorkspaceConnection = {
  id: number;
  providerAuthorizationId: number;
  platform: ConnectablePlatform;
  accountType:
    | "x_account"
    | "linkedin_member"
    | "linkedin_organization"
    | "instagram_business"
    | "facebook_page"
    | "threads_profile"
    | "tiktok_creator"
    | "youtube_channel";
  accountLabel: string;
  platformHandle: string | null;
  platformDisplayName: string | null;
  platformAccountId: string;
  status: "active" | "reconnect_needed" | "disconnected" | "error";
  authorizationStatus: "active" | "expired" | "revoked" | "error";
  tokenExpiresAt: Date | null;
  lastValidatedAt: Date | null;
  updatedAt: Date;
  hasAccessToken: boolean;
  hasRefreshToken: boolean;
  metadata: Record<string, unknown>;
};

export type PlatformConnectionCard = {
  platform: ConnectablePlatform;
  label: string;
  availability: "live" | "planned";
  status: "connected" | "needs_attention" | "not_connected";
  statusLabel: string;
  headline: string;
  description: string;
  actionLabel: string;
  actionHref: string | null;
  actionDisabled: boolean;
  accounts: WorkspaceConnection[];
};

export type ConnectionsWorkspaceState =
  | {
      status: "ready";
      workspace: WorkspaceAccess;
      items: WorkspaceConnection[];
      platformCards: PlatformConnectionCard[];
      summary: {
        totalConnections: number;
        activeConnections: number;
        needsAttention: number;
        configuredPlatforms: number;
      };
      primaryXConnection: WorkspaceConnection | null;
    }
  | {
      status: "empty";
      message: string;
    }
  | {
      status: "error";
      message: string;
    };

type ExistingProviderAuthorization = {
  id: number;
};

type ExistingConnectedAccount = {
  id: number;
  userLabel: string;
};

const PLATFORM_ORDER: ConnectablePlatform[] = [
  "x",
  "linkedin",
  "threads",
  "instagram",
  "facebook",
  "tiktok",
  "youtube",
];
const CONNECTED_ACCOUNT_TEXT_MAX_LENGTH = 255;

export function normalizeConnectedAccountStorageText(value: string | null | undefined) {
  const trimmedValue = value?.trim() ?? "";

  if (!trimmedValue) {
    return null;
  }

  return trimmedValue.slice(0, CONNECTED_ACCOUNT_TEXT_MAX_LENGTH);
}

export function normalizeProviderAuthorizationStorageText(value: string | null | undefined) {
  const trimmedValue = value?.trim() ?? "";

  if (!trimmedValue) {
    return null;
  }

  return trimmedValue.slice(0, CONNECTED_ACCOUNT_TEXT_MAX_LENGTH);
}

export function normalizeProviderAuthorizationStorageId(value: string) {
  return normalizeProviderAuthorizationStorageText(value) ?? "provider_user";
}

export function buildConnectedAccountLabelCandidate(preferredLabel: string, suffix?: number) {
  const normalizedBase =
    normalizeConnectedAccountStorageText(preferredLabel) ?? "connected_account";

  if (!suffix || suffix < 2) {
    return normalizedBase;
  }

  const suffixText = `_${suffix}`;
  const maxBaseLength = CONNECTED_ACCOUNT_TEXT_MAX_LENGTH - suffixText.length;

  return `${normalizedBase.slice(0, maxBaseLength)}${suffixText}`;
}

function getMetaApiVersion() {
  return process.env.META_API_VERSION?.trim() || "v25.0";
}

export async function subscribeFacebookPageToFeedWebhook(params: {
  pageId: string;
  pageAccessToken: string | null;
}) {
  const pageAccessToken = params.pageAccessToken?.trim() || null;

  if (!pageAccessToken) {
    return {
      ok: false,
      reason: "missing_page_access_token" as const,
    };
  }

  const endpoint = new URL(
    `https://graph.facebook.com/${getMetaApiVersion()}/${params.pageId}/subscribed_apps`,
  );
  const body = new URLSearchParams({
    access_token: pageAccessToken,
    subscribed_fields: "feed",
  });

  try {
    const response = await fetch(endpoint.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    });
    const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;

    if (!response.ok) {
      console.warn("[meta-page-webhook-subscribe]", {
        pageId: params.pageId,
        ok: false,
        status: response.status,
        payload,
      });

      return {
        ok: false,
        reason: "request_rejected" as const,
        payload,
      };
    }

    console.info("[meta-page-webhook-subscribe]", {
      pageId: params.pageId,
      ok: true,
    });

    return {
      ok: true,
      payload,
    };
  } catch (error) {
    console.warn("[meta-page-webhook-subscribe]", {
      pageId: params.pageId,
      ok: false,
      reason: "network_error",
      error: error instanceof Error ? error.message : String(error),
    });

    return {
      ok: false,
      reason: "network_error" as const,
    };
  }
}

function toWorkspaceConnection(
  row: {
    id: number;
    providerAuthorizationId: number;
    platform: ConnectablePlatform;
    accountType: WorkspaceConnection["accountType"];
    accountLabel: string;
    platformHandle: string | null;
    platformDisplayName: string | null;
    platformAccountId: string;
    status: WorkspaceConnection["status"];
    authorizationStatus: WorkspaceConnection["authorizationStatus"];
    accessToken: string | null;
    refreshToken: string | null;
    tokenExpiresAt: Date | null;
    lastValidatedAt: Date | null;
    authorizationLastValidatedAt: Date | null;
    updatedAt: Date;
    authorizationUpdatedAt: Date;
    metadata: Record<string, unknown>;
  },
) {
  return {
    id: row.id,
    providerAuthorizationId: row.providerAuthorizationId,
    platform: row.platform,
    accountType: row.accountType,
    accountLabel: row.accountLabel,
    platformHandle: row.platformHandle,
    platformDisplayName: row.platformDisplayName,
    platformAccountId: row.platformAccountId,
    status: row.status,
    authorizationStatus: row.authorizationStatus,
    tokenExpiresAt: row.tokenExpiresAt,
    lastValidatedAt: row.lastValidatedAt ?? row.authorizationLastValidatedAt,
    updatedAt:
      row.updatedAt.getTime() >= row.authorizationUpdatedAt.getTime()
        ? row.updatedAt
        : row.authorizationUpdatedAt,
    hasAccessToken: Boolean(row.accessToken?.trim()),
    hasRefreshToken: Boolean(row.refreshToken?.trim()),
    metadata: row.metadata,
  } satisfies WorkspaceConnection;
}

function buildDefaultAccountLabel(user: XAuthenticatedUser) {
  if (user.username?.trim()) {
    return `@${user.username.trim()}`;
  }

  if (user.name?.trim()) {
    return user.name.trim();
  }

  return user.id;
}

function buildDefaultLinkedInAccountLabel(user: LinkedInAuthenticatedUser) {
  if (user.name?.trim()) {
    return user.name.trim();
  }

  if (user.email?.trim()) {
    return user.email.trim();
  }

  return "linkedin_member";
}

function buildDefaultThreadsAccountLabel(user: ThreadsAuthenticatedUser) {
  if (user.username?.trim()) {
    return `@${user.username.trim()}`;
  }

  if (user.name?.trim()) {
    return user.name.trim();
  }

  return user.id;
}

function buildDefaultTikTokAccountLabel(user: TikTokAuthenticatedUser) {
  if (user.displayName?.trim()) {
    return user.displayName.trim();
  }

  return `tiktok_${user.id}`;
}

function buildDefaultYouTubeAccountLabel(channel: YouTubeAuthenticatedChannel) {
  if (channel.customUrl?.trim()) {
    return channel.customUrl.trim();
  }

  if (channel.title?.trim()) {
    return channel.title.trim();
  }

  return `youtube_channel_${channel.id}`;
}

function buildDefaultFacebookAccountLabel(page: { name: string | null; id: string }) {
  if (page.name?.trim()) {
    return page.name.trim();
  }

  return `facebook_page_${page.id}`;
}

function buildDefaultInstagramAccountLabel(account: {
  username: string | null;
  name: string | null;
  id: string;
}) {
  if (account.username?.trim()) {
    return `@${account.username.trim()}`;
  }

  if (account.name?.trim()) {
    return account.name.trim();
  }

  return `instagram_${account.id}`;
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

function getPlatformCardStatus(accounts: WorkspaceConnection[]) {
  if (accounts.length === 0) {
    return "not_connected" as const;
  }

  if (
    accounts.some(
      (account) => account.status !== "active" || account.authorizationStatus !== "active",
    )
  ) {
    return "needs_attention" as const;
  }

  return "connected" as const;
}

function getStatusLabel(status: PlatformConnectionCard["status"]) {
  switch (status) {
    case "connected":
      return "Connected";
    case "needs_attention":
      return "Needs attention";
    default:
      return "Not connected";
  }
}

function buildPlatformCard(
  platform: ConnectablePlatform,
  accounts: WorkspaceConnection[],
): PlatformConnectionCard {
  const status = getPlatformCardStatus(accounts);
  const connectedCount = accounts.length;
  const copy = getConnectionPlatformCardCopy(platform, connectedCount);

  return {
    platform,
    label: copy.label,
    availability: "live",
    status,
    statusLabel: getStatusLabel(status),
    headline: copy.headline,
    description: copy.description,
    actionLabel: copy.actionLabel,
    actionHref: copy.actionHref,
    actionDisabled: false,
    accounts,
  };
}

async function findProviderAuthorization(
  workspaceId: number,
  provider: "x" | "linkedin" | "meta" | "threads" | "tiktok" | "youtube",
  providerUserId: string,
) {
  const db = getDb();

  const rows = await db
    .select({
      id: providerAuthorizations.id,
    })
    .from(providerAuthorizations)
    .where(
      and(
        eq(providerAuthorizations.workspaceId, workspaceId),
        eq(providerAuthorizations.provider, provider),
        eq(providerAuthorizations.providerUserId, providerUserId),
      ),
    )
    .limit(1);

  return rows[0] satisfies ExistingProviderAuthorization | undefined;
}

async function findConnectedAccount(
  workspaceId: number,
  platform: ConnectablePlatform,
  platformAccountId: string,
) {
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
        eq(connectedAccounts.platform, platform),
        eq(connectedAccounts.platformAccountId, platformAccountId),
      ),
    )
    .limit(1);

  return rows[0] satisfies ExistingConnectedAccount | undefined;
}

async function findSeedPlaceholderXAccount(workspaceId: number) {
  const db = getDb();

  const rows = await db
    .select({
      id: connectedAccounts.id,
    })
    .from(connectedAccounts)
    .where(
      and(
        eq(connectedAccounts.workspaceId, workspaceId),
        eq(connectedAccounts.platform, "x"),
        eq(connectedAccounts.platformAccountId, "x-demo-1"),
      ),
    )
    .limit(1);

  return rows[0]?.id ?? null;
}

async function findSeedPlaceholderLinkedInAccount(workspaceId: number) {
  const db = getDb();

  const rows = await db
    .select({
      id: connectedAccounts.id,
    })
    .from(connectedAccounts)
    .where(
      and(
        eq(connectedAccounts.workspaceId, workspaceId),
        eq(connectedAccounts.platform, "linkedin"),
        eq(connectedAccounts.platformAccountId, "linkedin-demo-1"),
      ),
    )
    .limit(1);

  return rows[0]?.id ?? null;
}

export async function getConnectionsWorkspaceState(): Promise<ConnectionsWorkspaceState> {
  try {
    const workspace = await requireCurrentUserWorkspaceAccess();
    const db = getDb();

    const rows = await db
      .select({
        id: connectedAccounts.id,
        providerAuthorizationId: connectedAccounts.providerAuthorizationId,
        platform: connectedAccounts.platform,
        accountType: connectedAccounts.accountType,
        accountLabel: connectedAccounts.userLabel,
        platformHandle: connectedAccounts.platformHandle,
        platformDisplayName: connectedAccounts.platformDisplayName,
        platformAccountId: connectedAccounts.platformAccountId,
        status: connectedAccounts.status,
        authorizationStatus: providerAuthorizations.status,
        accessToken: providerAuthorizations.accessToken,
        refreshToken: providerAuthorizations.refreshToken,
        tokenExpiresAt: providerAuthorizations.tokenExpiresAt,
        lastValidatedAt: connectedAccounts.lastValidatedAt,
        authorizationLastValidatedAt: providerAuthorizations.lastValidatedAt,
        updatedAt: connectedAccounts.updatedAt,
        authorizationUpdatedAt: providerAuthorizations.updatedAt,
        metadata: connectedAccounts.metadata,
      })
      .from(connectedAccounts)
      .innerJoin(
        providerAuthorizations,
        eq(providerAuthorizations.id, connectedAccounts.providerAuthorizationId),
      )
      .where(eq(connectedAccounts.workspaceId, workspace.id))
      .orderBy(desc(connectedAccounts.updatedAt));

    const items = rows.map((row) => toWorkspaceConnection(row));
    const platformCards = PLATFORM_ORDER.map((platform) =>
      buildPlatformCard(
        platform,
        items.filter((item) => item.platform === platform),
      ),
    );

    return {
      status: "ready",
      workspace,
      items,
      platformCards,
      summary: {
        totalConnections: items.length,
        activeConnections: items.filter(
          (item) => item.status === "active" && item.authorizationStatus === "active",
        ).length,
        needsAttention: platformCards.filter((card) => card.status === "needs_attention").length,
        configuredPlatforms: platformCards.filter((card) => card.accounts.length > 0).length,
      },
      primaryXConnection: items.find((item) => item.platform === "x") ?? null,
    };
  } catch (error) {
    if (isRedirectError(error)) {
      throw error;
    }

    if (error instanceof AuthRequiredError) {
      throw error;
    }

    if (error instanceof Error && error.message.includes("No default workspace found")) {
      return {
        status: "empty",
        message: "No workspace data yet. Start Postgres, run the seed, and reload this page.",
      };
    }

    return {
      status: "error",
      message: `Database unavailable. ${getDatabaseSetupHint()}`,
    };
  }
}

export async function saveXConnectionForDefaultWorkspace(params: {
  user: XAuthenticatedUser;
  tokens: XOAuthTokens;
}) {
  const workspace = await requireWorkspaceOwner();
  const db = getDb();
  const now = new Date();
  const provider = "x" as const;
  const existingAuthorization = await findProviderAuthorization(workspace.id, provider, params.user.id);

  let authorizationId = existingAuthorization?.id ?? null;

  if (authorizationId) {
    await db
      .update(providerAuthorizations)
      .set({
        providerUserName: params.user.name,
        providerUserId: normalizeProviderAuthorizationStorageId(params.user.id),
        accessToken: params.tokens.accessToken,
        refreshToken: params.tokens.refreshToken,
        tokenExpiresAt: params.tokens.tokenExpiresAt,
        scopes: params.tokens.scope ? params.tokens.scope.split(" ").filter(Boolean) : [],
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
        providerUserName: normalizeProviderAuthorizationStorageText(params.user.name),
        accessToken: params.tokens.accessToken,
        refreshToken: params.tokens.refreshToken,
        tokenExpiresAt: params.tokens.tokenExpiresAt,
        scopes: params.tokens.scope ? params.tokens.scope.split(" ").filter(Boolean) : [],
        status: "active",
        lastValidatedAt: now,
      })
      .returning({
        id: providerAuthorizations.id,
      });

    authorizationId = insertedAuthorizationRows[0].id;
  }

  const exactAccount = await findConnectedAccount(workspace.id, "x", params.user.id);
  const placeholderAccountId = exactAccount ? null : await findSeedPlaceholderXAccount(workspace.id);
  const accountLabel = buildDefaultAccountLabel(params.user);

  if (exactAccount || placeholderAccountId) {
    const targetAccountId = exactAccount?.id ?? placeholderAccountId!;
    const preservedUserLabel = exactAccount?.userLabel ?? (await buildUniqueUserLabel(workspace.id, accountLabel));

    await db
      .update(connectedAccounts)
      .set({
        providerAuthorizationId: authorizationId,
        platform: "x",
        accountType: "x_account",
        platformAccountId: buildConnectedAccountLabelCandidate(params.user.id),
        platformHandle: normalizeConnectedAccountStorageText(
          params.user.username ? `@${params.user.username}` : null,
        ),
        platformDisplayName: normalizeConnectedAccountStorageText(params.user.name),
        userLabel: exactAccount?.userLabel ?? preservedUserLabel,
        status: "active",
        lastValidatedAt: now,
        metadata: {},
        updatedAt: now,
      })
      .where(eq(connectedAccounts.id, targetAccountId));

    return {
      connectedAccountId: targetAccountId,
      accountLabel: exactAccount?.userLabel ?? preservedUserLabel,
      action: exactAccount ? "refreshed" : "replaced_placeholder",
    } as const;
  }

  const generatedUserLabel = await buildUniqueUserLabel(workspace.id, accountLabel);
  const insertedAccountRows = await db
    .insert(connectedAccounts)
    .values({
      workspaceId: workspace.id,
      providerAuthorizationId: authorizationId,
      platform: "x",
      accountType: "x_account",
      platformAccountId: buildConnectedAccountLabelCandidate(params.user.id),
      platformHandle: normalizeConnectedAccountStorageText(
        params.user.username ? `@${params.user.username}` : null,
      ),
      platformDisplayName: normalizeConnectedAccountStorageText(params.user.name),
      userLabel: generatedUserLabel,
      status: "active",
      lastValidatedAt: now,
      metadata: {},
    })
    .returning({
      id: connectedAccounts.id,
    });

  return {
    connectedAccountId: insertedAccountRows[0].id,
    accountLabel: generatedUserLabel,
    action: "created",
  } as const;
}

export async function saveXOAuth1MediaCredentialsForDefaultWorkspace(params: {
  providerUserId: string;
  tokens: XOAuth1AccessTokens;
}) {
  const workspace = await requireWorkspaceOwner();
  const db = getDb();
  const now = new Date();
  const existingAuthorization = await findProviderAuthorization(
    workspace.id,
    "x",
    params.providerUserId,
  );

  if (!existingAuthorization) {
    throw new Error(
      "The X account must be connected with OAuth 2.0 before media credentials can be attached.",
    );
  }

  await db
    .update(providerAuthorizations)
    .set({
      xOauth1AccessToken: params.tokens.oauthToken,
      xOauth1AccessTokenSecret: params.tokens.oauthTokenSecret,
      lastValidatedAt: now,
      updatedAt: now,
    })
    .where(eq(providerAuthorizations.id, existingAuthorization.id));

  return {
    authorizationId: existingAuthorization.id,
  } as const;
}

export async function saveLinkedInConnectionForDefaultWorkspace(params: {
  user: LinkedInAuthenticatedUser;
  tokens: LinkedInOAuthTokens;
}) {
  const workspace = await requireWorkspaceOwner();
  const db = getDb();
  const now = new Date();
  const provider = "linkedin" as const;
  const existingAuthorization = await findProviderAuthorization(workspace.id, provider, params.user.id);

  let authorizationId = existingAuthorization?.id ?? null;

  if (authorizationId) {
    await db
      .update(providerAuthorizations)
      .set({
        providerUserName: normalizeProviderAuthorizationStorageText(params.user.name),
        providerUserEmail: normalizeProviderAuthorizationStorageText(params.user.email),
        accessToken: params.tokens.accessToken,
        refreshToken: params.tokens.refreshToken,
        tokenExpiresAt: params.tokens.tokenExpiresAt,
        scopes: params.tokens.scope ? params.tokens.scope.split(" ").filter(Boolean) : [],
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
        providerUserName: normalizeProviderAuthorizationStorageText(params.user.name),
        providerUserEmail: normalizeProviderAuthorizationStorageText(params.user.email),
        accessToken: params.tokens.accessToken,
        refreshToken: params.tokens.refreshToken,
        tokenExpiresAt: params.tokens.tokenExpiresAt,
        scopes: params.tokens.scope ? params.tokens.scope.split(" ").filter(Boolean) : [],
        status: "active",
        lastValidatedAt: now,
      })
      .returning({
        id: providerAuthorizations.id,
      });

    authorizationId = insertedAuthorizationRows[0].id;
  }

  const exactAccount = await findConnectedAccount(workspace.id, "linkedin", params.user.id);
  const placeholderAccountId = exactAccount ? null : await findSeedPlaceholderLinkedInAccount(workspace.id);
  const accountLabel = buildDefaultLinkedInAccountLabel(params.user);

  if (exactAccount || placeholderAccountId) {
    const targetAccountId = exactAccount?.id ?? placeholderAccountId!;
    const preservedUserLabel =
      exactAccount?.userLabel ?? (await buildUniqueUserLabel(workspace.id, accountLabel));

    await db
      .update(connectedAccounts)
      .set({
        providerAuthorizationId: authorizationId,
        platform: "linkedin",
        accountType: "linkedin_member",
        platformAccountId: buildConnectedAccountLabelCandidate(params.user.id),
        platformHandle: null,
        platformDisplayName: normalizeConnectedAccountStorageText(
          params.user.name ?? params.user.email,
        ),
        userLabel: exactAccount?.userLabel ?? preservedUserLabel,
        status: "active",
        lastValidatedAt: now,
        metadata: params.user.email ? { email: params.user.email } : {},
        updatedAt: now,
      })
      .where(eq(connectedAccounts.id, targetAccountId));

    return {
      connectedAccountId: targetAccountId,
      accountLabel: exactAccount?.userLabel ?? preservedUserLabel,
      action: exactAccount ? "refreshed" : "replaced_placeholder",
    } as const;
  }

  const generatedUserLabel = await buildUniqueUserLabel(workspace.id, accountLabel);
  const insertedAccountRows = await db
    .insert(connectedAccounts)
    .values({
      workspaceId: workspace.id,
      providerAuthorizationId: authorizationId,
      platform: "linkedin",
      accountType: "linkedin_member",
      platformAccountId: buildConnectedAccountLabelCandidate(params.user.id),
      platformHandle: null,
      platformDisplayName: normalizeConnectedAccountStorageText(
        params.user.name ?? params.user.email,
      ),
      userLabel: generatedUserLabel,
      status: "active",
      lastValidatedAt: now,
      metadata: params.user.email ? { email: params.user.email } : {},
    })
    .returning({
      id: connectedAccounts.id,
    });

  return {
    connectedAccountId: insertedAccountRows[0].id,
    accountLabel: generatedUserLabel,
    action: "created",
  } as const;
}

export async function saveMetaConnectionsForDefaultWorkspace(params: {
  user: MetaAuthenticatedUser;
  tokens: MetaOAuthTokens;
  destinations: MetaDiscoveredDestinations;
}) {
  const workspace = await requireWorkspaceOwner();
  const db = getDb();
  const now = new Date();
  const provider = "meta" as const;
  const existingAuthorization = await findProviderAuthorization(workspace.id, provider, params.user.id);

  let authorizationId = existingAuthorization?.id ?? null;

  if (authorizationId) {
    await db
      .update(providerAuthorizations)
      .set({
        providerUserName: normalizeProviderAuthorizationStorageText(params.user.name),
        providerUserEmail: normalizeProviderAuthorizationStorageText(params.user.email),
        accessToken: params.tokens.accessToken,
        refreshToken: params.tokens.refreshToken,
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
        providerUserName: normalizeProviderAuthorizationStorageText(params.user.name),
        providerUserEmail: normalizeProviderAuthorizationStorageText(params.user.email),
        accessToken: params.tokens.accessToken,
        refreshToken: params.tokens.refreshToken,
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

  let facebookPageCount = 0;
  let instagramAccountCount = 0;

  for (const page of params.destinations.facebookPages) {
    const exactAccount = await findConnectedAccount(workspace.id, "facebook", page.id);
    const defaultLabel = buildDefaultFacebookAccountLabel(page);

    if (exactAccount) {
      await db
        .update(connectedAccounts)
        .set({
          providerAuthorizationId: authorizationId,
          platform: "facebook",
          accountType: "facebook_page",
          platformAccountId: buildConnectedAccountLabelCandidate(page.id),
          platformHandle: null,
          platformDisplayName: normalizeConnectedAccountStorageText(page.name),
          userLabel: exactAccount.userLabel,
          status: "active",
          lastValidatedAt: now,
          metadata: {
            pageAccessToken: page.accessToken,
          },
          updatedAt: now,
        })
        .where(eq(connectedAccounts.id, exactAccount.id));
    } else {
      const generatedUserLabel = await buildUniqueUserLabel(workspace.id, defaultLabel);

      await db.insert(connectedAccounts).values({
        workspaceId: workspace.id,
        providerAuthorizationId: authorizationId,
        platform: "facebook",
        accountType: "facebook_page",
        platformAccountId: buildConnectedAccountLabelCandidate(page.id),
        platformHandle: null,
        platformDisplayName: normalizeConnectedAccountStorageText(page.name),
        userLabel: generatedUserLabel,
        status: "active",
        lastValidatedAt: now,
        metadata: {
          pageAccessToken: page.accessToken,
        },
      });
    }

    await subscribeFacebookPageToFeedWebhook({
      pageId: page.id,
      pageAccessToken: page.accessToken,
    });

    facebookPageCount += 1;
  }

  for (const instagramAccount of params.destinations.instagramAccounts) {
    const exactAccount = await findConnectedAccount(workspace.id, "instagram", instagramAccount.id);
    const defaultLabel = buildDefaultInstagramAccountLabel(instagramAccount);

    if (exactAccount) {
      await db
        .update(connectedAccounts)
        .set({
          providerAuthorizationId: authorizationId,
          platform: "instagram",
          accountType: "instagram_business",
          platformAccountId: buildConnectedAccountLabelCandidate(instagramAccount.id),
          platformHandle: normalizeConnectedAccountStorageText(
            instagramAccount.username ? `@${instagramAccount.username}` : null,
          ),
          platformDisplayName: normalizeConnectedAccountStorageText(
            instagramAccount.name ?? instagramAccount.username,
          ),
          userLabel: exactAccount.userLabel,
          status: "active",
          lastValidatedAt: now,
          metadata: {
            linkedPageId: instagramAccount.linkedPageId,
            linkedPageName: instagramAccount.linkedPageName,
            pageAccessToken: instagramAccount.pageAccessToken,
          },
          updatedAt: now,
        })
        .where(eq(connectedAccounts.id, exactAccount.id));
    } else {
      const generatedUserLabel = await buildUniqueUserLabel(workspace.id, defaultLabel);

      await db.insert(connectedAccounts).values({
        workspaceId: workspace.id,
        providerAuthorizationId: authorizationId,
        platform: "instagram",
        accountType: "instagram_business",
        platformAccountId: buildConnectedAccountLabelCandidate(instagramAccount.id),
        platformHandle: normalizeConnectedAccountStorageText(
          instagramAccount.username ? `@${instagramAccount.username}` : null,
        ),
        platformDisplayName: normalizeConnectedAccountStorageText(
          instagramAccount.name ?? instagramAccount.username,
        ),
        userLabel: generatedUserLabel,
        status: "active",
        lastValidatedAt: now,
        metadata: {
          linkedPageId: instagramAccount.linkedPageId,
          linkedPageName: instagramAccount.linkedPageName,
          pageAccessToken: instagramAccount.pageAccessToken,
        },
      });
    }

    instagramAccountCount += 1;
  }

  return {
    facebookPageCount,
    instagramAccountCount,
    action: existingAuthorization ? "refreshed" : "created",
  } as const;
}

export async function saveThreadsConnectionForDefaultWorkspace(params: {
  user: ThreadsAuthenticatedUser;
  tokens: ThreadsOAuthTokens;
}) {
  const workspace = await requireWorkspaceOwner();
  const db = getDb();
  const now = new Date();
  const provider = "threads" as const;
  const existingAuthorization = await findProviderAuthorization(workspace.id, provider, params.user.id);

  let authorizationId = existingAuthorization?.id ?? null;

  if (authorizationId) {
    await db
      .update(providerAuthorizations)
      .set({
        providerUserName: normalizeProviderAuthorizationStorageText(
          params.user.name ?? params.user.username,
        ),
        accessToken: params.tokens.accessToken,
        refreshToken: params.tokens.refreshToken,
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
        refreshToken: params.tokens.refreshToken,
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

  const exactAccount = await findConnectedAccount(workspace.id, "threads", params.user.id);
  const accountLabel = buildDefaultThreadsAccountLabel(params.user);

  if (exactAccount) {
    await db
      .update(connectedAccounts)
      .set({
        providerAuthorizationId: authorizationId,
        platform: "threads",
        accountType: "threads_profile",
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
        metadata: params.user.username ? { username: params.user.username } : {},
        updatedAt: now,
      })
      .where(eq(connectedAccounts.id, exactAccount.id));

    return {
      connectedAccountId: exactAccount.id,
      accountLabel: exactAccount.userLabel,
      action: "refreshed",
    } as const;
  }

  const generatedUserLabel = await buildUniqueUserLabel(workspace.id, accountLabel);
  const insertedAccountRows = await db
    .insert(connectedAccounts)
    .values({
      workspaceId: workspace.id,
      providerAuthorizationId: authorizationId,
      platform: "threads",
      accountType: "threads_profile",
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
      metadata: params.user.username ? { username: params.user.username } : {},
    })
    .returning({
      id: connectedAccounts.id,
    });

  return {
    connectedAccountId: insertedAccountRows[0].id,
    accountLabel: generatedUserLabel,
    action: "created",
  } as const;
}

export async function saveTikTokConnectionForDefaultWorkspace(params: {
  user: TikTokAuthenticatedUser;
  tokens: TikTokOAuthTokens;
}) {
  const workspace = await requireWorkspaceOwner();
  const db = getDb();
  const now = new Date();
  const provider = "tiktok" as const;
  const existingAuthorization = await findProviderAuthorization(workspace.id, provider, params.user.id);

  let authorizationId = existingAuthorization?.id ?? null;

  if (authorizationId) {
    await db
      .update(providerAuthorizations)
      .set({
        providerUserName: normalizeProviderAuthorizationStorageText(params.user.displayName),
        accessToken: params.tokens.accessToken,
        refreshToken: params.tokens.refreshToken,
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
        providerUserName: normalizeProviderAuthorizationStorageText(params.user.displayName),
        accessToken: params.tokens.accessToken,
        refreshToken: params.tokens.refreshToken,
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

  const exactAccount = await findConnectedAccount(workspace.id, "tiktok", params.user.id);
  const accountLabel = buildDefaultTikTokAccountLabel(params.user);
  const metadata = params.user.avatarUrl ? { avatarUrl: params.user.avatarUrl } : {};

  if (exactAccount) {
    await db
      .update(connectedAccounts)
      .set({
        providerAuthorizationId: authorizationId,
        platform: "tiktok",
        accountType: "tiktok_creator",
        platformAccountId: buildConnectedAccountLabelCandidate(params.user.id),
        platformHandle: null,
        platformDisplayName: normalizeConnectedAccountStorageText(params.user.displayName),
        userLabel: exactAccount.userLabel,
        status: "active",
        lastValidatedAt: now,
        metadata,
        updatedAt: now,
      })
      .where(eq(connectedAccounts.id, exactAccount.id));

    return {
      connectedAccountId: exactAccount.id,
      accountLabel: exactAccount.userLabel,
      action: "refreshed",
    } as const;
  }

  const generatedUserLabel = await buildUniqueUserLabel(workspace.id, accountLabel);
  const insertedAccountRows = await db
    .insert(connectedAccounts)
    .values({
      workspaceId: workspace.id,
      providerAuthorizationId: authorizationId,
      platform: "tiktok",
      accountType: "tiktok_creator",
      platformAccountId: buildConnectedAccountLabelCandidate(params.user.id),
      platformHandle: null,
      platformDisplayName: normalizeConnectedAccountStorageText(params.user.displayName),
      userLabel: generatedUserLabel,
      status: "active",
      lastValidatedAt: now,
      metadata,
    })
    .returning({
      id: connectedAccounts.id,
    });

  return {
    connectedAccountId: insertedAccountRows[0].id,
    accountLabel: generatedUserLabel,
    action: "created",
  } as const;
}

export async function saveYouTubeConnectionForDefaultWorkspace(params: {
  channel: YouTubeAuthenticatedChannel;
  tokens: YouTubeOAuthTokens;
}) {
  const workspace = await requireWorkspaceOwner();
  const db = getDb();
  const now = new Date();
  const provider = "youtube" as const;
  const existingAuthorization = await findProviderAuthorization(workspace.id, provider, params.channel.id);

  let authorizationId = existingAuthorization?.id ?? null;

  if (authorizationId) {
    await db
      .update(providerAuthorizations)
      .set({
        providerUserName: normalizeProviderAuthorizationStorageText(params.channel.title),
        accessToken: params.tokens.accessToken,
        refreshToken: params.tokens.refreshToken,
        tokenExpiresAt: params.tokens.tokenExpiresAt,
        scopes: params.tokens.scope ? params.tokens.scope.split(" ").filter(Boolean) : [],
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
        providerUserId: normalizeProviderAuthorizationStorageId(params.channel.id),
        providerUserName: normalizeProviderAuthorizationStorageText(params.channel.title),
        accessToken: params.tokens.accessToken,
        refreshToken: params.tokens.refreshToken,
        tokenExpiresAt: params.tokens.tokenExpiresAt,
        scopes: params.tokens.scope ? params.tokens.scope.split(" ").filter(Boolean) : [],
        status: "active",
        lastValidatedAt: now,
      })
      .returning({
        id: providerAuthorizations.id,
      });

    authorizationId = insertedAuthorizationRows[0].id;
  }

  const exactAccount = await findConnectedAccount(workspace.id, "youtube", params.channel.id);
  const accountLabel = buildDefaultYouTubeAccountLabel(params.channel);
  const metadata = params.channel.thumbnailUrl ? { thumbnailUrl: params.channel.thumbnailUrl } : {};

  if (exactAccount) {
    await db
      .update(connectedAccounts)
      .set({
        providerAuthorizationId: authorizationId,
        platform: "youtube",
        accountType: "youtube_channel",
        platformAccountId: buildConnectedAccountLabelCandidate(params.channel.id),
        platformHandle: normalizeConnectedAccountStorageText(
          params.channel.customUrl ? `@${params.channel.customUrl}` : null,
        ),
        platformDisplayName: normalizeConnectedAccountStorageText(params.channel.title),
        userLabel: exactAccount.userLabel,
        status: "active",
        lastValidatedAt: now,
        metadata,
        updatedAt: now,
      })
      .where(eq(connectedAccounts.id, exactAccount.id));

    return {
      connectedAccountId: exactAccount.id,
      accountLabel: exactAccount.userLabel,
      action: "refreshed",
    } as const;
  }

  const generatedUserLabel = await buildUniqueUserLabel(workspace.id, accountLabel);
  const insertedAccountRows = await db
    .insert(connectedAccounts)
    .values({
      workspaceId: workspace.id,
      providerAuthorizationId: authorizationId,
      platform: "youtube",
      accountType: "youtube_channel",
      platformAccountId: buildConnectedAccountLabelCandidate(params.channel.id),
      platformHandle: normalizeConnectedAccountStorageText(
        params.channel.customUrl ? `@${params.channel.customUrl}` : null,
      ),
      platformDisplayName: normalizeConnectedAccountStorageText(params.channel.title),
      userLabel: generatedUserLabel,
      status: "active",
      lastValidatedAt: now,
      metadata,
    })
    .returning({
      id: connectedAccounts.id,
    });

  return {
    connectedAccountId: insertedAccountRows[0].id,
    accountLabel: generatedUserLabel,
    action: "created",
  } as const;
}
