import Link from "next/link";
import type { CSSProperties } from "react";
import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  cancelPublication,
  reschedulePublication,
  retryPublicationNow,
} from "@/app/publishing/actions";
import {
  PublishingHistoryTable,
  PublishingTimezoneToggle,
} from "@/app/publishing/publishing-dashboard-client";
import { FeedbackBanner } from "@/components/feedback-banner";
import { RouteFeedbackToast } from "@/components/route-feedback-toast";
import { getCurrentSession } from "@/lib/auth/session";
import { getConnectionsWorkspaceState } from "@/lib/connections/service";
import { getDb } from "@/lib/db/client";
import { getContentWorkspaceState } from "@/lib/db/workspace";
import { requireDefaultWorkspace } from "@/lib/db/workspace";
import {
  connectedAccounts,
  contentItems,
  publicationMedia,
  publications,
  variants,
} from "@/lib/db/schema";
import { getFirstRunGuidance } from "@/lib/onboarding/first-run";
import {
  getInitialPublicationAttemptAt,
  getMinimumSchedulingLeadMs,
  isScheduledTimeTooClose,
} from "@/lib/publishing/lead-time";
import {
  findExistingExactDuplicatePublicationKeys,
  getExactDuplicatePublicationKey,
  getIntraBatchExactDuplicateKeys,
  isExactDuplicatePublicationConstraintError,
} from "@/lib/publishing/exact-duplicate-guards";
import { appendPublicationEvent } from "@/lib/publishing/publication-events";
import {
  getQueueWorkerHeartbeatStatus,
  getQueueWorkerHealthSummary,
} from "@/lib/publishing/queue";
import {
  getPublishingHistoryGroupCount,
  getPublishingHistoryRows,
  getPublishingHistoryTabCounts,
  getQueueWorkspaceState,
  PUBLISHING_HISTORY_PAGE_SIZE,
  type PublishingHistoryTab as QueryHistoryTab,
  type PublishingHistorySort as QueryHistorySort,
} from "@/lib/publishing/queries";
import { getSingleSearchParam, type RouteSearchParams } from "@/lib/navigation/search-params";
import { requireWorkspaceWriteAccess } from "@/lib/db/workspace";
import {
  getWorkspaceAccentTheme,
  getWorkspaceInitials,
  type WorkspaceAccentToken,
} from "@/lib/workspaces/settings";
import { convertWorkspaceWallClockToUtc } from "@/lib/scheduling/timezone";

export const dynamic = "force-dynamic";

type PublishingPageProps = {
  searchParams?: Promise<RouteSearchParams>;
};

type ReadyPublishingState = Extract<
  Awaited<ReturnType<typeof getQueueWorkspaceState>>,
  { status: "ready" }
>;

type PublicationItem = ReadyPublishingState["items"][number];
type PublishingHistoryPublicationItem = PublicationItem & {
  publishingHistoryGroupId?: string | null;
};

type PublishingHistoryTab =
  | "all"
  | "scheduled"
  | "sending"
  | "published"
  | "failed"
  | "paused";

type PublishingHistorySort = "recent" | "oldest";

const PUBLISHING_HISTORY_TABS: Array<{
  id: PublishingHistoryTab;
  label: string;
}> = [
  { id: "all", label: "All" },
  { id: "scheduled", label: "Scheduled" },
  { id: "sending", label: "Sending" },
  { id: "published", label: "Published" },
  { id: "failed", label: "Failed" },
  { id: "paused", label: "Paused" },
];

function getFirstNonEmptyValue(values: Array<string | null | undefined>) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }

  return null;
}

function getBodyPreview(body: string | null | undefined, maxLength = 72) {
  const normalizedBody = body?.replace(/\s+/g, " ").trim();

  if (!normalizedBody) {
    return null;
  }

  if (normalizedBody.length <= maxLength) {
    return normalizedBody;
  }

  return `${normalizedBody.slice(0, maxLength - 1).trimEnd()}…`;
}

export function getPublicationDisplayTitle(params: {
  variantTitle: string | null;
  contentItemTitle: string | null;
  variantBody: string;
}) {
  return (
    getFirstNonEmptyValue([params.variantTitle, params.contentItemTitle]) ??
    getBodyPreview(params.variantBody) ??
    "Untitled publication"
  );
}

export function formatPublicationEventReasonCode(reasonCode: string) {
  return reasonCode
    .split("_")
    .filter(Boolean)
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(" ");
}

export function getPublicationEventTransitionLabel(event: {
  fromStatus: string | null;
  toStatus: string;
}) {
  if (!event.fromStatus) {
    return event.toStatus;
  }

  if (event.fromStatus === event.toStatus) {
    return event.toStatus;
  }

  return `${event.fromStatus} → ${event.toStatus}`;
}

const PROVIDER_ERROR_PATTERNS = [
  /token/i,
  /oauth/i,
  /unauthorized/i,
  /forbidden/i,
  /rate.?limit/i,
  /internal.?server/i,
  /bad.?request/i,
  /scope/i,
  /permission/i,
  /expired/i,
  /invalid.*grant/i,
];

function sanitizeProviderMessage(message: string): string {
  if (PROVIDER_ERROR_PATTERNS.some((pattern) => pattern.test(message))) {
    return "Something went wrong with the connected account. Try reconnecting.";
  }
  return message;
}

export function getPublicationHistoryStatusDetail(publication: {
  status: PublicationItem["status"];
  connectionLabel: string;
  lastErrorMessage: string | null;
  latestAttempt?: {
    errorMessage: string | null;
  } | null;
  recentEvents?: Array<{
    reasonMessage: string | null;
  }> | null;
}) {
  if (publication.status === "failed") {
    return sanitizeProviderMessage(
      publication.lastErrorMessage ??
      publication.latestAttempt?.errorMessage ??
      "Post did not send."
    );
  }

  if (publication.status === "reconnect_needed") {
    return `${publication.connectionLabel} needs to be reconnected before this post can continue.`;
  }

  if (publication.status === "canceled") {
    return sanitizeProviderMessage(
      publication.recentEvents?.[0]?.reasonMessage ??
      "Paused. Reschedule to resume."
    );
  }

  return null;
}

function formatDate(date: Date | null) {
  if (!date) {
    return "Not set";
  }

  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function formatFutureOffset(date: Date, now: Date) {
  const diffMs = date.getTime() - now.getTime();

  if (diffMs <= 0) {
    return "now";
  }

  const diffMinutes = Math.round(diffMs / 60_000);

  if (diffMinutes < 60) {
    return `in ${diffMinutes} minute${diffMinutes === 1 ? "" : "s"}`;
  }

  const diffHours = Math.floor(diffMinutes / 60);
  const remainingMinutes = diffMinutes % 60;

  if (diffHours < 24) {
    if (remainingMinutes === 0) {
      return `in ${diffHours} hour${diffHours === 1 ? "" : "s"}`;
    }

    return `in ${diffHours}h ${remainingMinutes}m`;
  }

  const diffDays = Math.floor(diffHours / 24);
  return `in ${diffDays} day${diffDays === 1 ? "" : "s"}`;
}

function formatDateTimeLocal(date: Date | null) {
  if (!date) {
    return "";
  }

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");

  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

function getPublishingHistoryTab(rawValue: string | undefined): PublishingHistoryTab {
  if (
    rawValue === "scheduled" ||
    rawValue === "sending" ||
    rawValue === "published" ||
    rawValue === "failed" ||
    rawValue === "paused"
  ) {
    return rawValue;
  }

  if (rawValue === "publishing") {
    return "sending";
  }

  if (
    rawValue === "needs_attention" ||
    rawValue === "reconnect_needed"
  ) {
    return "failed";
  }

  if (rawValue === "canceled") {
    return "paused";
  }

  return "all";
}

function getPublishingHistorySort(rawValue: string | undefined): PublishingHistorySort {
  return rawValue === "oldest" ? "oldest" : "recent";
}

/** Clamps the requested page to the last page that has results (used for grouped history pagination). */
export function getEffectivePublishingHistoryPage(params: {
  currentPage: number;
  historyGroupCount: number;
  pageSize: number;
}) {
  const totalPages = Math.max(1, Math.ceil(params.historyGroupCount / params.pageSize));
  const effectivePage = Math.min(Math.max(1, params.currentPage), totalPages);

  return { effectivePage, totalPages };
}

export function buildPublishingHistoryCanonicalPath(
  resolvedSearchParams: RouteSearchParams,
  history: {
    status: PublishingHistoryTab;
    q: string;
    sort: PublishingHistorySort;
    page: number;
  },
) {
  const searchParams = new URLSearchParams();
  const feedback = getSingleSearchParam(resolvedSearchParams, "feedback");
  const routeMessage = getSingleSearchParam(resolvedSearchParams, "message");

  if (feedback) {
    searchParams.set("feedback", feedback);
  }

  if (routeMessage) {
    searchParams.set("message", routeMessage);
  }

  if (history.status !== "all") {
    searchParams.set("status", history.status);
  }

  const trimmedQuery = history.q.trim();

  if (trimmedQuery) {
    searchParams.set("q", trimmedQuery);
  }

  if (history.sort !== "recent") {
    searchParams.set("sort", history.sort);
  }

  if (history.page > 1) {
    searchParams.set("page", String(history.page));
  }

  const queryString = searchParams.toString();

  return queryString ? `/publishing?${queryString}` : "/publishing";
}

export function getPublishingHistoryRedirectPath(params: {
  searchParams: RouteSearchParams;
  status: PublishingHistoryTab;
  q: string;
  sort: PublishingHistorySort;
  currentPage: number;
  historyGroupCount: number;
  pageSize: number;
}) {
  const { effectivePage } = getEffectivePublishingHistoryPage({
    currentPage: params.currentPage,
    historyGroupCount: params.historyGroupCount,
    pageSize: params.pageSize,
  });

  if (effectivePage === params.currentPage) {
    return null;
  }

  return buildPublishingHistoryCanonicalPath(params.searchParams, {
    status: params.status,
    q: params.q,
    sort: params.sort,
    page: effectivePage,
  });
}

function getGroupedPublishingHistoryStatus(publications: PublicationItem[]) {
  const statuses = publications.map((publication) => publication.status);

  if (statuses.includes("failed")) {
    return "failed" as const;
  }

  if (statuses.includes("reconnect_needed")) {
    return "reconnect_needed" as const;
  }

  if (statuses.includes("publishing")) {
    return "publishing" as const;
  }

  if (statuses.includes("scheduled")) {
    return "scheduled" as const;
  }

  if (statuses.every((status) => status === "canceled")) {
    return "canceled" as const;
  }

  return "published" as const;
}

function getGroupedPublishingHistoryStatusDetail(publications: PublicationItem[]) {
  const publicationNeedingDetail =
    publications.find((publication) => publication.status === "failed") ??
    publications.find((publication) => publication.status === "reconnect_needed") ??
    publications.find((publication) => publication.status === "canceled");

  if (!publicationNeedingDetail) {
    return null;
  }

  return getPublicationHistoryStatusDetail(publicationNeedingDetail);
}

function getGroupedPublishingHistorySecondaryAction(publications: PublicationItem[]) {
  const publicationNeedingAction =
    publications.find((publication) => publication.status === "reconnect_needed") ??
    publications.find((publication) => publication.status === "failed");

  if (!publicationNeedingAction) {
    return null;
  }

  return getHistoryRowSecondaryAction(publicationNeedingAction);
}

function getGroupedPublishingHistoryOpenHref(publications: PublicationItem[]) {
  if (publications.length > 1) {
    const bucket = Math.floor(publications[0].scheduledFor.getTime() / 300_000);
    return `/history/publication/group?contentItemId=${publications[0].contentItemId}&bucket=${bucket}`;
  }

  return getPublicationHistoryOpenHref(publications[0]);
}

export function buildPublishingHistoryRows(params: {
  activeSort: PublishingHistorySort;
  activeTab: PublishingHistoryTab;
  isReadOnly: boolean;
  owner: string;
  publications: PublishingHistoryPublicationItem[];
  query: string;
}) {
  const normalizedQuery = params.query.toLowerCase();
  const groups = new Map<string, PublishingHistoryPublicationItem[]>();

  for (const publication of params.publications) {
    const bucket = Math.floor(publication.scheduledFor.getTime() / 300_000);
    const key = publication.publishingHistoryGroupId ?? `${publication.contentItemId}-${bucket}`;
    const group = groups.get(key) ?? [];
    group.push(publication);
    groups.set(key, group);
  }

  return Array.from(groups.values())
    .map((group) => {
      const sortedGroup = [...group].sort((left, right) => left.id - right.id);
      const primaryPublication = sortedGroup[0];
      const status = getGroupedPublishingHistoryStatus(sortedGroup);
      const title = getPublicationDisplayTitle({
        variantTitle: primaryPublication.variantTitle,
        contentItemTitle: primaryPublication.contentItemTitle,
        variantBody: primaryPublication.variantBody,
      });
      const snippet = getBodyPreview(primaryPublication.variantBody, 110);
      const platforms = Array.from(
        new Set(sortedGroup.map((publication) => publication.variantPlatform)),
      );
      const secondaryAction = getGroupedPublishingHistorySecondaryAction(sortedGroup);
      const time = status === "published"
        ? sortedGroup.reduce<Date | null>(
            (latest, publication) => {
              if (!publication.publishedAt) {
                return latest;
              }

              if (!latest || publication.publishedAt.getTime() > latest.getTime()) {
                return publication.publishedAt;
              }

              return latest;
            },
            null,
          ) ?? primaryPublication.scheduledFor
        : primaryPublication.scheduledFor;
      const haystack = `${title} ${snippet ?? ""} ${params.owner} ${platforms.join(" ")} ${sortedGroup
        .map((publication) => publication.connectionLabel)
        .join(" ")}`.toLowerCase();

      return {
        id: `${primaryPublication.contentItemId}-${primaryPublication.scheduledFor.toISOString()}`,
        publicationIds: sortedGroup.map((publication) => publication.id),
        title,
        snippet,
        statusDetail: getGroupedPublishingHistoryStatusDetail(sortedGroup),
        status,
        timeIso: time.toISOString(),
        scheduledTimezone: primaryPublication.scheduledTimezone,
        sortTime: time.getTime(),
        owner: params.owner,
        platforms,
        searchText: haystack,
        openHref: getGroupedPublishingHistoryOpenHref(sortedGroup),
        secondaryHref: params.isReadOnly ? null : (secondaryAction?.href ?? null),
        secondaryLabel: params.isReadOnly ? null : (secondaryAction?.label ?? null),
      };
    })
    .sort((left, right) =>
      params.activeSort === "oldest"
        ? left.sortTime - right.sortTime
        : right.sortTime - left.sortTime,
    )
    .map(({ searchText: _searchText, sortTime: _sortTime, ...row }) => row);
}


function getHistoryRowSecondaryAction(publication: PublicationItem) {
  if (publication.status === "reconnect_needed") {
    return {
      href: `/connections?focusAccountId=${publication.connectedAccountId}`,
      label: "Reconnect",
    };
  }

  if (publication.status === "failed") {
    return {
      href: `/content/${publication.contentItemId}`,
      label: "Review",
    };
  }

  return null;
}

function getPublicationHistoryOpenHref(publication: PublicationItem) {
  switch (publication.status) {
    case "published":
    case "failed":
    case "reconnect_needed":
    case "canceled":
      return `/history/publication/${publication.id}`;
    case "scheduled":
    case "publishing":
    default:
      return `/content/${publication.contentItemId}`;
  }
}

function getPublishingTitle(attentionCount: number) {
  if (attentionCount > 0) {
    return "A few posts need attention.";
  }

  return "Your publishing queue is healthy.";
}

function getWorkspaceDisplayName(name: string | null | undefined) {
  const normalized = name?.trim().replace(/\s+/g, " ");
  return normalized || "this workspace";
}

function getWorkspaceIdentityStyle(accentToken: WorkspaceAccentToken) {
  const theme = getWorkspaceAccentTheme(accentToken);

  return {
    "--workspace-accent-badge-background": theme.badgeBackground,
    "--workspace-accent-badge-border": theme.badgeBorder,
    "--workspace-accent-badge-foreground": theme.badgeForeground,
    "--workspace-accent-surface-background": theme.surfaceBackground,
    "--workspace-accent-surface-border": theme.surfaceBorder,
  } as CSSProperties;
}

function WorkspaceActionIdentity({
  accentToken,
  logoMediaAssetId,
  name,
}: {
  accentToken: WorkspaceAccentToken;
  logoMediaAssetId: number | null;
  name: string;
}) {
  return (
    <span className="workspace-action-identity" style={getWorkspaceIdentityStyle(accentToken)}>
      {logoMediaAssetId ? (
        <img
          alt=""
          aria-hidden="true"
          className="workspace-action-identity__logo"
          src={`/api/media/${logoMediaAssetId}`}
        />
      ) : (
        <span aria-hidden="true" className="workspace-action-identity__badge">
          {getWorkspaceInitials(name)}
        </span>
      )}
      <span className="workspace-action-identity__copy">
        <span className="workspace-action-identity__label">Workspace</span>
        <span className="workspace-action-identity__name">{name}</span>
      </span>
    </span>
  );
}

export function getPublishingQueueHealthHint(params: {
  overdueScheduled: number;
  stalePublishing: number;
  activeWorkerCount: number;
  staleWorkerCount: number;
}) {
  if (params.stalePublishing > 0) {
    return {
      title: "Sending looks stuck",
      copy: `${params.stalePublishing} post${params.stalePublishing === 1 ? " has" : "s have"} been sending for too long. Open Publishing History and review the stuck items before they pile up.`,
    };
  }

  if (params.overdueScheduled > 0) {
    return {
      title: "Scheduled posts are waiting",
      copy: `${params.overdueScheduled} scheduled post${params.overdueScheduled === 1 ? " is" : "s are"} overdue right now. Review the queue and get delivery moving again so these posts can go out.`,
    };
  }

  if (params.staleWorkerCount > 0 && params.activeWorkerCount === 0) {
    return {
      title: "Delivery looks paused",
      copy:
        "Publishing is quiet right now, but new scheduled posts may not move until delivery is active again. Check the queue before the next post is due.",
    };
  }

  return null;
}

function PublishingCheckIcon() {
  return (
    <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
      <path
        d="M5.5 10.25L8.35 13.1L14.5 6.95"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </svg>
  );
}

function isSameCalendarDay(left: Date, right: Date) {
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  );
}

function buildPublishingPath(feedback: "success" | "error", message: string) {
  const searchParams = new URLSearchParams();
  searchParams.set("feedback", feedback);
  searchParams.set("message", message);

  return `/publishing?${searchParams.toString()}`;
}

function getPublishingBulkScheduleErrorMessage(error: Exclude<ReturnType<typeof convertWorkspaceWallClockToUtc>, { ok: true }>["error"]) {
  switch (error) {
    case "missing_schedule":
      return "Choose a new publish date and time before rescheduling.";
    case "invalid_date":
    case "invalid_time":
      return "Enter a valid publish date and time before rescheduling.";
    case "invalid_timezone":
      return "The workspace timezone is invalid. Update the workspace timezone before rescheduling.";
    case "nonexistent_time":
      return "That publish time does not exist in the workspace timezone because of daylight saving. Choose another time.";
  }
}

function getSelectedPublicationIds(formData: FormData) {
  return Array.from(
    new Set(
      formData
        .getAll("publicationIds")
        .map((value) => Number(value))
        .filter((value) => Number.isInteger(value) && value > 0),
    ),
  );
}

async function bulkPausePublications(formData: FormData) {
  "use server";

  const publicationIds = getSelectedPublicationIds(formData);

  if (publicationIds.length === 0) {
    redirect(buildPublishingPath("error", "Choose at least one post before pausing it."));
  }

  const workspace = await requireWorkspaceWriteAccess();
  const db = getDb();

  const rows = await db
    .select({
      publicationId: publications.id,
      publicationStatus: publications.status,
      contentItemId: contentItems.id,
      variantId: publications.variantId,
      connectedAccountId: publications.connectedAccountId,
    })
    .from(publications)
    .innerJoin(variants, eq(variants.id, publications.variantId))
    .innerJoin(contentItems, eq(contentItems.id, variants.contentItemId))
    .innerJoin(connectedAccounts, eq(connectedAccounts.id, publications.connectedAccountId))
    .where(
      and(
        inArray(publications.id, publicationIds),
        eq(connectedAccounts.workspaceId, workspace.id),
      ),
    );

  const cancelableStatuses = new Set(["scheduled", "failed", "reconnect_needed"]);
  const eligibleRows = rows.filter((row) => cancelableStatuses.has(row.publicationStatus));

  if (eligibleRows.length === 0) {
    redirect(
      buildPublishingPath(
        "error",
        "Only scheduled, failed, or reconnect-needed posts can be paused right now.",
      ),
    );
  }

  await db
    .update(publications)
    .set({
      status: "canceled",
      nextRetryAt: null,
      processingStartedAt: null,
      processingWorkerId: null,
      updatedAt: new Date(),
    })
    .where(inArray(publications.id, eligibleRows.map((row) => row.publicationId)));

  await Promise.all(
    eligibleRows.map((row) =>
      appendPublicationEvent({
        publicationId: row.publicationId,
        fromStatus: row.publicationStatus as
          | "scheduled"
          | "publishing"
          | "published"
          | "failed"
          | "reconnect_needed"
          | "canceled",
        toStatus: "canceled",
        reasonCode: "publication_canceled",
        reasonMessage: "A user paused this publication from the Publishing dashboard.",
        actorType: "user",
      }),
    ),
  );

  revalidatePath("/publishing");
  revalidatePath("/content");
  await Promise.all(
    Array.from(new Set(eligibleRows.map((row) => row.contentItemId))).map((contentItemId) =>
      revalidatePath(`/content/${contentItemId}`),
    ),
  );

  redirect(
    buildPublishingPath(
      "success",
      `${eligibleRows.length} post${eligibleRows.length === 1 ? "" : "s"} paused.`,
    ),
  );
}

async function bulkReschedulePublications(formData: FormData) {
  "use server";

  const publicationIds = getSelectedPublicationIds(formData);

  if (publicationIds.length === 0) {
    redirect(
      buildPublishingPath("error", "Choose at least one post before rescheduling it."),
    );
  }

  const workspace = await requireWorkspaceWriteAccess();
  const db = getDb();
  const scheduleResult = convertWorkspaceWallClockToUtc({
    publishDate: String(formData.get("publishDate") ?? "").trim(),
    publishTime: String(formData.get("publishTime") ?? "").trim(),
    timezone: String(formData.get("publishTimezone") ?? workspace.timezone).trim(),
  });

  if (!scheduleResult.ok) {
    redirect(
      buildPublishingPath("error", getPublishingBulkScheduleErrorMessage(scheduleResult.error)),
    );
  }

  const scheduledFor = scheduleResult.scheduledFor;
  const scheduledTimezone = scheduleResult.timezone;

  if (isScheduledTimeTooClose({ scheduledFor })) {
    const minimumLeadMinutes = Math.ceil(getMinimumSchedulingLeadMs() / 60_000);

    redirect(
      buildPublishingPath(
        "error",
        `Choose a publish time at least ${minimumLeadMinutes} minute${minimumLeadMinutes === 1 ? "" : "s"} in the future before rescheduling.`,
      ),
    );
  }

  const rows = await db
    .select({
      publicationId: publications.id,
      publicationStatus: publications.status,
      contentItemId: contentItems.id,
      variantId: publications.variantId,
      connectedAccountId: publications.connectedAccountId,
    })
    .from(publications)
    .innerJoin(variants, eq(variants.id, publications.variantId))
    .innerJoin(contentItems, eq(contentItems.id, variants.contentItemId))
    .innerJoin(connectedAccounts, eq(connectedAccounts.id, publications.connectedAccountId))
    .where(
      and(
        inArray(publications.id, publicationIds),
        eq(connectedAccounts.workspaceId, workspace.id),
      ),
    );

  const reschedulableStatuses = new Set([
    "scheduled",
    "failed",
    "reconnect_needed",
    "canceled",
  ]);
  const eligibleRows = rows.filter((row) => reschedulableStatuses.has(row.publicationStatus));

  if (eligibleRows.length === 0) {
    redirect(
      buildPublishingPath(
        "error",
        "Only scheduled, failed, reconnect-needed, or paused posts can be rescheduled right now.",
      ),
    );
  }

  const intraBatchDuplicateKeys = getIntraBatchExactDuplicateKeys(
    eligibleRows.map((row) => ({
      variantId: row.variantId,
      connectedAccountId: row.connectedAccountId,
    })),
  );

  if (intraBatchDuplicateKeys.size > 0) {
    redirect(
      buildPublishingPath(
        "error",
        "This selection includes duplicate posts for the same account. Reschedule them one at a time or choose a different set.",
      ),
    );
  }

  const existingDuplicateKeys = await findExistingExactDuplicatePublicationKeys({
    candidates: eligibleRows.map((row) => ({
      variantId: row.variantId,
      connectedAccountId: row.connectedAccountId,
    })),
    excludePublicationIds: eligibleRows.map((row) => row.publicationId),
    scheduledFor,
  });

  if (
    eligibleRows.some((row) =>
      existingDuplicateKeys.has(
        getExactDuplicatePublicationKey({
          variantId: row.variantId,
          connectedAccountId: row.connectedAccountId,
        }),
      ),
    )
  ) {
    redirect(
      buildPublishingPath(
        "error",
        "One or more selected posts are already scheduled for that exact account and time.",
      ),
    );
  }

  const mediaRows = await db
    .select({
      publicationId: publicationMedia.publicationId,
      kind: publicationMedia.kind,
    })
    .from(publicationMedia)
    .where(inArray(publicationMedia.publicationId, eligibleRows.map((row) => row.publicationId)));

  const mediaByPublication = mediaRows.reduce<Map<number, Array<(typeof mediaRows)[number]["kind"]>>>(
    (result, row) => {
      const existing = result.get(row.publicationId) ?? [];
      existing.push(row.kind);
      result.set(row.publicationId, existing);
      return result;
    },
    new Map(),
  );

  try {
    await Promise.all(
      eligibleRows.map((row) =>
        db
          .update(publications)
          .set({
            status: "scheduled",
            scheduledFor,
            scheduledTimezone,
            nextRetryAt: getInitialPublicationAttemptAt({
              scheduledFor,
              mediaKinds: mediaByPublication.get(row.publicationId) ?? [],
            }),
            processingStartedAt: null,
            processingWorkerId: null,
            lastErrorCode: null,
            lastErrorMessage: null,
            updatedAt: new Date(),
          })
          .where(eq(publications.id, row.publicationId)),
      ),
    );

    await Promise.all(
      eligibleRows.map((row) =>
        appendPublicationEvent({
          publicationId: row.publicationId,
          fromStatus: row.publicationStatus as
            | "scheduled"
            | "publishing"
            | "published"
            | "failed"
            | "reconnect_needed"
            | "canceled",
          toStatus: "scheduled",
          reasonCode: "publication_rescheduled",
          reasonMessage: "A user changed the publish time from the Publishing dashboard.",
          actorType: "user",
          metadata: {
            scheduledFor: scheduledFor.toISOString(),
          },
        }),
      ),
    );
  } catch (error) {
    if (isExactDuplicatePublicationConstraintError(error)) {
      redirect(
        buildPublishingPath(
          "error",
          "One or more selected posts are already scheduled for that exact account and time.",
        ),
      );
    }

    throw error;
  }

  revalidatePath("/publishing");
  revalidatePath("/content");
  await Promise.all(
    Array.from(new Set(eligibleRows.map((row) => row.contentItemId))).map((contentItemId) =>
      revalidatePath(`/content/${contentItemId}`),
    ),
  );

  redirect(
    buildPublishingPath(
      "success",
      `${eligibleRows.length} post${eligibleRows.length === 1 ? "" : "s"} rescheduled.`,
    ),
  );
}

async function bulkDeletePublications(formData: FormData) {
  "use server";

  const publicationIds = getSelectedPublicationIds(formData);

  if (publicationIds.length === 0) {
    redirect(buildPublishingPath("error", "Choose at least one post before deleting it."));
  }

  const workspace = await requireWorkspaceWriteAccess();
  const db = getDb();

  const rows = await db
    .select({
      publicationId: publications.id,
      publicationStatus: publications.status,
      contentItemId: contentItems.id,
    })
    .from(publications)
    .innerJoin(variants, eq(variants.id, publications.variantId))
    .innerJoin(contentItems, eq(contentItems.id, variants.contentItemId))
    .innerJoin(connectedAccounts, eq(connectedAccounts.id, publications.connectedAccountId))
    .where(
      and(
        inArray(publications.id, publicationIds),
        eq(connectedAccounts.workspaceId, workspace.id),
      ),
    );

  if (rows.length === 0) {
    redirect(buildPublishingPath("error", "Those posts could not be found in this workspace."));
  }

  const deletableStatuses = new Set([
    "scheduled",
    "failed",
    "reconnect_needed",
    "canceled",
  ]);
  const eligibleRows = rows.filter((row) => deletableStatuses.has(row.publicationStatus));

  if (eligibleRows.length === 0) {
    redirect(
      buildPublishingPath(
        "error",
        "Only queued, failed, reconnect-needed, or paused posts can be removed from this queue.",
      ),
    );
  }

  await db
    .delete(publications)
    .where(inArray(publications.id, eligibleRows.map((row) => row.publicationId)));

  revalidatePath("/publishing");
  revalidatePath("/content");
  await Promise.all(
    Array.from(new Set(eligibleRows.map((row) => row.contentItemId))).map((contentItemId) =>
      revalidatePath(`/content/${contentItemId}`),
    ),
  );

  redirect(
    buildPublishingPath(
      "success",
      `${eligibleRows.length} post${eligibleRows.length === 1 ? "" : "s"} removed from the queue.`,
    ),
  );
}

function getPlatformLabel(platform: PublicationItem["variantPlatform"]) {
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
  }
}

function getStatusTone(status: PublicationItem["status"]) {
  if (status === "failed") {
    return "failed";
  }

  if (status === "reconnect_needed") {
    return "reconnect";
  }

  if (status === "publishing") {
    return "sending";
  }

  return "ready";
}

function getReadinessLabel(status: PublicationItem["status"]) {
  switch (status) {
    case "failed":
      return "Needs review";
    case "reconnect_needed":
      return "Reconnect";
    case "publishing":
      return "Sending";
    default:
      return "Ready";
  }
}

function PublishingPlatformIcon({
  platform,
}: {
  platform: PublicationItem["variantPlatform"];
}) {
  switch (platform) {
    case "x":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <path
            d="M14.98 3.2H17.48L12.01 9.45L18.44 18H13.66L9.72 12.82L5.15 18H2.64L8.5 11.33L2.34 3.2H7.25L10.82 7.95L14.98 3.2Z"
            fill="currentColor"
          />
        </svg>
      );
    case "linkedin":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <rect fill="currentColor" height="14" rx="2.6" width="14" x="3" y="3" />
          <path
            d="M7.2 8.2V13M10 13V9.8C10 8.95 10.46 8.4 11.28 8.4C12.08 8.4 12.5 8.94 12.5 9.8V13M7.2 6.8C7.2 7.19 6.89 7.5 6.5 7.5C6.11 7.5 5.8 7.19 5.8 6.8C5.8 6.41 6.11 6.1 6.5 6.1C6.89 6.1 7.2 6.41 7.2 6.8Z"
            stroke="#fff"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.3"
          />
        </svg>
      );
    case "instagram":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <defs>
            <linearGradient id="publishing-page-ig-gradient" x1="3" x2="17" y1="17" y2="3">
              <stop offset="0%" stopColor="#F58529" />
              <stop offset="45%" stopColor="#DD2A7B" />
              <stop offset="100%" stopColor="#515BD4" />
            </linearGradient>
          </defs>
          <rect fill="url(#publishing-page-ig-gradient)" height="14" rx="4" width="14" x="3" y="3" />
          <rect height="8" rx="2.5" stroke="#fff" strokeWidth="1.4" width="8" x="6" y="6" />
          <circle cx="10" cy="10" r="1.9" stroke="#fff" strokeWidth="1.4" />
          <circle cx="13.5" cy="6.5" fill="#fff" r=".8" />
        </svg>
      );
    case "facebook":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <circle cx="10" cy="10" fill="currentColor" r="7" />
          <path
            d="M10.85 14V10.42H12.28L12.5 8.83H10.85V7.85C10.85 7.39 11.07 7.07 11.82 7.07H12.67V5.62C12.51 5.6 12.08 5.56 11.46 5.56C10.03 5.56 9.12 6.4 9.12 8.08V8.83H7.84V10.42H9.12V14"
            fill="#fff"
          />
        </svg>
      );
    case "threads":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <path
            d="M13.86 8.45C13.72 6.9 12.82 5.71 11.52 5.08C10.36 4.52 8.95 4.44 7.62 4.86C5.45 5.54 4.02 7.49 4.02 9.81C4.02 12.45 5.98 14.55 8.62 14.55H8.65C10.84 14.55 12.6 13.56 13.37 11.88C13.94 10.62 14 9.2 13.86 8.45ZM8.72 12.88H8.7C7.02 12.88 5.79 11.61 5.79 9.85C5.79 8.27 6.72 6.95 8.15 6.5C9.02 6.22 9.93 6.28 10.7 6.65C11.44 7.01 11.98 7.71 12.13 8.65C11.97 8.59 11.79 8.55 11.59 8.52C11.24 7.62 10.34 7 9.19 7C7.75 7 6.66 8.08 6.66 9.5C6.66 10.87 7.65 11.92 8.94 11.92C9.73 11.92 10.44 11.49 10.88 10.82C11.23 10.89 11.51 11.01 11.71 11.17C11.19 12.22 10.1 12.88 8.72 12.88Z"
            fill="currentColor"
          />
        </svg>
      );
    case "tiktok":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <path
            d="M11.58 5.12C12.1 6.05 13.01 6.7 14.15 6.89V8.64C13.25 8.58 12.34 8.3 11.58 7.8V11.87C11.58 13.99 9.98 15.59 7.92 15.59C5.87 15.59 4.27 13.99 4.27 11.94C4.27 9.99 5.72 8.48 7.64 8.29V10.16C6.82 10.34 6.23 11.04 6.23 11.94C6.23 12.95 6.99 13.71 7.92 13.71C8.94 13.71 9.63 13.01 9.63 11.94V4.17H11.58V5.12Z"
            fill="currentColor"
          />
        </svg>
      );
    case "youtube":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <path
            d="M17.13 6.31C16.78 5.37 16.05 4.63 15.11 4.29C13.41 3.67 10.67 3.67 10.67 3.67C10.67 3.67 7.92 3.67 6.22 4.29C5.28 4.63 4.55 5.37 4.2 6.31C3.58 8.01 3.58 10 3.58 10C3.58 10 3.58 11.99 4.2 13.69C4.55 14.63 5.28 15.37 6.22 15.71C7.92 16.33 10.67 16.33 10.67 16.33C10.67 16.33 13.41 16.33 15.11 15.71C16.05 15.37 16.78 14.63 17.13 13.69C17.75 11.99 17.75 10 17.75 10C17.75 10 17.75 8.01 17.13 6.31Z"
            fill="currentColor"
          />
          <path d="M9.49 12.57L12.96 10L9.49 7.43V12.57Z" fill="#fff" />
        </svg>
      );
  }
}

export default async function PublishingPage({ searchParams }: PublishingPageProps) {
  const resolvedSearchParams = (await searchParams) ?? {};
  const state = await getQueueWorkspaceState();
  const isReadOnly = state.status === "ready" && state.workspace.role === "viewer";
  const contentState = state.status === "ready" ? await getContentWorkspaceState() : null;
  const connectionsState =
    state.status === "ready" ? await getConnectionsWorkspaceState() : null;
  const session = await getCurrentSession();
  const feedback = getSingleSearchParam(resolvedSearchParams, "feedback");
  const message = getSingleSearchParam(resolvedSearchParams, "message");
  const now = new Date();
  const activeTab = getPublishingHistoryTab(
    getSingleSearchParam(resolvedSearchParams, "status"),
  );
  const activeSort = getPublishingHistorySort(getSingleSearchParam(resolvedSearchParams, "sort"));
  const query = getSingleSearchParam(resolvedSearchParams, "q")?.trim() ?? "";
  const rawPage = Number(getSingleSearchParam(resolvedSearchParams, "page"));
  const currentPage = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const workerHealth =
    state.status === "ready" ? await getQueueWorkerHealthSummary(state.workspace.id) : null;
  const workerHeartbeat =
    state.status === "ready" ? await getQueueWorkerHeartbeatStatus() : null;
  const firstRunGuidance =
    state.status === "ready" &&
    contentState?.status === "ready" &&
    connectionsState?.status === "ready"
      ? getFirstRunGuidance({
          contentCount: contentState.items.length,
          connectionCount: connectionsState.summary.totalConnections,
        })
      : null;

  const publications = state.status === "ready" ? state.items : [];
  const connectedAccountCount =
    connectionsState?.status === "ready"
      ? connectionsState.summary.totalConnections
      : 0;
  const publishedToday = publications.filter(
    (publication) =>
      publication.status === "published" &&
      publication.publishedAt &&
      isSameCalendarDay(publication.publishedAt, now),
  ).length;
  const attentionCount = workerHealth
    ? workerHealth.failed + workerHealth.reconnectNeeded + workerHealth.stalePublishing
    : 0;
  const scheduledCount = state.status === "ready" ? state.summary.scheduled : 0;
  const hasQueueActivity = publications.length > 0 || publishedToday > 0 || attentionCount > 0 || scheduledCount > 0;
  const nextUp = [...publications]
    .filter(
      (publication) =>
        publication.status === "scheduled" || publication.status === "publishing",
    )
    .sort((left, right) => left.scheduledFor.getTime() - right.scheduledFor.getTime())[0] ?? null;
  const nextCluster = nextUp
    ? publications.filter(
        (publication) =>
          publication.contentItemId === nextUp.contentItemId &&
          publication.scheduledFor.getTime() === nextUp.scheduledFor.getTime(),
      )
    : [];
  const attentionItems = publications.filter(
    (publication) =>
      publication.status === "failed" || publication.status === "reconnect_needed",
  );
  const historyOwner = state.status === "ready"
    ? state.workspace.ownerName ?? state.workspace.ownerEmail
    : "Workspace";
  const [historyCounts, historyGroupCount, filteredPublications] = state.status === "ready"
    ? await (async () => {
        const [counts, groupCount] = await Promise.all([
          getPublishingHistoryTabCounts(state.workspace.id),
          getPublishingHistoryGroupCount({
            workspaceId: state.workspace.id,
            status: activeTab as QueryHistoryTab,
            q: query || undefined,
          }),
        ]);
        const { effectivePage } = getEffectivePublishingHistoryPage({
          currentPage,
          historyGroupCount: groupCount,
          pageSize: PUBLISHING_HISTORY_PAGE_SIZE,
        });
        const redirectPath = getPublishingHistoryRedirectPath({
          searchParams: resolvedSearchParams,
          status: activeTab,
          q: query,
          sort: activeSort,
          currentPage,
          historyGroupCount: groupCount,
          pageSize: PUBLISHING_HISTORY_PAGE_SIZE,
        });

        if (redirectPath) {
          redirect(redirectPath);
        }

        const rows = await getPublishingHistoryRows({
          workspaceId: state.workspace.id,
          status: activeTab as QueryHistoryTab,
          q: query || undefined,
          sort: activeSort as QueryHistorySort,
          limit: PUBLISHING_HISTORY_PAGE_SIZE,
          offset: (effectivePage - 1) * PUBLISHING_HISTORY_PAGE_SIZE,
          historyGroupPagination: true,
        });

        return [counts, groupCount, rows] as const;
      })()
    : [
        { all: 0, scheduled: 0, sending: 0, published: 0, failed: 0, paused: 0 },
        0,
        [],
      ];
  const historyRows = buildPublishingHistoryRows({
    activeSort,
    activeTab,
    isReadOnly,
    owner: historyOwner,
    publications: filteredPublications,
    query: "",
  });
  const totalPages = Math.max(1, Math.ceil(historyGroupCount / PUBLISHING_HISTORY_PAGE_SIZE));
  const headerSubtitle =
    nextUp && state.status === "ready"
      ? `Next post ${formatFutureOffset(nextUp.scheduledFor, now)} · ${formatDate(nextUp.scheduledFor)}`
      : "Queue empty";
  const queueHealthHint =
    workerHealth && workerHeartbeat
      ? getPublishingQueueHealthHint({
          overdueScheduled: workerHealth.overdueScheduled,
          stalePublishing: workerHealth.stalePublishing,
          activeWorkerCount: workerHeartbeat.activeWorkerCount,
          staleWorkerCount: workerHeartbeat.staleWorkerCount,
        })
      : null;
  const targetTimezone = state.status === "ready"
    ? state.workspace.timezone
    : session?.timezone ?? "America/Chicago";
  const readOnlyHeroPrimaryAction = attentionCount > 0
    ? { href: "/notifications", label: "Review open issues" }
    : { href: "/content", label: "Browse content" };
  const readOnlyHeroSecondaryAction = { href: "/dashboard", label: "Back to dashboard" };
  const workspaceName =
    state.status === "ready" ? getWorkspaceDisplayName(state.workspace.name) : "this workspace";
  const workspaceIdentityProps =
    state.status === "ready"
      ? {
          accentToken: state.workspace.accentToken,
          logoMediaAssetId: state.workspace.logoMediaAssetId,
          name: workspaceName,
        }
      : null;

  return (
    <main>
      <div className="shell workspace-page publishing-dashboard">
        <RouteFeedbackToast
          message={message}
          scope="publishing"
          title={feedback === "error" ? "Publishing needs attention" : "Publishing updated"}
          tone={feedback === "error" ? "error" : "success"}
        />

        {queueHealthHint ? (
          <FeedbackBanner title={queueHealthHint.title} tone="error">
            {queueHealthHint.copy}
          </FeedbackBanner>
        ) : null}

        {isReadOnly ? (
          <FeedbackBanner title="Viewer access">
            Only admins and members can manage queued posts.
          </FeedbackBanner>
        ) : null}

        {state.status !== "ready" ? (
          <section className="panel publishing-empty">
            <p className="publishing-empty__eyebrow">Publishing</p>
            <h2 className="publishing-empty__title">Publishing queue unavailable</h2>
            <p className="publishing-empty__copy">{state.message}</p>
          </section>
        ) : publications.length === 0 ? (
          <section className="panel publishing-empty">
            <p className="publishing-empty__eyebrow">
              {firstRunGuidance?.eyebrow ?? "Publishing"}
            </p>
            <h1 className="publishing-empty__title">
              {firstRunGuidance?.title ?? "Your publishing queue is empty"}
            </h1>
            <p className="publishing-empty__copy">
              {isReadOnly
                ? "Nothing queued yet."
                : firstRunGuidance?.copy ??
                "Nothing queued. Schedule a post to get started."}
            </p>
            <div className="publishing-empty__actions">
              {isReadOnly ? (
                <>
                  <Link className="button" href="/content">
                    Browse content
                  </Link>
                  <Link className="button--ghost" href="/notifications">
                    Open notifications
                  </Link>
                </>
              ) : (
                <>
                  <Link
                    className="button"
                    href={firstRunGuidance?.primaryAction.href ?? "/content"}
                  >
                    {firstRunGuidance?.primaryAction.label ?? "Create a post"}
                  </Link>
                  {firstRunGuidance?.secondaryAction ? (
                    <Link className="button--ghost" href={firstRunGuidance.secondaryAction.href}>
                      {firstRunGuidance.secondaryAction.label}
                    </Link>
                  ) : null}
                </>
              )}
            </div>
          </section>
        ) : (
          <>
            <header className="publishing-active-header">
              <div className="publishing-active-header__copy">
                <p className="publishing-active-header__eyebrow">Publishing</p>
                <h1 className="publishing-active-header__title">
                  {getPublishingTitle(attentionCount)}
                </h1>
                <p className="publishing-active-header__subtitle">{headerSubtitle}</p>
              </div>
              <div className="publishing-active-header__actions">
                {isReadOnly ? (
                  <Link className="button--ghost" href={readOnlyHeroPrimaryAction.href}>
                    {readOnlyHeroPrimaryAction.label}
                  </Link>
                ) : nextUp ? (
                  <form action={reschedulePublication} className="publishing-active-header__send-now">
                    {workspaceIdentityProps ? <WorkspaceActionIdentity {...workspaceIdentityProps} /> : null}
                    <input name="publicationId" type="hidden" value={nextUp.id} />
                    <input name="returnStatus" type="hidden" value="all" />
                    <input
                      name="scheduledFor"
                      type="hidden"
                      value={new Date().toISOString()}
                    />
                    <button className="button" type="submit">
                      Send next now
                    </button>
                  </form>
                ) : (
                  <Link className="button" href="/content">
                    Create a post
                  </Link>
                )}
              </div>
            </header>

            {scheduledCount > 0 || publishedToday > 0 || attentionCount > 0 ? (
              <div className="publishing-stat-strip">
                {scheduledCount > 0 ? (
                  <span className="publishing-stat-strip__item">
                    <span className="publishing-stat-strip__value">{scheduledCount}</span> scheduled
                  </span>
                ) : null}
                {publishedToday > 0 ? (
                  <span className="publishing-stat-strip__item">
                    <span className="publishing-stat-strip__value">{publishedToday}</span> published today
                  </span>
                ) : null}
                {attentionCount > 0 ? (
                  <span className="publishing-stat-strip__item publishing-stat-strip__item--alert">
                    <span className="publishing-stat-strip__value">{attentionCount}</span> needs attention
                  </span>
                ) : null}
              </div>
            ) : null}

            {nextUp ? (
              <section className="publishing-action-grid">
                <article className="panel publishing-up-next">
                  <div className="publishing-up-next__main">
                    <div className="publishing-up-next__content">
                      <div className="section-header publishing-up-next__eyebrow-row">
                        <div className="section-header__copy">
                          <p className="section-header__eyebrow">Up next</p>
                        </div>
                        <span className="publishing-pill publishing-pill--time">
                          {formatFutureOffset(nextUp.scheduledFor, now)}
                        </span>
                      </div>
                      <h2 className="section-header__title publishing-up-next__title">
                        {getPublicationDisplayTitle({
                          variantTitle: nextUp.variantTitle,
                          contentItemTitle: nextUp.contentItemTitle,
                          variantBody: nextUp.variantBody,
                        })}
                      </h2>
                      <p className="section-header__subtitle publishing-up-next__copy">
                        {getBodyPreview(nextUp.variantBody, 170) ??
                          "This post is ready to move next."}
                      </p>
                      <div className="publishing-up-next__meta">
                        <span className="chip">
                          {nextCluster.length} variant{nextCluster.length === 1 ? "" : "s"}
                        </span>
                        <span className="chip">
                          {new Set(nextCluster.map((item) => item.variantPlatform)).size} channel
                          {new Set(nextCluster.map((item) => item.variantPlatform)).size === 1
                            ? ""
                            : "s"}
                        </span>
                        {workspaceIdentityProps ? <WorkspaceActionIdentity {...workspaceIdentityProps} /> : null}
                      </div>
                      <div className="publishing-up-next__actions">
                        <Link className="button--ghost" href={`/content/${nextUp.contentItemId}`}>
                          {isReadOnly ? "Open post" : "Edit post"}
                        </Link>
                        {!isReadOnly ? (
                          <>
                            <form action={reschedulePublication}>
                              <input name="publicationId" type="hidden" value={nextUp.id} />
                              <input name="returnStatus" type="hidden" value="all" />
                              <input
                                name="scheduledFor"
                                type="hidden"
                                value={new Date().toISOString()}
                              />
                              <button className="button" type="submit">
                                Send now
                              </button>
                            </form>
                            <a className="publishing-inline-link" href="#publishing-history">
                              Reschedule
                            </a>
                          </>
                        ) : null}
                      </div>
                    </div>
                    <div className="publishing-up-next__schedule">
                      <p className="section__eyebrow">Scheduled for</p>
                      <PublishingTimezoneToggle
                        scheduledForIso={nextUp.scheduledFor.toISOString()}
                        targetTimezone={targetTimezone}
                      />
                      <div className="publishing-readiness">
                        {nextCluster.map((publication) => (
                          <div className="publishing-readiness__row" key={publication.id}>
                            <div className="publishing-readiness__platform">
                              <span
                                className={`publishing-platform-badge publishing-platform-badge--${publication.variantPlatform}`}
                              >
                                <PublishingPlatformIcon platform={publication.variantPlatform} />
                              </span>
                              <div>
                                <p className="publishing-readiness__platform-label">
                                  {getPlatformLabel(publication.variantPlatform)}
                                </p>
                                <p className="publishing-readiness__account">
                                  {publication.connectionLabel}
                                </p>
                              </div>
                            </div>
                            <span
                              className={`publishing-readiness__status publishing-readiness__status--${getStatusTone(
                                publication.status,
                              )}`}
                            >
                              {getReadinessLabel(publication.status)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </article>
              </section>
            ) : null}

            {attentionItems.length > 0 ? (
              <aside className="panel publishing-alerts">
                <div className="section-header publishing-alerts__header">
                  <div className="section-header__copy">
                    <p className="section-header__eyebrow publishing-alerts__eyebrow">Needs attention</p>
                    <h2 className="section-header__title publishing-alerts__title">
                      {`${attentionItems.length} item${
                        attentionItems.length === 1 ? "" : "s"
                      } blocking delivery`}
                    </h2>
                  </div>
                  <div className="publishing-alerts__actions">
                    {workspaceIdentityProps ? <WorkspaceActionIdentity {...workspaceIdentityProps} /> : null}
                    <a className="publishing-inline-link" href="#publishing-history">
                      Resolve all
                    </a>
                  </div>
                </div>
                <div className="publishing-alerts__list">
                  {attentionItems.slice(0, 2).map((publication) => (
                    <article className="publishing-alert-card" key={publication.id}>
                      <div className="publishing-alert-card__top">
                        <div className="publishing-alert-card__identity">
                          <span
                            className={`publishing-platform-badge publishing-platform-badge--${publication.variantPlatform}`}
                          >
                            <PublishingPlatformIcon platform={publication.variantPlatform} />
                          </span>
                          <div>
                            <p className="publishing-alert-card__title">
                              {publication.status === "failed"
                                ? "Delivery failed"
                                : "Reconnect needed"}
                            </p>
                            <p className="publishing-alert-card__copy">
                              {publication.status === "failed"
                                ? publication.lastErrorMessage ?? "Post did not send."
                                : `${publication.connectionLabel} needs reconnection.`}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`publishing-table-status publishing-table-status--${publication.status}`}
                        >
                          {publication.status === "failed" ? "Failed" : "Reconnect"}
                        </span>
                      </div>
                      <div className="publishing-alert-card__actions">
                        {isReadOnly ? (
                          <Link className="button--ghost" href={getPublicationHistoryOpenHref(publication)}>
                            Open details
                          </Link>
                        ) : (
                          <>
                            {publication.status === "failed" ? (
                              <form action={retryPublicationNow}>
                                <input name="publicationId" type="hidden" value={publication.id} />
                                <input name="returnStatus" type="hidden" value="all" />
                                <button className="button" type="submit">
                                  Retry
                                </button>
                              </form>
                            ) : (
                              <Link
                                className="button"
                                href={`/connections?focusAccountId=${publication.connectedAccountId}`}
                              >
                                Reconnect
                              </Link>
                            )}
                            <form action={cancelPublication}>
                              <input name="publicationId" type="hidden" value={publication.id} />
                              <input name="returnStatus" type="hidden" value="all" />
                              <button className="button--ghost" type="submit">
                                Skip
                              </button>
                            </form>
                          </>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              </aside>
            ) : null}

            <div id="publishing-history">
              <PublishingHistoryTable
                bulkDeleteAction={isReadOnly ? undefined : bulkDeletePublications}
                bulkPauseAction={isReadOnly ? undefined : bulkPausePublications}
                bulkRescheduleAction={isReadOnly ? undefined : bulkReschedulePublications}
                activeTab={activeTab}
                activeSort={activeSort}
                currentPage={currentPage}
                totalPages={totalPages}
                query={query}
                readOnly={isReadOnly}
                rows={historyRows}
                workspaceAccentToken={workspaceIdentityProps?.accentToken ?? null}
                workspaceLogoMediaAssetId={workspaceIdentityProps?.logoMediaAssetId ?? null}
                workspaceName={workspaceName}
                workspaceTimezone={targetTimezone}
                tabs={PUBLISHING_HISTORY_TABS.map((tab) => ({
                  ...tab,
                  count: historyCounts[tab.id],
                }))}
              />
            </div>
          </>
        )}
      </div>
    </main>
  );
}
