import { createHash } from "node:crypto";

import { and, eq, inArray } from "drizzle-orm";

import { getConnectionsWorkspaceState } from "@/lib/connections/service";
import { getDb } from "@/lib/db/client";
import {
  getContentWorkspaceState,
  requireCurrentUserWorkspaceAccess,
} from "@/lib/db/workspace";
import { workspaceNotificationStates } from "@/lib/db/schema";
import { getQueueWorkspaceState } from "@/lib/publishing/queries";
import {
  getWorkspaceActivityEvents,
  type WorkspaceActivityEventRecord,
} from "@/lib/workspaces/activity-events";
import { getWorkspaceInvitationsState } from "@/lib/workspaces/invitations";
import type { WorkspaceRole } from "@/lib/workspaces/settings";

export type NotificationCategory = "accounts" | "publishing" | "invites" | "team" | "review";

export type NotificationFilter = "all" | NotificationCategory;

export type WorkspaceNotificationPersistenceState = {
  notificationKey: string;
  notificationKind: string;
  readAt: Date | null;
  resolvedAt: Date | null;
};

export type WorkspaceNotificationItem = {
  id: string;
  notificationKey: string;
  notificationKind: string;
  category: NotificationCategory;
  href: string;
  title: string;
  copy: string;
  ctaLabel: string;
  count: number;
  tone: "critical" | "warning";
  isRead: boolean;
  isResolved: boolean;
  readAt: Date | null;
  resolvedAt: Date | null;
  activityAt: Date | null;
  activityLabel: string | null;
};

export type WorkspaceNotificationGroup = {
  id: NotificationCategory;
  title: string;
  description: string;
  items: WorkspaceNotificationItem[];
  totalCount: number;
};

export type WorkspaceNotificationsState = {
  items: WorkspaceNotificationItem[];
  groups: WorkspaceNotificationGroup[];
  resolvedItems: WorkspaceNotificationItem[];
  resolvedGroups: WorkspaceNotificationGroup[];
  totalCount: number;
  unreadCount: number;
  resolvedCount: number;
};

const INVITATION_EXPIRING_SOON_WINDOW_MS = 1000 * 60 * 60 * 24 * 2;
const NOTIFICATION_CATEGORY_ORDER: Record<NotificationCategory, number> = {
  publishing: 0,
  accounts: 1,
  invites: 2,
  team: 3,
  review: 4,
};

export function getNotificationFilter(rawValue: string | undefined): NotificationFilter {
  if (
    rawValue === "accounts"
    || rawValue === "publishing"
    || rawValue === "invites"
    || rawValue === "review"
  ) {
    return rawValue;
  }

  if (rawValue === "team") {
    return rawValue;
  }

  return "all";
}

export function getNotificationCategoryLabel(category: NotificationCategory) {
  switch (category) {
    case "accounts":
      return "Accounts";
    case "publishing":
      return "Publishing";
    case "invites":
      return "Invites";
    case "team":
      return "Team";
    case "review":
      return "Review";
  }
}

export function formatNotificationRelativeTime(now: Date, date: Date) {
  const diffMs = date.getTime() - now.getTime();
  const absMinutes = Math.max(1, Math.round(Math.abs(diffMs) / 60000));

  if (Math.abs(diffMs) < 60 * 60 * 1000) {
    return diffMs >= 0 ? `in ${absMinutes}m` : `${absMinutes}m ago`;
  }

  const absHours = Math.round(absMinutes / 60);

  if (Math.abs(diffMs) < 24 * 60 * 60 * 1000) {
    return diffMs >= 0 ? `in ${absHours}h` : `${absHours}h ago`;
  }

  const absDays = Math.round(absHours / 24);
  return diffMs >= 0 ? `in ${absDays}d` : `${absDays}d ago`;
}

function getNotificationActivityLabel(params: {
  kind: string;
  now: Date;
  activityAt: Date | null;
}) {
  if (!params.activityAt) {
    return null;
  }

  const relative = formatNotificationRelativeTime(params.now, params.activityAt);

  switch (params.kind) {
    case "invites-expiring":
      return `Expires ${relative}`;
    case "invites-expired":
      return `Expired ${relative}`;
    case "publications-failed":
      return `Last failed ${relative}`;
    case "publications-blocked":
      return `Blocked ${relative}`;
    case "accounts-reconnect":
      return `Updated ${relative}`;
    case "invites-accepted":
      return `Accepted ${relative}`;
    case "invites-revoked":
      return `Revoked ${relative}`;
    case "team-changes":
      return `Updated ${relative}`;
    case "review-requests":
      return `Updated ${relative}`;
    default:
      return relative;
  }
}

function getReviewPlatformLabel(platform: string) {
  switch (platform) {
    case "x":
      return "X";
    case "linkedin":
      return "LinkedIn";
    case "instagram":
      return "Instagram";
    case "facebook":
      return "Facebook";
    case "threads":
      return "Threads";
    case "tiktok":
      return "TikTok";
    case "youtube":
      return "YouTube";
    default:
      return platform;
  }
}

function getWorkspaceActivityMetadataValue(
  metadata: Record<string, unknown>,
  key: string,
) {
  const value = metadata[key];
  return typeof value === "string" && value.length > 0 ? value : null;
}

function describeTeamActivityEvent(event: WorkspaceActivityEventRecord) {
  switch (event.eventType) {
    case "member_role_changed": {
      const memberEmail =
        getWorkspaceActivityMetadataValue(event.metadata, "memberEmail") ??
        event.subjectEmail ??
        "A teammate";
      const toRole = getWorkspaceActivityMetadataValue(event.metadata, "toRole") ?? "updated";
      return `${memberEmail} now has ${toRole} access.`;
    }
    case "member_added": {
      const memberEmail =
        getWorkspaceActivityMetadataValue(event.metadata, "memberEmail") ??
        event.subjectEmail ??
        "A teammate";
      const role = getWorkspaceActivityMetadataValue(event.metadata, "role") ?? "member";
      return `${memberEmail} joined with ${role} access.`;
    }
    case "member_removed": {
      const memberEmail =
        getWorkspaceActivityMetadataValue(event.metadata, "memberEmail") ??
        event.subjectEmail ??
        "A teammate";
      return `${memberEmail} no longer has workspace access.`;
    }
    case "member_deactivated": {
      const memberEmail = event.subjectEmail ?? "A teammate";
      return `${memberEmail}'s account was deactivated.`;
    }
    case "workspace_left": {
      const memberEmail =
        getWorkspaceActivityMetadataValue(event.metadata, "memberEmail") ??
        event.subjectEmail ??
        "A teammate";
      return `${memberEmail} left the workspace.`;
    }
    case "ownership_transferred": {
      const nextOwnerEmail =
        getWorkspaceActivityMetadataValue(event.metadata, "nextOwnerEmail") ??
        event.subjectEmail ??
        "a new owner";
      return `Workspace ownership moved to ${nextOwnerEmail}.`;
    }
    default:
      return "Team access changed in this workspace.";
  }
}

function buildNotificationKey(kind: string, scopeTokens: string[]) {
  const digest = createHash("sha256")
    .update(scopeTokens.sort().join("|"))
    .digest("hex")
    .slice(0, 24);

  return `${kind}:${digest}`;
}

function createNotificationItem(params: {
  kind: string;
  category: NotificationCategory;
  href: string;
  title: string;
  copy: string;
  ctaLabel: string;
  count: number;
  tone: "critical" | "warning";
  scopeTokens: string[];
  now: Date;
  activityAt: Date | null;
}) {
  const notificationKey = buildNotificationKey(params.kind, params.scopeTokens);

  return {
    id: notificationKey,
    notificationKey,
    notificationKind: params.kind,
    category: params.category,
    href: params.href,
    title: params.title,
    copy: params.copy,
    ctaLabel: params.ctaLabel,
    count: params.count,
    tone: params.tone,
    isRead: false,
    isResolved: false,
    readAt: null,
    resolvedAt: null,
    activityAt: params.activityAt,
    activityLabel: getNotificationActivityLabel({
      kind: params.kind,
      now: params.now,
      activityAt: params.activityAt,
    }),
  } satisfies WorkspaceNotificationItem;
}

function compareNotificationItems(
  left: WorkspaceNotificationItem,
  right: WorkspaceNotificationItem,
) {
  const leftTonePriority = left.tone === "critical" ? 0 : 1;
  const rightTonePriority = right.tone === "critical" ? 0 : 1;

  if (leftTonePriority !== rightTonePriority) {
    return leftTonePriority - rightTonePriority;
  }

  const leftReadPriority = left.isRead ? 1 : 0;
  const rightReadPriority = right.isRead ? 1 : 0;

  if (leftReadPriority !== rightReadPriority) {
    return leftReadPriority - rightReadPriority;
  }

  const leftActivityAt = left.activityAt?.getTime() ?? 0;
  const rightActivityAt = right.activityAt?.getTime() ?? 0;

  if (leftActivityAt !== rightActivityAt) {
    return rightActivityAt - leftActivityAt;
  }

  if (left.count !== right.count) {
    return right.count - left.count;
  }

  return left.title.localeCompare(right.title);
}

function getNotificationGroups(items: WorkspaceNotificationItem[]): WorkspaceNotificationGroup[] {
  const grouped = new Map<NotificationCategory, WorkspaceNotificationItem[]>();

  for (const item of items) {
    const existing = grouped.get(item.category) ?? [];
    existing.push(item);
    grouped.set(item.category, existing);
  }

  return ([
    {
      id: "publishing",
      title: "Publishing follow-up",
      description: "Clear failed or blocked posts so delivery can continue.",
    },
    {
      id: "accounts",
      title: "Account health",
      description: "Reconnect accounts that are no longer ready to publish.",
    },
    {
      id: "invites",
      title: "Team invites",
      description: "Keep teammate access moving before invites expire or go stale.",
    },
    {
      id: "team",
      title: "Team access changes",
      description: "Stay current on accepted invites and workspace role changes.",
    },
    {
      id: "review",
      title: "Approval queue",
      description: "Review and approve channel versions before they are scheduled.",
    },
  ] as const)
    .map((group) => {
      const groupItems = grouped.get(group.id) ?? [];

      return {
        ...group,
        items: [...groupItems].sort(compareNotificationItems),
        totalCount: groupItems.reduce((sum, item) => sum + item.count, 0),
      };
    })
    .filter((group) => group.items.length > 0);
}

function applyNotificationStates(params: {
  items: WorkspaceNotificationItem[];
  notificationStates: WorkspaceNotificationPersistenceState[];
}) {
  const statesByKey = new Map(
    params.notificationStates.map((state) => [state.notificationKey, state] as const),
  );

  return params.items.map((item) => {
    const state = statesByKey.get(item.notificationKey);

    if (!state) {
      return item;
    }

    return {
      ...item,
      isRead: Boolean(state.readAt),
      isResolved: Boolean(state.resolvedAt),
      readAt: state.readAt,
      resolvedAt: state.resolvedAt,
    } satisfies WorkspaceNotificationItem;
  });
}

export function buildWorkspaceNotifications(params: {
  connectionsState: Awaited<ReturnType<typeof getConnectionsWorkspaceState>>;
  publishingState: Awaited<ReturnType<typeof getQueueWorkspaceState>>;
  invitations: Awaited<ReturnType<typeof getWorkspaceInvitationsState>>;
  activityEvents?: WorkspaceActivityEventRecord[];
  reviewItems?: Array<{
    id: number;
    updatedAt: Date;
    reviewSummary: {
      readyForReviewCount: number;
      waitingOnPlatforms: string[];
    };
  }>;
  now: Date;
  workspaceRole: WorkspaceRole | null;
  notificationStates?: WorkspaceNotificationPersistenceState[];
}): WorkspaceNotificationsState {
  const reconnectAccounts =
    params.connectionsState.status === "ready"
      ? params.connectionsState.items.filter(
          (account) =>
            account.status !== "active" || account.authorizationStatus !== "active",
        )
      : [];

  const failedPublications =
    params.publishingState.status === "ready"
      ? params.publishingState.items.filter((publication) => publication.status === "failed")
      : [];

  const reconnectBlockedPublications =
    params.publishingState.status === "ready"
      ? params.publishingState.items.filter(
          (publication) => publication.status === "reconnect_needed",
        )
      : [];

  const expiringSoonInvitations =
    params.workspaceRole === "owner"
      ? params.invitations.filter((invitation) => {
          if (invitation.status !== "pending") {
            return false;
          }

          const diffMs = invitation.expiresAt.getTime() - params.now.getTime();
          return diffMs > 0 && diffMs <= INVITATION_EXPIRING_SOON_WINDOW_MS;
        })
      : [];

  const expiredInvitations =
    params.workspaceRole === "owner"
      ? params.invitations.filter((invitation) => invitation.status === "expired")
      : [];

  const ownerActivityEvents =
    params.workspaceRole === "owner" ? params.activityEvents ?? [] : [];

  const acceptedInvitationEvents = ownerActivityEvents.filter(
    (event) => event.eventType === "invitation_accepted",
  );

  const revokedInvitationEvents = ownerActivityEvents.filter(
    (event) => event.eventType === "invitation_revoked",
  );

  const teamAccessEvents = ownerActivityEvents.filter((event) =>
    event.eventType === "member_added" ||
    event.eventType === "member_role_changed" ||
    event.eventType === "member_removed" ||
    event.eventType === "member_deactivated" ||
    event.eventType === "workspace_left" ||
    event.eventType === "ownership_transferred",
  );
  const reviewItems =
    params.workspaceRole === "owner" ? params.reviewItems ?? [] : [];

  const items = applyNotificationStates({
    items: [
      ...(failedPublications.length > 0
        ? [
            createNotificationItem({
              kind: "publications-failed",
              category: "publishing",
              href: "/publishing?status=failed",
              title:
                failedPublications.length === 1
                  ? "1 post failed to publish"
                  : `${failedPublications.length} posts failed to publish`,
              copy:
                failedPublications.length === 1
                  ? "Review the failure and retry or edit the post if it still matters."
                  : "Review these failures and retry or fix the posts that still matter.",
              ctaLabel: "Review failed posts",
              count: failedPublications.length,
              tone: "critical",
              now: params.now,
              activityAt:
                failedPublications[0]?.recentEvents[0]?.createdAt ??
                failedPublications[0]?.latestAttempt?.finishedAt ??
                failedPublications[0]?.lastAttemptedAt ??
                failedPublications[0]?.scheduledFor ??
                null,
              scopeTokens: failedPublications.map(
                (publication) =>
                  `${publication.id}:${publication.attemptCount}:${publication.lastErrorCode ?? "none"}`,
              ),
            }),
          ]
        : []),
      ...(reconnectBlockedPublications.length > 0
        ? [
            createNotificationItem({
              kind: "publications-blocked",
              category: "publishing",
              href: "/publishing?status=reconnect_needed",
              title:
                reconnectBlockedPublications.length === 1
                  ? "1 post is blocked by a reconnect issue"
                  : `${reconnectBlockedPublications.length} posts are blocked by reconnect issues`,
              copy:
                reconnectBlockedPublications.length === 1
                  ? "Reconnect the linked account so this post can continue."
                  : "Reconnect the affected accounts so these queued posts can move again.",
              ctaLabel: "Open blocked posts",
              count: reconnectBlockedPublications.length,
              tone: "warning",
              now: params.now,
              activityAt:
                reconnectBlockedPublications[0]?.recentEvents[0]?.createdAt ??
                reconnectBlockedPublications[0]?.latestAttempt?.finishedAt ??
                reconnectBlockedPublications[0]?.lastAttemptedAt ??
                reconnectBlockedPublications[0]?.scheduledFor ??
                null,
              scopeTokens: reconnectBlockedPublications.map(
                (publication) => `${publication.id}:${publication.connectedAccountId}`,
              ),
            }),
          ]
        : []),
      ...(reconnectAccounts.length > 0
        ? [
            createNotificationItem({
              kind: "accounts-reconnect",
              category: "accounts",
              href:
                reconnectAccounts.length === 1
                  ? `/connections?focusAccountId=${reconnectAccounts[0]!.id}`
                  : "/connections",
              title:
                reconnectAccounts.length === 1
                  ? `${reconnectAccounts[0]!.accountLabel} needs reconnecting`
                  : `${reconnectAccounts.length} accounts need reconnecting`,
              copy:
                reconnectAccounts.length === 1
                  ? "Reconnect this account before it can publish again."
                  : "Refresh these account logins so publishing can continue safely.",
              ctaLabel: "Open connections",
              count: reconnectAccounts.length,
              tone: "warning",
              now: params.now,
              activityAt: reconnectAccounts[0]?.updatedAt ?? null,
              scopeTokens: reconnectAccounts.map(
                (account) =>
                  `${account.id}:${account.status}:${account.authorizationStatus}:${account.updatedAt.toISOString()}`,
              ),
            }),
          ]
        : []),
      ...(expiredInvitations.length > 0
        ? [
            createNotificationItem({
              kind: "invites-expired",
              category: "invites",
              href: "/settings",
              title:
                expiredInvitations.length === 1
                  ? "1 invite expired"
                  : `${expiredInvitations.length} invites expired`,
              copy:
                expiredInvitations.length === 1
                  ? "Recreate the invite if this teammate still needs access."
                  : "Review and recreate the invites that still matter for your team.",
              ctaLabel: "Open settings",
              count: expiredInvitations.length,
              tone: "warning",
              now: params.now,
              activityAt: expiredInvitations[0]?.expiresAt ?? null,
              scopeTokens: expiredInvitations.map(
                (invitation) => `${invitation.id}:${invitation.status}:${invitation.expiresAt.toISOString()}`,
              ),
            }),
          ]
        : []),
      ...(expiringSoonInvitations.length > 0
        ? [
            createNotificationItem({
              kind: "invites-expiring",
              category: "invites",
              href: "/settings",
              title:
                expiringSoonInvitations.length === 1
                  ? "1 invite expires soon"
                  : `${expiringSoonInvitations.length} invites expire soon`,
              copy:
                expiringSoonInvitations.length === 1
                  ? "Follow up before this invitation expires."
                  : "Follow up with these teammates before their invitations expire.",
              ctaLabel: "Review invites",
              count: expiringSoonInvitations.length,
              tone: "warning",
              now: params.now,
              activityAt: expiringSoonInvitations[0]?.expiresAt ?? null,
              scopeTokens: expiringSoonInvitations.map(
                (invitation) => `${invitation.id}:${invitation.status}:${invitation.expiresAt.toISOString()}`,
              ),
            }),
          ]
        : []),
      ...(acceptedInvitationEvents.length > 0
        ? [
            createNotificationItem({
              kind: "invites-accepted",
              category: "invites",
              href: "/settings",
              title:
                acceptedInvitationEvents.length === 1
                  ? "1 invite was accepted"
                  : `${acceptedInvitationEvents.length} invites were accepted`,
              copy:
                acceptedInvitationEvents.length === 1
                  ? "A teammate joined the workspace. Review current access if needed."
                  : "New teammates joined the workspace. Review current access if needed.",
              ctaLabel: "Open settings",
              count: acceptedInvitationEvents.length,
              tone: "warning",
              now: params.now,
              activityAt: acceptedInvitationEvents[0]?.createdAt ?? null,
              scopeTokens: acceptedInvitationEvents.map(
                (event) => `${event.id}:${event.eventType}:${event.createdAt.toISOString()}`,
              ),
            }),
          ]
        : []),
      ...(revokedInvitationEvents.length > 0
        ? [
            createNotificationItem({
              kind: "invites-revoked",
              category: "invites",
              href: "/settings",
              title:
                revokedInvitationEvents.length === 1
                  ? "1 invite was revoked"
                  : `${revokedInvitationEvents.length} invites were revoked`,
              copy:
                revokedInvitationEvents.length === 1
                  ? "A pending invite was revoked. Confirm the teammate still has the right path into the workspace."
                  : "Pending invites were revoked. Confirm the right teammates still have a path into the workspace.",
              ctaLabel: "Review invites",
              count: revokedInvitationEvents.length,
              tone: "warning",
              now: params.now,
              activityAt: revokedInvitationEvents[0]?.createdAt ?? null,
              scopeTokens: revokedInvitationEvents.map(
                (event) => `${event.id}:${event.eventType}:${event.createdAt.toISOString()}`,
              ),
            }),
          ]
        : []),
      ...(teamAccessEvents.length > 0
        ? [
            createNotificationItem({
              kind: "team-changes",
              category: "team",
              href: "/settings",
              title:
                teamAccessEvents.length === 1
                  ? "1 team access change"
                  : `${teamAccessEvents.length} team access changes`,
              copy:
                teamAccessEvents.length === 1
                  ? describeTeamActivityEvent(teamAccessEvents[0]!)
                  : "Review these recent access updates to confirm each teammate still has the right level of control.",
              ctaLabel: "Review team",
              count: teamAccessEvents.length,
              tone: "warning",
              now: params.now,
              activityAt: teamAccessEvents[0]?.createdAt ?? null,
              scopeTokens: teamAccessEvents.map(
                (event) => `${event.id}:${event.eventType}:${event.createdAt.toISOString()}`,
              ),
            }),
          ]
        : []),
      ...(reviewItems.length > 0
        ? [
            createNotificationItem({
              kind: "review-requests",
              category: "review",
              href: "/content?status=review",
              title:
                reviewItems.length === 1
                  ? "1 post needs approval"
                  : `${reviewItems.length} posts need approval`,
              copy:
                reviewItems.length === 1
                  ? reviewItems[0]!.reviewSummary.waitingOnPlatforms.length > 0
                    ? `Waiting on ${reviewItems[0]!.reviewSummary.waitingOnPlatforms
                        .map(getReviewPlatformLabel)
                        .join(", ")} before this post can be scheduled.`
                    : "A post is waiting on approval before it can be scheduled."
                  : "Open the review queue to approve the channel versions that are blocking scheduling.",
              ctaLabel: "Open review queue",
              count: reviewItems.length,
              tone: "warning",
              now: params.now,
              activityAt: reviewItems[0]?.updatedAt ?? null,
              scopeTokens: reviewItems.map(
                (item) =>
                  `${item.id}:${item.updatedAt.toISOString()}:${item.reviewSummary.waitingOnPlatforms.join(",")}`,
              ),
            }),
          ]
        : []),
    ],
    notificationStates: params.notificationStates ?? [],
  });

  const activeItems = items.filter((item) => !item.isResolved);
  const resolvedItems = items.filter((item) => item.isResolved);
  const sortedActiveItems = [...activeItems].sort((left, right) => {
    const categoryOrderDiff =
      NOTIFICATION_CATEGORY_ORDER[left.category] - NOTIFICATION_CATEGORY_ORDER[right.category];

    if (categoryOrderDiff !== 0) {
      return categoryOrderDiff;
    }

    return compareNotificationItems(left, right);
  });
  const sortedResolvedItems = [...resolvedItems].sort((left, right) => {
    const categoryOrderDiff =
      NOTIFICATION_CATEGORY_ORDER[left.category] - NOTIFICATION_CATEGORY_ORDER[right.category];

    if (categoryOrderDiff !== 0) {
      return categoryOrderDiff;
    }

    const leftResolvedAt = left.resolvedAt?.getTime() ?? 0;
    const rightResolvedAt = right.resolvedAt?.getTime() ?? 0;

    if (leftResolvedAt !== rightResolvedAt) {
      return rightResolvedAt - leftResolvedAt;
    }

    return compareNotificationItems(left, right);
  });

  return {
    items: sortedActiveItems,
    groups: getNotificationGroups(sortedActiveItems),
    resolvedItems: sortedResolvedItems,
    resolvedGroups: getNotificationGroups(sortedResolvedItems),
    totalCount: sortedActiveItems.reduce((sum, item) => sum + item.count, 0),
    unreadCount: sortedActiveItems.filter((item) => !item.isRead).length,
    resolvedCount: sortedResolvedItems.length,
  };
}

async function getWorkspaceNotificationStateMap(params: {
  workspaceId: number;
  notificationKeys: string[];
}) {
  if (params.notificationKeys.length === 0) {
    return [] satisfies WorkspaceNotificationPersistenceState[];
  }

  const db = getDb();
  const rows = await db
    .select({
      notificationKey: workspaceNotificationStates.notificationKey,
      notificationKind: workspaceNotificationStates.notificationKind,
      readAt: workspaceNotificationStates.readAt,
      resolvedAt: workspaceNotificationStates.resolvedAt,
    })
    .from(workspaceNotificationStates)
    .where(
      and(
        eq(workspaceNotificationStates.workspaceId, params.workspaceId),
        inArray(workspaceNotificationStates.notificationKey, params.notificationKeys),
      ),
    );

  return rows satisfies WorkspaceNotificationPersistenceState[];
}

export async function getWorkspaceNotificationsState() {
  const workspace = await requireCurrentUserWorkspaceAccess();
  const [connectionsState, publishingState, invitations, activityEvents, reviewState] = await Promise.all([
    getConnectionsWorkspaceState(),
    getQueueWorkspaceState(),
    getWorkspaceInvitationsState(),
    workspace.role === "owner"
      ? getWorkspaceActivityEvents({
          workspaceId: workspace.id,
          eventTypes: [
            "invitation_accepted",
            "invitation_revoked",
            "member_added",
            "member_role_changed",
            "member_removed",
            "member_deactivated",
            "workspace_left",
            "ownership_transferred",
          ],
          limit: 50,
        })
      : Promise.resolve([]),
    workspace.role === "owner"
      ? getContentWorkspaceState({ status: "review" })
      : Promise.resolve({ status: "empty", message: "No review work" } as const),
  ]);

  const baseState = buildWorkspaceNotifications({
    connectionsState,
    publishingState,
    invitations,
    activityEvents,
    reviewItems: reviewState.status === "ready" ? reviewState.items : [],
    now: new Date(),
    workspaceRole: workspace.role,
    notificationStates: [],
  });

  const notificationStates = await getWorkspaceNotificationStateMap({
    workspaceId: workspace.id,
    notificationKeys: [
      ...baseState.items.map((item) => item.notificationKey),
      ...baseState.resolvedItems.map((item) => item.notificationKey),
    ],
  });

  return buildWorkspaceNotifications({
    connectionsState,
    publishingState,
    invitations,
    activityEvents,
    reviewItems: reviewState.status === "ready" ? reviewState.items : [],
    now: new Date(),
    workspaceRole: workspace.role,
    notificationStates,
  });
}
