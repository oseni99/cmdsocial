import { redirect } from "next/navigation";

import { DashboardView } from "./dashboard-view";
import { getCurrentSession } from "@/lib/auth/session";
import { getConnectionsWorkspaceState } from "@/lib/connections/service";
import { getContentWorkspaceState } from "@/lib/db/workspace";
import { getFirstRunChecklist, getFirstRunGuidance } from "@/lib/onboarding/first-run";
import { getQueueWorkspaceState } from "@/lib/publishing/queries";
import { getWorkspaceInvitationsState } from "@/lib/workspaces/invitations";

export const dynamic = "force-dynamic";

function getGreeting(date: Date) {
  const hour = date.getHours();

  if (hour < 12) {
    return "Good morning";
  }

  if (hour < 18) {
    return "Good afternoon";
  }

  return "Good evening";
}

function getPreferredFirstName(displayName: string | null, email: string) {
  if (displayName?.trim()) {
    const [firstName] = displayName.trim().split(/\s+/);
    return firstName || displayName.trim();
  }

  const local = email.split("@")[0] ?? "there";
  const [firstSegment] = local.split(/[._-]/).filter(Boolean);
  const fallback = firstSegment ?? local;

  return fallback.charAt(0).toUpperCase() + fallback.slice(1);
}

function isSameDay(left: Date, right: Date) {
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  );
}

function getRelativeTime(date: Date, now: Date) {
  const diffMs = now.getTime() - date.getTime();
  const diffMinutes = Math.max(0, Math.round(diffMs / 60000));

  if (diffMinutes < 60) {
    return `${diffMinutes || 1}m ago`;
  }

  const diffHours = Math.round(diffMinutes / 60);

  if (diffHours < 24) {
    return `${diffHours}h ago`;
  }

  const diffDays = Math.round(diffHours / 24);
  return `${diffDays}d ago`;
}

function getPublicationDisplayTitle(params: {
  variantTitle: string | null;
  contentItemTitle: string | null;
  variantBody: string;
}) {
  const fallbackTitle =
    params.variantTitle?.trim() ||
    params.contentItemTitle?.trim() ||
    params.variantBody.replace(/\s+/g, " ").trim().slice(0, 72);

  return fallbackTitle || "Untitled post";
}

export default async function DashboardPage() {
  const session = await getCurrentSession();

  if (!session) {
    redirect("/login?redirectTo=%2Fdashboard");
  }

  const contentState = await getContentWorkspaceState();
  const connectionsState = await getConnectionsWorkspaceState();
  const publishingState = await getQueueWorkspaceState();
  const invitations = await getWorkspaceInvitationsState();
  const now = new Date();

  const firstRunGuidance =
    contentState?.status === "ready" && connectionsState?.status === "ready"
      ? getFirstRunGuidance({
          contentCount: contentState.items.length,
          connectionCount: connectionsState.summary.totalConnections,
        })
      : null;

  const firstRunChecklist =
    contentState?.status === "ready" &&
    connectionsState?.status === "ready" &&
    publishingState?.status === "ready"
      ? getFirstRunChecklist({
          workspaceName: contentState.workspace.name,
          contentCount: contentState.items.length,
          connectionCount: connectionsState.summary.totalConnections,
          publicationCount: publishingState.items.length,
        })
      : null;

  const dashboardDate = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(now);

  const userName = getPreferredFirstName(session.displayName, session.email);

  const draftsWaiting =
    contentState.status === "ready"
      ? contentState.items.filter((item) => item.status === "draft").length
      : 0;

  const scheduledToday =
    publishingState.status === "ready"
      ? publishingState.items.filter(
          (publication) =>
            (publication.status === "scheduled" || publication.status === "publishing") &&
            isSameDay(publication.scheduledFor, now),
        ).length
      : 0;

  const chartDays = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(now);
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - (6 - index));

    const label = new Intl.DateTimeFormat("en-US", {
      weekday: "short",
    }).format(date);

    const fullLabel = new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      month: "short",
      day: "numeric",
    }).format(date);

    const scheduled =
      publishingState.status === "ready"
        ? publishingState.items.filter(
            (publication) =>
              (publication.status === "scheduled" || publication.status === "publishing") &&
              isSameDay(publication.scheduledFor, date),
          ).length
        : 0;

    const published =
      publishingState.status === "ready"
        ? publishingState.items.filter(
            (publication) =>
              publication.publishedAt && isSameDay(publication.publishedAt, date),
          ).length
        : 0;

    return {
      label,
      fullLabel,
      scheduled,
      published,
    };
  });

  const publishedThisWeek = chartDays.reduce((sum, day) => sum + day.published, 0);

  const completionPercent = firstRunChecklist
    ? Math.round(
        (firstRunChecklist.filter((item) => item.complete).length / firstRunChecklist.length) *
          100,
      )
    : 100;

  const queueItems =
    publishingState.status === "ready"
      ? Array.from(
          publishingState.items
            .filter((publication) =>
              ["scheduled", "publishing", "failed", "reconnect_needed"].includes(
                publication.status,
              ),
            )
            .reduce((groups, publication) => {
              const key = `${publication.contentItemId}-${publication.scheduledFor.toISOString()}`;
              const existing = groups.get(key);
              const title = getPublicationDisplayTitle({
                variantTitle: publication.variantTitle,
                contentItemTitle: publication.contentItemTitle,
                variantBody: publication.variantBody,
              });

              if (existing) {
                if (!existing.platforms.includes(publication.variantPlatform)) {
                  existing.platforms.push(publication.variantPlatform);
                }

                if (
                  publication.status === "failed" ||
                  publication.status === "reconnect_needed"
                ) {
                  existing.status = "needs_review";
                }

                return groups;
              }

              groups.set(key, {
                id: key,
                title,
                scheduledFor: publication.scheduledFor.toISOString(),
                timeLabel: new Intl.DateTimeFormat("en-US", {
                  month: "short",
                  day: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                }).format(publication.scheduledFor),
                status:
                  publication.status === "failed" ||
                  publication.status === "reconnect_needed"
                    ? ("needs_review" as const)
                    : ("ready" as const),
                platforms: [publication.variantPlatform],
              });

              return groups;
            }, new Map<string, {
              id: string;
              title: string;
              scheduledFor: string;
              timeLabel: string;
              status: "ready" | "needs_review";
              platforms: Array<
                "linkedin" | "x" | "instagram" | "facebook" | "threads" | "tiktok" | "youtube"
              >;
            }>())
            .values(),
        )
          .sort((left, right) => left.scheduledFor.localeCompare(right.scheduledFor))
          .slice(0, 5)
      : [];

  const platformHealth =
    connectionsState.status === "ready"
      ? connectionsState.platformCards.map((card) => ({
          platform: card.platform,
          label: card.label,
          subtitle: connectionsState.workspace.name,
          status:
            card.accounts.length === 0
              ? ("not_connected" as const)
              : card.status === "needs_attention"
                ? ("needs_attention" as const)
                : ("connected" as const),
        }))
      : [];

  const reconnectAccounts =
    connectionsState.status === "ready"
      ? connectionsState.items.filter(
          (account) =>
            account.status !== "active" || account.authorizationStatus !== "active",
        )
      : [];

  const failedPublications =
    publishingState.status === "ready"
      ? publishingState.items.filter((publication) => publication.status === "failed")
      : [];

  const reconnectBlockedPublications =
    publishingState.status === "ready"
      ? publishingState.items.filter(
          (publication) => publication.status === "reconnect_needed",
        )
      : [];

  const actionRequired = [
    ...(reconnectAccounts.length > 0
      ? [
          {
            id: "accounts-reconnect",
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
          },
        ]
      : []),
    ...(failedPublications.length > 0
      ? [
          {
            id: "publications-failed",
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
          },
        ]
      : []),
    ...(reconnectBlockedPublications.length > 0
      ? [
          {
            id: "publications-blocked",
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
          },
        ]
      : []),
    ...(connectionsState.status === "ready" && connectionsState.workspace.role === "owner"
      ? (() => {
          const expiringSoonInvitations = invitations.filter((invitation) => {
            if (invitation.status !== "pending") {
              return false;
            }

            const diffMs = invitation.expiresAt.getTime() - now.getTime();
            return diffMs > 0 && diffMs <= 1000 * 60 * 60 * 24 * 2;
          });
          const expiredInvitations = invitations.filter(
            (invitation) => invitation.status === "expired",
          );

          return [
            ...(expiredInvitations.length > 0
              ? [
                  {
                    id: "invites-expired",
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
                  },
                ]
              : []),
            ...(expiringSoonInvitations.length > 0
              ? [
                  {
                    id: "invites-expiring",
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
                  },
                ]
              : []),
          ];
        })()
      : []),
  ];

  const recentActivity =
    [
      ...(publishingState.status === "ready"
        ? publishingState.items
            .filter((publication) => publication.publishedAt)
            .map((publication) => ({
              id: `published-${publication.id}`,
              kind: "published" as const,
              title: "Post published",
              subtext: `${getPublicationDisplayTitle({
                variantTitle: publication.variantTitle,
                contentItemTitle: publication.contentItemTitle,
                variantBody: publication.variantBody,
              })} on ${publication.variantPlatform}`,
              timestamp: publication.publishedAt!.toISOString(),
              relative: getRelativeTime(publication.publishedAt!, now),
            }))
        : []),
      ...(contentState.status === "ready"
        ? contentState.items
            .filter((item) => item.status === "ready")
            .map((item) => ({
              id: `ready-${item.id}`,
              kind: "ready" as const,
              title: "Draft marked ready",
              subtext: getPublicationDisplayTitle({
                variantTitle: item.title,
                contentItemTitle: item.title,
                variantBody: item.body,
              }),
              timestamp: item.updatedAt.toISOString(),
              relative: getRelativeTime(item.updatedAt, now),
            }))
        : []),
      ...(connectionsState.status === "ready"
        ? connectionsState.items.map((account) => ({
            id: `connection-${account.id}`,
            kind:
              account.status === "active" && account.authorizationStatus === "active"
                ? ("connected" as const)
                : ("attention" as const),
            title:
              account.status === "active" && account.authorizationStatus === "active"
                ? "Account connected"
                : "Account needs attention",
            subtext:
              account.status === "active" && account.authorizationStatus === "active"
                ? `${account.accountLabel} is ready in ${connectionsState.workspace.name}`
                : `${account.accountLabel} needs a reconnect before it can publish again`,
            timestamp: account.updatedAt.toISOString(),
            relative: getRelativeTime(account.updatedAt, now),
          }))
        : []),
    ]
      .sort((left, right) => right.timestamp.localeCompare(left.timestamp))
      .slice(0, 6);

  return (
    <DashboardView
      actionRequired={actionRequired}
      currentDate={dashboardDate}
      firstRunGuidance={firstRunGuidance}
      greeting={getGreeting(now)}
      metricCards={[
        {
          label: "Scheduled",
          value: publishingState.status === "ready" ? publishingState.summary.scheduled : 0,
          indicator: "green",
          subtext: `${scheduledToday} due today`,
        },
        {
          label: "Drafts",
          value: draftsWaiting,
          indicator: draftsWaiting > 0 ? "orange" : "green",
          subtext: `${contentState.status === "ready" ? contentState.items.length : 0} total posts`,
        },
        {
          label: "Published this week",
          value: publishedThisWeek,
          indicator: publishedThisWeek > 0 ? "green" : "orange",
          subtext: "Last 7 days",
        },
        {
          label: "Connected accounts",
          value:
            connectionsState.status === "ready" ? connectionsState.summary.totalConnections : 0,
          indicator:
            connectionsState.status === "ready" &&
            connectionsState.summary.needsAttention > 0
              ? "red"
              : "green",
          subtext:
            connectionsState.status === "ready"
              ? `${connectionsState.summary.needsAttention} need attention`
              : "No workspace data",
        },
      ]}
      onboarding={{
        canDismiss: true,
        completionPercent,
        subtitle:
          firstRunGuidance?.copy ??
          "Finish the setup steps once so your team can move from drafting to real publishing.",
        title:
          completionPercent < 100
            ? "One step left before your first real publish"
            : "Your workspace is ready to keep publishing",
        primaryAction: {
          href: firstRunGuidance?.primaryAction.href ?? "/publishing",
          label:
            completionPercent < 100
              ? "Send first publish"
              : firstRunGuidance?.primaryAction.label ?? "Open publishing",
        },
        items:
          firstRunChecklist?.map((item) => ({
            id: item.id,
            label: item.label,
            complete: item.complete,
            href: item.href,
          })) ?? [],
      }}
      queueSummary={{
        draftsWaiting,
        scheduledToday,
        userName,
      }}
      chartDays={chartDays}
      platformHealth={platformHealth}
      queueItems={queueItems}
      recentActivity={recentActivity}
    />
  );
}
