import { desc, eq, inArray, sql } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { getStaleThreshold } from "@/lib/publishing/claim-eligibility";
import {
  connectedAccounts,
  contentItems,
  publicationEvents,
  publications,
  publishAttempts,
  providerAuthorizations,
  variants,
  workerHeartbeats,
} from "@/lib/db/schema";

const MIN_HEARTBEAT_ACTIVE_WINDOW_MS = 15_000;
const HEARTBEAT_ACTIVE_MULTIPLIER = 3;

// ---------------------------------------------------------------------------
// Health category — pure classification aligned with claim eligibility
// ---------------------------------------------------------------------------

export type PublicationHealthCategory =
  | "claimable_now"
  | "cooling_down"
  | "active_delivery"
  | "stale_delivery"
  | "reconnect_needed"
  | "failed"
  | "other";

export type PublicationHealthInput = {
  status: string;
  scheduledFor: Date;
  nextRetryAt: Date | null;
  processingStartedAt: Date | null;
  now: Date;
  staleThreshold: Date;
};

export function categorizePublicationHealth(
  input: PublicationHealthInput,
): PublicationHealthCategory {
  if (input.status === "failed") return "failed";
  if (input.status === "reconnect_needed") return "reconnect_needed";

  if (input.status === "publishing") {
    if (
      input.processingStartedAt !== null &&
      input.processingStartedAt <= input.staleThreshold
    ) {
      return "stale_delivery";
    }
    return "active_delivery";
  }

  if (input.status === "scheduled") {
    if (input.nextRetryAt !== null && input.nextRetryAt > input.now) {
      return "cooling_down";
    }
    if (input.nextRetryAt !== null && input.nextRetryAt <= input.now) {
      return "claimable_now";
    }
    if (input.scheduledFor <= input.now) {
      return "claimable_now";
    }
  }

  return "other";
}

// ---------------------------------------------------------------------------
// Health summary type
// ---------------------------------------------------------------------------

export type QueueWorkerHealthSummary = {
  claimableNow: number;
  coolingDown: number;
  activeDelivery: number;
  staleDelivery: number;
  reconnectNeeded: number;
  failed: number;
};

export type QueueWorkerHeartbeatStatus = {
  activeWorkerCount: number;
  staleWorkerCount: number;
  lastSeenAt: Date | null;
  latestWorkerId: string | null;
  latestWorkerConfig: {
    limit: number;
    concurrency: number;
    pollIntervalMs: number;
  } | null;
};

export async function getQueuePublications(workspaceId: number) {
  const db = getDb();

  const publicationRows = await db
    .select({
      id: publications.id,
      status: publications.status,
      scheduledFor: publications.scheduledFor,
      scheduledTimezone: publications.scheduledTimezone,
      nextRetryAt: publications.nextRetryAt,
      lastAttemptedAt: publications.lastAttemptedAt,
      publishedAt: publications.publishedAt,
      retryCount: publications.retryCount,
      externalPostId: publications.externalPostId,
      lastErrorCode: publications.lastErrorCode,
      lastErrorMessage: publications.lastErrorMessage,
      variantTitle: publications.titleSnapshot,
      variantBody: publications.bodySnapshot,
      variantPlatform: variants.platform,
      contentItemId: contentItems.id,
      contentItemTitle: contentItems.title,
      connectedAccountId: connectedAccounts.id,
      connectionLabel: connectedAccounts.userLabel,
      connectionStatus: connectedAccounts.status,
      authorizationStatus: providerAuthorizations.status,
    })
    .from(publications)
    .innerJoin(variants, eq(variants.id, publications.variantId))
    .innerJoin(contentItems, eq(contentItems.id, variants.contentItemId))
    .innerJoin(connectedAccounts, eq(connectedAccounts.id, publications.connectedAccountId))
    .innerJoin(
      providerAuthorizations,
      eq(providerAuthorizations.id, connectedAccounts.providerAuthorizationId),
    )
    .where(eq(connectedAccounts.workspaceId, workspaceId))
    .orderBy(desc(publications.createdAt));

  const publicationIds = publicationRows.map((row) => row.id);

  const attemptRows = publicationIds.length
    ? await db
        .select({
          publicationId: publishAttempts.publicationId,
          attemptNumber: publishAttempts.attemptNumber,
          result: publishAttempts.result,
          workerId: publishAttempts.workerId,
          errorCode: publishAttempts.errorCode,
          errorMessage: publishAttempts.errorMessage,
          platformResponse: publishAttempts.platformResponse,
          startedAt: publishAttempts.startedAt,
          finishedAt: publishAttempts.finishedAt,
        })
        .from(publishAttempts)
        .where(inArray(publishAttempts.publicationId, publicationIds))
        .orderBy(desc(publishAttempts.startedAt))
    : [];

  const latestAttempts = new Map<number, (typeof attemptRows)[number]>();
  const attemptCounts = new Map<number, number>();

  for (const attempt of attemptRows) {
    attemptCounts.set(
      attempt.publicationId,
      (attemptCounts.get(attempt.publicationId) ?? 0) + 1,
    );

    if (!latestAttempts.has(attempt.publicationId)) {
      latestAttempts.set(attempt.publicationId, attempt);
    }
  }

  const publicationEventRows = publicationIds.length
    ? await db
        .select({
          publicationId: publicationEvents.publicationId,
          fromStatus: publicationEvents.fromStatus,
          toStatus: publicationEvents.toStatus,
          reasonCode: publicationEvents.reasonCode,
          reasonMessage: publicationEvents.reasonMessage,
          actorType: publicationEvents.actorType,
          actorId: publicationEvents.actorId,
          metadata: publicationEvents.metadata,
          createdAt: publicationEvents.createdAt,
        })
        .from(publicationEvents)
        .where(inArray(publicationEvents.publicationId, publicationIds))
        .orderBy(desc(publicationEvents.createdAt), desc(publicationEvents.id))
    : [];

  const recentEvents = new Map<number, Array<(typeof publicationEventRows)[number]>>();

  for (const event of publicationEventRows) {
    const events = recentEvents.get(event.publicationId) ?? [];

    if (events.length < 8) {
      events.push(event);
      recentEvents.set(event.publicationId, events);
    }
  }

  return publicationRows.map((row) => ({
    ...row,
    latestAttempt: latestAttempts.get(row.id) ?? null,
    attemptCount: attemptCounts.get(row.id) ?? 0,
    recentEvents: recentEvents.get(row.id) ?? [],
  }));
}

export async function getQueueWorkerHealthSummary(
  workspaceId: number,
): Promise<QueueWorkerHealthSummary> {
  const db = getDb();
  const now = new Date();
  const staleThreshold = getStaleThreshold(now);
  const nowIso = now.toISOString();
  const staleThresholdIso = staleThreshold.toISOString();

  const rows = await db
    .select({
      claimableNow: sql<number>`
        cast(
          coalesce(
            sum(
              case
                when ${publications.status} = 'scheduled'
                  and coalesce(${publications.nextRetryAt}, ${publications.scheduledFor}) <= ${nowIso}::timestamptz
                then 1
                else 0
              end
            ),
            0
          ) as int
        )
      `.mapWith(Number),
      coolingDown: sql<number>`
        cast(
          coalesce(
            sum(
              case
                when ${publications.status} = 'scheduled'
                  and ${publications.nextRetryAt} is not null
                  and ${publications.nextRetryAt} > ${nowIso}::timestamptz
                then 1
                else 0
              end
            ),
            0
          ) as int
        )
      `.mapWith(Number),
      activeDelivery: sql<number>`
        cast(
          coalesce(
            sum(
              case
                when ${publications.status} = 'publishing'
                  and (${publications.processingStartedAt} is null
                    or ${publications.processingStartedAt} > ${staleThresholdIso}::timestamptz)
                then 1
                else 0
              end
            ),
            0
          ) as int
        )
      `.mapWith(Number),
      staleDelivery: sql<number>`
        cast(
          coalesce(
            sum(
              case
                when ${publications.status} = 'publishing'
                  and ${publications.processingStartedAt} is not null
                  and ${publications.processingStartedAt} <= ${staleThresholdIso}::timestamptz
                then 1
                else 0
              end
            ),
            0
          ) as int
        )
      `.mapWith(Number),
      reconnectNeeded: sql<number>`
        cast(
          coalesce(
            sum(case when ${publications.status} = 'reconnect_needed' then 1 else 0 end),
            0
          ) as int
        )
      `.mapWith(Number),
      failed: sql<number>`
        cast(
          coalesce(
            sum(case when ${publications.status} = 'failed' then 1 else 0 end),
            0
          ) as int
        )
      `.mapWith(Number),
    })
    .from(publications)
    .innerJoin(connectedAccounts, eq(connectedAccounts.id, publications.connectedAccountId))
    .where(eq(connectedAccounts.workspaceId, workspaceId));

  return (
    rows[0] ?? {
      claimableNow: 0,
      coolingDown: 0,
      activeDelivery: 0,
      staleDelivery: 0,
      reconnectNeeded: 0,
      failed: 0,
    }
  );
}

export async function getQueueWorkerHeartbeatStatus(): Promise<QueueWorkerHeartbeatStatus> {
  const db = getDb();
  const rows = await db
    .select({
      workerId: workerHeartbeats.workerId,
      lastSeenAt: workerHeartbeats.lastSeenAt,
      stoppedAt: workerHeartbeats.stoppedAt,
      limit: workerHeartbeats.limit,
      concurrency: workerHeartbeats.concurrency,
      pollIntervalMs: workerHeartbeats.pollIntervalMs,
    })
    .from(workerHeartbeats)
    .orderBy(desc(workerHeartbeats.lastSeenAt))
    .limit(20);

  const now = Date.now();
  let activeWorkerCount = 0;
  let staleWorkerCount = 0;

  for (const row of rows) {
    if (row.stoppedAt) {
      continue;
    }

    const activeWindowMs = Math.max(
      row.pollIntervalMs * HEARTBEAT_ACTIVE_MULTIPLIER,
      MIN_HEARTBEAT_ACTIVE_WINDOW_MS,
    );
    const isActive = now - row.lastSeenAt.getTime() <= activeWindowMs;

    if (isActive) {
      activeWorkerCount += 1;
    } else {
      staleWorkerCount += 1;
    }
  }

  const freshestRow = rows[0] ?? null;

  return {
    activeWorkerCount,
    staleWorkerCount,
    lastSeenAt: freshestRow?.lastSeenAt ?? null,
    latestWorkerId: freshestRow?.workerId ?? null,
    latestWorkerConfig: freshestRow
      ? {
          limit: freshestRow.limit,
          concurrency: freshestRow.concurrency,
          pollIntervalMs: freshestRow.pollIntervalMs,
        }
      : null,
  };
}
