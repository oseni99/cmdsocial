import { redirect } from "next/navigation";

import { DashboardView } from "./dashboard-view";
import { getCurrentSession } from "@/lib/auth/session";
import { getConnectionsWorkspaceState } from "@/lib/connections/service";
import {
  getContentWorkspaceState,
  requireCurrentUserWorkspaceAccess,
} from "@/lib/db/workspace";
import { getWorkspaceNotificationsState } from "@/lib/notifications";
import { getFirstRunChecklist, getFirstRunGuidance } from "@/lib/onboarding/first-run";
import { getQueueWorkspaceState } from "@/lib/publishing/queries";
import {
  canManageWorkspaceConnections,
  canWriteWorkspace,
  getWorkspaceAccentTheme,
  getWorkspaceInitials,
  type WorkspaceAccentToken,
  type WorkspaceRole,
} from "@/lib/workspaces/settings";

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

function getDashboardHeroCopy(params: {
  draftsWaiting: number;
  role: WorkspaceRole;
  scheduledToday: number;
}) {
  if (params.role === "viewer") {
    return "You can review today's schedule, recent activity, and anything the team needs to follow up on.";
  }

  return `You have ${params.scheduledToday} posts scheduled today and ${params.draftsWaiting} drafts waiting for review.`;
}

export default async function DashboardPage() {
  const session = await getCurrentSession();

  if (!session) {
    redirect("/login?redirectTo=%2Fdashboard");
  }

  const workspaceAccess = await requireCurrentUserWorkspaceAccess();
  const contentState = await getContentWorkspaceState();
  const connectionsState = await getConnectionsWorkspaceState();
  const publishingState = await getQueueWorkspaceState();
  const notificationsState = await getWorkspaceNotificationsState();
  const now = new Date();
  const canWrite = canWriteWorkspace(workspaceAccess.role);
  const canManageConnections = canManageWorkspaceConnections(workspaceAccess.role);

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

  const actionRequired = notificationsState.items;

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
      .slice(0, 10);

  const roleAwareOnboardingItems =
    workspaceAccess.role === "owner"
      ? firstRunChecklist ?? []
      : workspaceAccess.role === "member"
        ? (firstRunChecklist?.filter(
            (item) => item.id === "create_content" || item.id === "publish_post",
          ) ?? [])
        : [];

  const completionPercent =
    roleAwareOnboardingItems.length > 0
      ? Math.round(
          (roleAwareOnboardingItems.filter((item) => item.complete).length /
            roleAwareOnboardingItems.length) *
            100,
        )
      : 100;

  const onboardingTitle =
    workspaceAccess.role === "owner"
      ? completionPercent < 100
        ? "One step left before your first real publish"
        : "Your workspace is ready to keep publishing"
      : workspaceAccess.role === "member"
        ? completionPercent < 100
          ? "Keep content moving while admins finish setup"
          : "Your part of the workspace setup is complete"
        : "Review workspace activity";

  const onboardingSubtitle =
    workspaceAccess.role === "owner"
      ? firstRunGuidance?.copy ??
        "Finish the setup steps once so your team can move from drafting to real publishing."
      : workspaceAccess.role === "member"
        ? roleAwareOnboardingItems.some((item) => item.id === "create_content" && !item.complete)
          ? "Admins handle workspace naming and account connections. You can unblock the team by creating the first post now."
          : "Admins handle workspace naming and account connections. You can keep delivery moving by reviewing content and publishing work."
        : "You can monitor what changed, review what is queued next, and flag anything that needs an admin or member to act.";

  const onboardingPrimaryAction =
    workspaceAccess.role === "owner"
      ? {
          href: firstRunGuidance?.primaryAction.href ?? "/publishing",
          label:
            completionPercent < 100
              ? "Send first publish"
              : firstRunGuidance?.primaryAction.label ?? "Open publishing",
        }
      : workspaceAccess.role === "member"
        ? roleAwareOnboardingItems.some(
            (item) => item.id === "create_content" && !item.complete,
          )
          ? {
              href: "/content",
              label: "Create first post",
            }
          : {
              href: "/publishing",
              label: "Open publishing",
            }
        : {
            href: "/notifications",
            label: "Open notifications",
          };

  const workspaceIdentity = {
    name: workspaceAccess.name,
    accentToken: workspaceAccess.accentToken,
    logoMediaAssetId: workspaceAccess.logoMediaAssetId,
    initials: getWorkspaceInitials(workspaceAccess.name),
    accentTheme: getWorkspaceAccentTheme(workspaceAccess.accentToken),
  };

  return (
    <DashboardView
      actionRequired={actionRequired}
      currentDate={dashboardDate}
      firstRunGuidance={firstRunGuidance}
      greeting={getGreeting(now)}
      workspaceIdentity={workspaceIdentity}
      hero={{
        primaryAction: canWrite
          ? {
              href: "/content",
              label: "Create a post",
            }
          : {
              href: "/notifications",
              label: "Review open issues",
            },
        secondaryAction: canWrite
          ? {
              href: "/publishing",
              label: "View publishing queue",
            }
          : {
              href: "/publishing",
              label: "Review publishing queue",
            },
        subtitle: getDashboardHeroCopy({
          draftsWaiting,
          role: workspaceAccess.role,
          scheduledToday,
        }),
      }}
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
        canDismiss: workspaceAccess.role !== "viewer",
        completionPercent,
        subtitle: onboardingSubtitle,
        title: onboardingTitle,
        primaryAction: onboardingPrimaryAction,
        items: roleAwareOnboardingItems.map((item) => ({
          id: item.id,
          label: item.label,
          complete: item.complete,
          href:
            !canManageConnections && item.id === "connect_account"
              ? "/connections"
              : item.href,
        })),
      }}
      queueSummary={{
        draftsWaiting,
        scheduledToday,
        userName,
      }}
      role={workspaceAccess.role}
      chartDays={chartDays}
      platformHealth={platformHealth}
      queueItems={queueItems}
      recentActivity={recentActivity}
    />
  );
}
