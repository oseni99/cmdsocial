import Link from "next/link";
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
import { getInitialPublicationAttemptAt } from "@/lib/publishing/lead-time";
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
import { getQueueWorkspaceState } from "@/lib/publishing/queries";
import { getSingleSearchParam, type RouteSearchParams } from "@/lib/navigation/search-params";
import { requireWorkspaceWriteAccess } from "@/lib/db/workspace";

export const dynamic = "force-dynamic";

type PublishingPageProps = {
  searchParams?: Promise<RouteSearchParams>;
};

type ReadyPublishingState = Extract<
  Awaited<ReturnType<typeof getQueueWorkspaceState>>,
  { status: "ready" }
>;

type PublicationItem = ReadyPublishingState["items"][number];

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
    return (
      publication.lastErrorMessage ??
      publication.latestAttempt?.errorMessage ??
      "This post did not finish sending the first time."
    );
  }

  if (publication.status === "reconnect_needed") {
    return `${publication.connectionLabel} needs to be reconnected before this post can continue.`;
  }

  if (publication.status === "canceled") {
    return (
      publication.recentEvents?.[0]?.reasonMessage ??
      "This post is paused. Reschedule it when you want it back in the queue."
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

function matchesPublishingHistoryTab(
  status: PublicationItem["status"],
  tab: PublishingHistoryTab,
) {
  switch (tab) {
    case "scheduled":
      return status === "scheduled";
    case "sending":
      return status === "publishing";
    case "published":
      return status === "published";
    case "failed":
      return status === "failed" || status === "reconnect_needed";
    case "paused":
      return status === "canceled";
    case "all":
    default:
      return true;
  }
}

function buildPublishingHistoryHref(params: {
  q?: string;
  sort?: PublishingHistorySort;
  status?: PublishingHistoryTab;
}) {
  const searchParams = new URLSearchParams();
  const q = params.q?.trim() ?? "";

  if (params.status && params.status !== "all") {
    searchParams.set("status", params.status);
  }

  if (q) {
    searchParams.set("q", q);
  }

  if (params.sort && params.sort !== "recent") {
    searchParams.set("sort", params.sort);
  }

  const query = searchParams.toString();
  return query ? `/publishing?${query}` : "/publishing";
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

export function getPublishingQueueHealthHint(params: {
  overdueScheduled: number;
  stalePublishing: number;
  activeWorkerCount: number;
  staleWorkerCount: number;
}) {
  if (params.stalePublishing > 0) {
    const postLabel = `${params.stalePublishing} post${params.stalePublishing === 1 ? "" : "s"}`;
    const verb = params.stalePublishing === 1 ? "has" : "have";

    return {
      title: "Sending looks stuck",
      copy:
        params.activeWorkerCount > 0
          ? `${postLabel} ${verb} been sending for too long. Open Publishing History and review the stuck items before they pile up.`
          : `${postLabel} look stuck right now. Review the queue and get delivery moving again before more posts stall.`,
    };
  }

  if (params.overdueScheduled > 0) {
    const postLabel = `${params.overdueScheduled} scheduled post${params.overdueScheduled === 1 ? "" : "s"}`;
    const verb = params.overdueScheduled === 1 ? "is" : "are";

    return {
      title: "Scheduled posts are waiting",
      copy:
        params.activeWorkerCount > 0
          ? `${postLabel} missed ${params.overdueScheduled === 1 ? "its" : "their"} expected send window. Open Publishing History and reschedule or retry the ones that still matter.`
          : `${postLabel} ${verb} overdue right now. Review the queue and get delivery moving again so these posts can go out.`,
    };
  }

  if (params.staleWorkerCount > 0 && params.activeWorkerCount === 0) {
    return {
      title: "Delivery looks paused",
      copy: "Publishing is quiet right now, but new scheduled posts may not move until delivery is active again. Check the queue before the next post is due.",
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
  const scheduledForInput = String(formData.get("scheduledFor") ?? "").trim();

  if (publicationIds.length === 0) {
    redirect(
      buildPublishingPath("error", "Choose at least one post before rescheduling it."),
    );
  }

  if (!scheduledForInput) {
    redirect(
      buildPublishingPath("error", "Choose a new publish time before rescheduling."),
    );
  }

  const scheduledFor = new Date(scheduledForInput);

  if (Number.isNaN(scheduledFor.getTime())) {
    redirect(buildPublishingPath("error", "Enter a valid publish time before rescheduling."));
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
  const historyCounts = PUBLISHING_HISTORY_TABS.reduce<Record<PublishingHistoryTab, number>>(
    (result, tab) => {
      result[tab.id] = publications.filter((publication) =>
        matchesPublishingHistoryTab(publication.status, tab.id),
      ).length;
      return result;
    },
    {
      all: 0,
      scheduled: 0,
      sending: 0,
      published: 0,
      failed: 0,
      paused: 0,
    },
  );
  const normalizedQuery = query.toLowerCase();
  const filteredPublications = publications
    .filter((publication) => {
      if (!matchesPublishingHistoryTab(publication.status, activeTab)) {
        return false;
      }

      if (!normalizedQuery) {
        return true;
      }

      const title = getPublicationDisplayTitle({
        variantTitle: publication.variantTitle,
        contentItemTitle: publication.contentItemTitle,
        variantBody: publication.variantBody,
      });
      const snippet = getBodyPreview(publication.variantBody, 110) ?? "";
      const owner =
        state.status === "ready"
          ? state.workspace.ownerName ?? state.workspace.ownerEmail
          : "Workspace";
      const haystack =
        `${title} ${snippet} ${owner} ${publication.variantPlatform} ${publication.connectionLabel}`.toLowerCase();

      return haystack.includes(normalizedQuery);
    })
    .sort((left, right) => {
      const leftTime = (left.publishedAt ?? left.scheduledFor).getTime();
      const rightTime = (right.publishedAt ?? right.scheduledFor).getTime();

      return activeSort === "oldest" ? leftTime - rightTime : rightTime - leftTime;
    });
  const historyRows = filteredPublications.map((publication) => {
    const secondaryAction = getHistoryRowSecondaryAction(publication);

    return {
      id: publication.id,
      title: getPublicationDisplayTitle({
        variantTitle: publication.variantTitle,
        contentItemTitle: publication.contentItemTitle,
        variantBody: publication.variantBody,
      }),
      snippet: getBodyPreview(publication.variantBody, 110),
      statusDetail: getPublicationHistoryStatusDetail(publication),
      status: publication.status,
      timeIso: (publication.publishedAt ?? publication.scheduledFor).toISOString(),
      owner: state.status === "ready"
        ? state.workspace.ownerName ?? state.workspace.ownerEmail
        : "Workspace",
      platforms: [publication.variantPlatform],
      openHref: getPublicationHistoryOpenHref(publication),
      secondaryHref: isReadOnly ? null : (secondaryAction?.href ?? null),
      secondaryLabel: isReadOnly ? null : (secondaryAction?.label ?? null),
    };
  });
  const headerSubtitle =
    nextUp && state.status === "ready"
      ? `Next post goes live ${formatFutureOffset(nextUp.scheduledFor, now)} on ${formatDate(
          nextUp.scheduledFor,
        )}.`
      : "Nothing is queued right now. Your next scheduled post will appear here once it is ready.";
  const queueHealthHint =
    workerHealth && workerHeartbeat
      ? getPublishingQueueHealthHint({
          overdueScheduled: workerHealth.overdueScheduled,
          stalePublishing: workerHealth.stalePublishing,
          activeWorkerCount: workerHeartbeat.activeWorkerCount,
          staleWorkerCount: workerHeartbeat.staleWorkerCount,
        })
      : null;
  const targetTimezone = session?.timezone ?? "America/Chicago";
  const readOnlyHeroPrimaryAction = attentionCount > 0
    ? { href: "/notifications", label: "Review open issues" }
    : { href: "/content", label: "Browse content" };
  const readOnlyHeroSecondaryAction = { href: "/dashboard", label: "Back to dashboard" };
  const workspaceName =
    state.status === "ready" ? getWorkspaceDisplayName(state.workspace.name) : "this workspace";

  return (
    <main>
      <div className="shell workspace-page publishing-dashboard">
        <section className="product-hero publishing-mission-control">
          <div className="product-hero__content publishing-mission-control__content">
            <div className="product-hero__copy publishing-mission-control__copy">
              <div className="publishing-mission-control__pills">
                <span className="soft-pill soft-pill--active">• Publishing</span>
                <span className="soft-pill">{workspaceName}</span>
              </div>
              <div className="publishing-mission-control__title-wrap">
                <h1 className="product-title publishing-mission-control__title">
                  {getPublishingTitle(attentionCount)}
                </h1>
                <p className="product-subtitle publishing-mission-control__copy-text">{headerSubtitle}</p>
              </div>
              <div className="product-actions publishing-mission-control__actions">
                {isReadOnly ? (
                  <>
                    <Link className="button" href={readOnlyHeroPrimaryAction.href}>
                      {readOnlyHeroPrimaryAction.label}
                    </Link>
                    <Link className="button--ghost" href={readOnlyHeroSecondaryAction.href}>
                      {readOnlyHeroSecondaryAction.label}
                    </Link>
                  </>
                ) : nextUp ? (
                  <form action={reschedulePublication}>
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
            </div>
            <div className="product-hero__metrics publishing-mission-control__metrics">
              <article className="metric-card publishing-summary-card">
                <div className="metric-card__top publishing-summary-card__top">
                  <p className="metric-card__label publishing-summary-card__label">Up next</p>
                  <span className="publishing-summary-card__dot publishing-summary-card__dot--green" />
                </div>
                <p className="metric-card__value publishing-summary-card__value">{nextUp ? 1 : 0}</p>
                <p className="metric-card__subtext publishing-summary-card__subtext">
                  {nextUp ? formatFutureOffset(nextUp.scheduledFor, now) : "No post queued"}
                </p>
              </article>
              <article className="metric-card publishing-summary-card">
                <div className="metric-card__top publishing-summary-card__top">
                  <p className="metric-card__label publishing-summary-card__label">Scheduled</p>
                  <span className="publishing-summary-card__dot publishing-summary-card__dot--neutral" />
                </div>
                <p className="metric-card__value publishing-summary-card__value">
                  {state.status === "ready" ? state.summary.scheduled : 0}
                </p>
                <p className="metric-card__subtext publishing-summary-card__subtext">
                  Queued in {workspaceName}
                </p>
              </article>
              <article className="metric-card publishing-summary-card">
                <div className="metric-card__top publishing-summary-card__top">
                  <p className="metric-card__label publishing-summary-card__label">Published today</p>
                  <span className="publishing-summary-card__dot publishing-summary-card__dot--green" />
                </div>
                <p className="metric-card__value publishing-summary-card__value">{publishedToday}</p>
                <p className="metric-card__subtext publishing-summary-card__subtext">Posts already out today</p>
              </article>
              <article
                className={`metric-card publishing-summary-card ${
                  attentionCount > 0 ? "publishing-summary-card--alert" : ""
                }`}
              >
                <div className="metric-card__top publishing-summary-card__top">
                  <p className="metric-card__label publishing-summary-card__label">Needs attention</p>
                  <span
                    className={`publishing-summary-card__dot ${
                      attentionCount > 0
                        ? "publishing-summary-card__dot--red"
                        : "publishing-summary-card__dot--neutral"
                    }`}
                  />
                </div>
                <p className="metric-card__value publishing-summary-card__value">{attentionCount}</p>
                <p className="metric-card__subtext publishing-summary-card__subtext">
                  {attentionCount > 0 ? "Blocking items to clear" : "Nothing blocking delivery"}
                </p>
              </article>
            </div>
          </div>
        </section>

        {message ? (
          <section
            className={`panel feedback-banner ${
              feedback === "error" ? "feedback-banner--error" : "feedback-banner--success"
            }`}
          >
            <p className="feedback-banner__title">
              {feedback === "error" ? "Publishing needs attention" : "Publishing updated"}
            </p>
            <p className="feedback-banner__copy">{message}</p>
          </section>
        ) : null}

        {queueHealthHint ? (
          <section className="panel feedback-banner feedback-banner--error">
            <p className="feedback-banner__title">{queueHealthHint.title}</p>
            <p className="feedback-banner__copy">{queueHealthHint.copy}</p>
          </section>
        ) : null}

        {isReadOnly ? (
          <section className="panel feedback-banner">
            <p className="feedback-banner__title">Viewer access</p>
            <p className="feedback-banner__copy">
              You can review publishing status and history in {workspaceName}, but only admins and
              members can send, retry, reschedule, pause, or delete queued posts.
            </p>
          </section>
        ) : null}

        {state.status !== "ready" ? (
          <section className="panel section trust-surface">
            <div className="empty-state">
              <h2 className="section__title form-card__title">Publishing queue unavailable</h2>
              <p className="table__copy">{state.message}</p>
            </div>
          </section>
        ) : publications.length === 0 ? (
          <section className="panel section trust-surface">
            <div className="empty-state">
              <p className="section__eyebrow">
                {firstRunGuidance?.eyebrow ?? "First publish"}
              </p>
              <h2 className="section__title form-card__title">
                {firstRunGuidance?.title ?? "Nothing is in the queue yet"}
              </h2>
              <p className="table__copy">
                {isReadOnly
                  ? `Nothing is in the publishing queue for ${workspaceName} yet. You can still review saved posts and any follow-up alerts from the team.`
                  : firstRunGuidance?.copy ??
                  "Schedule a post from Content to start building your publishing queue."}
              </p>
              {isReadOnly ? (
                <div className="content-card__actions" style={{ marginTop: "1rem" }}>
                  <Link className="button" href="/content">
                    Browse content
                  </Link>
                  <Link className="button--ghost" href="/notifications">
                    Open notifications
                  </Link>
                </div>
              ) : (
                <div className="content-card__actions" style={{ marginTop: "1rem" }}>
                  <Link
                    className="button"
                    href={firstRunGuidance?.primaryAction.href ?? "/content"}
                  >
                    {firstRunGuidance?.primaryAction.label ?? "Create or schedule a post"}
                  </Link>
                  {firstRunGuidance?.secondaryAction ? (
                    <Link className="button--ghost" href={firstRunGuidance.secondaryAction.href}>
                      {firstRunGuidance.secondaryAction.label}
                    </Link>
                  ) : null}
                </div>
              )}
            </div>
          </section>
        ) : (
          <>
            <section className="publishing-action-grid">
              <article className="panel publishing-up-next">
                {nextUp ? (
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
                        <span className="chip">Workspace: {workspaceName}</span>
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
                ) : (
                  <div className="publishing-up-next__empty">
                    <p className="section-header__eyebrow">Up next</p>
                    <h2 className="section-header__title publishing-up-next__title">
                      Nothing is queued yet
                    </h2>
                    <p className="section-header__subtitle publishing-up-next__copy">
                      Your next queued post for {workspaceName} will appear here as soon as one is scheduled.
                    </p>
                    {isReadOnly ? (
                      <Link className="button publishing-up-next__empty-action" href="/content">
                        Browse content
                      </Link>
                    ) : (
                      <Link className="button publishing-up-next__empty-action" href="/content">
                        Create a post
                      </Link>
                    )}
                  </div>
                )}
              </article>

              <aside
                className={`panel publishing-alerts ${
                  attentionItems.length === 0 ? "publishing-alerts--calm" : ""
                }`}
              >
                <div className="section-header publishing-alerts__header">
                  <div className="section-header__copy">
                    <p className="section-header__eyebrow publishing-alerts__eyebrow">Needs attention</p>
                    <h2 className="section-header__title publishing-alerts__title">
                      {attentionItems.length === 0
                        ? "All clear"
                        : `${attentionItems.length} item${
                            attentionItems.length === 1 ? "" : "s"
                          } are blocking delivery`}
                    </h2>
                  </div>
                  {attentionItems.length > 0 ? (
                    <a className="publishing-inline-link" href="#publishing-history">
                      Resolve all
                    </a>
                  ) : null}
                </div>
                <div className="publishing-alerts__list">
                  {attentionItems.length === 0 ? (
                    <article className="publishing-alerts__empty">
                      <span className="publishing-alerts__empty-icon">
                        <PublishingCheckIcon />
                      </span>
                      <p className="publishing-alert-card__title">All clear</p>
                      <p className="publishing-alert-card__copy">
                        No items are blocking delivery for {workspaceName} right now.
                      </p>
                    </article>
                  ) : (
                    attentionItems.slice(0, 2).map((publication) => (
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
                                  ? "Delivery needs another try"
                                  : "Account needs a reconnect"}
                              </p>
                              <p className="publishing-alert-card__copy">
                                {publication.status === "failed"
                                  ? publication.lastErrorMessage ??
                                    `This post in ${workspaceName} did not finish sending the first time.`
                                  : `${publication.connectionLabel} needs to be reconnected before this post in ${workspaceName} can continue.`}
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
                    ))
                  )}
                </div>
              </aside>
            </section>

            <div id="publishing-history">
              <PublishingHistoryTable
                bulkDeleteAction={isReadOnly ? undefined : bulkDeletePublications}
                bulkPauseAction={isReadOnly ? undefined : bulkPausePublications}
                bulkRescheduleAction={isReadOnly ? undefined : bulkReschedulePublications}
                activeTab={activeTab}
                activeSort={activeSort}
                query={query}
                readOnly={isReadOnly}
                rows={historyRows}
                workspaceName={workspaceName}
                tabs={PUBLISHING_HISTORY_TABS.map((tab) => ({
                  ...tab,
                  count: historyCounts[tab.id],
                  href: buildPublishingHistoryHref({
                    q: query,
                    sort: activeSort,
                    status: tab.id,
                  }),
                }))}
                sortHref={buildPublishingHistoryHref({
                  q: query,
                  status: activeTab,
                  sort: activeSort === "recent" ? "oldest" : "recent",
                })}
              />
            </div>
          </>
        )}
      </div>
    </main>
  );
}
