import {
  and,
  asc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
} from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import {
  getPreparationLeadThreshold,
  isEligibleForEarlyPreparation,
} from "@/lib/publishing/early-preparation-policy";
import { appendPublicationEvent } from "@/lib/publishing/publication-events";
import {
  publicationMedia,
  publications,
  variants,
} from "@/lib/db/schema";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const STALE_CLAIM_MINUTES = 15;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ClaimReason =
  | "due_for_publish"
  | "retry_due"
  | "eligible_for_early_preparation"
  | "stale_publishing_reclaim";

export type SkipReason =
  | "not_due"
  | "already_claimed_account"
  | "cooled_down_account"
  | "active_publishing_block";

export type ClaimDecision =
  | { action: "claim"; publicationId: number; connectedAccountId: number; reason: ClaimReason }
  | { action: "skip"; publicationId: number; reason: SkipReason };

export type ClaimedPublication = {
  publicationId: number;
  reason: ClaimReason;
};

export type ClaimCandidate = {
  id: number;
  connectedAccountId: number;
  status: "scheduled" | "publishing";
  scheduledFor: Date;
  nextRetryAt: Date | null;
  preparedAt: Date | null;
  variantPlatform: string;
  hasVideo: boolean;
};

export type ClaimEvaluationContext = {
  cooledDownAccountIds: Set<number>;
  blockedAccountIds: Set<number>;
  now: Date;
};

// ---------------------------------------------------------------------------
// Pure decision logic
// ---------------------------------------------------------------------------

export function getStaleThreshold(now: Date): Date {
  return new Date(now.getTime() - STALE_CLAIM_MINUTES * 60 * 1000);
}

function determineClaimReason(
  candidate: ClaimCandidate,
  now: Date,
): ClaimReason | null {
  if (candidate.status === "publishing") {
    return "stale_publishing_reclaim";
  }

  if (candidate.nextRetryAt && candidate.nextRetryAt <= now) {
    return "retry_due";
  }

  if (!candidate.nextRetryAt && candidate.scheduledFor <= now) {
    return "due_for_publish";
  }

  if (
    candidate.status === "scheduled" &&
    isEligibleForEarlyPreparation({
      scheduledFor: candidate.scheduledFor,
      preparedAt: candidate.preparedAt,
      platform: candidate.variantPlatform,
      hasVideo: candidate.hasVideo,
      now,
    })
  ) {
    return "eligible_for_early_preparation";
  }

  return null;
}

export function evaluateClaimCandidates(
  candidates: ClaimCandidate[],
  context: ClaimEvaluationContext,
): ClaimDecision[] {
  const claimedAccountIds = new Set<number>();
  const decisions: ClaimDecision[] = [];

  for (const candidate of candidates) {
    const reason = determineClaimReason(candidate, context.now);

    if (reason === null) {
      decisions.push({ action: "skip", publicationId: candidate.id, reason: "not_due" });
      continue;
    }

    if (claimedAccountIds.has(candidate.connectedAccountId)) {
      decisions.push({ action: "skip", publicationId: candidate.id, reason: "already_claimed_account" });
      continue;
    }

    if (
      candidate.status === "scheduled" &&
      context.cooledDownAccountIds.has(candidate.connectedAccountId)
    ) {
      decisions.push({ action: "skip", publicationId: candidate.id, reason: "cooled_down_account" });
      continue;
    }

    if (context.blockedAccountIds.has(candidate.connectedAccountId)) {
      decisions.push({ action: "skip", publicationId: candidate.id, reason: "active_publishing_block" });
      continue;
    }

    claimedAccountIds.add(candidate.connectedAccountId);
    decisions.push({
      action: "claim",
      publicationId: candidate.id,
      connectedAccountId: candidate.connectedAccountId,
      reason,
    });
  }

  return decisions;
}

// ---------------------------------------------------------------------------
// DB-heavy claiming
// ---------------------------------------------------------------------------

export async function claimDuePublications(
  limit: number,
  workerId: string,
): Promise<ClaimedPublication[]> {
  const db = getDb();
  const now = new Date();
  const staleThreshold = getStaleThreshold(now);
  const preparationLeadThreshold = getPreparationLeadThreshold(now);

  const dueRows = await db
    .select({
      id: publications.id,
    })
    .from(publications)
    .where(
      or(
        and(
          eq(publications.status, "scheduled"),
          isNull(publications.processingStartedAt),
          or(
            and(isNull(publications.nextRetryAt), lte(publications.scheduledFor, preparationLeadThreshold)),
            and(isNotNull(publications.nextRetryAt), lte(publications.nextRetryAt, now)),
          ),
        ),
        and(eq(publications.status, "publishing"), lte(publications.processingStartedAt, staleThreshold)),
      ),
    )
    .orderBy(asc(publications.nextRetryAt), asc(publications.scheduledFor))
    .limit(limit);

  if (dueRows.length === 0) {
    return [];
  }

  const dueIds = dueRows.map((row) => row.id);

  const duePublicationRows = await db
    .select({
      id: publications.id,
      connectedAccountId: publications.connectedAccountId,
      status: publications.status,
      scheduledFor: publications.scheduledFor,
      nextRetryAt: publications.nextRetryAt,
      preparedAt: publications.preparedAt,
      variantPlatform: variants.platform,
    })
    .from(publications)
    .innerJoin(variants, eq(variants.id, publications.variantId))
    .where(inArray(publications.id, dueIds));

  const duePublicationMediaRows = await db
    .select({
      publicationId: publicationMedia.publicationId,
      kind: publicationMedia.kind,
    })
    .from(publicationMedia)
    .where(inArray(publicationMedia.publicationId, dueIds));

  const dueRowsById = new Map(duePublicationRows.map((row) => [row.id, row]));
  const publicationsWithVideo = new Set(
    duePublicationMediaRows
      .filter((row) => row.kind === "video")
      .map((row) => row.publicationId),
  );
  const dueConnectedAccountIds = [...new Set(duePublicationRows.map((row) => row.connectedAccountId))];

  const cooledDownAccountRows =
    dueConnectedAccountIds.length > 0
      ? await db
          .select({
            connectedAccountId: publications.connectedAccountId,
          })
          .from(publications)
          .where(
            and(
              inArray(publications.connectedAccountId, dueConnectedAccountIds),
              eq(publications.status, "scheduled"),
              isNotNull(publications.nextRetryAt),
              gt(publications.nextRetryAt, now),
            ),
          )
      : [];

  const cooledDownAccountIds = new Set(
    cooledDownAccountRows.map((row) => row.connectedAccountId),
  );

  const activePublishingRows =
    dueConnectedAccountIds.length > 0
      ? await db
          .select({
            id: publications.id,
            connectedAccountId: publications.connectedAccountId,
          })
          .from(publications)
          .where(
            and(
              inArray(publications.connectedAccountId, dueConnectedAccountIds),
              eq(publications.status, "publishing"),
              isNotNull(publications.processingStartedAt),
              gte(publications.processingStartedAt, staleThreshold),
            ),
          )
      : [];

  const blockedAccountIds = new Set(
    activePublishingRows
      .filter((row) => !dueIds.includes(row.id))
      .map((row) => row.connectedAccountId),
  );

  const candidates: ClaimCandidate[] = [];

  for (const row of dueRows) {
    const pub = dueRowsById.get(row.id);
    if (!pub) continue;

    candidates.push({
      id: pub.id,
      connectedAccountId: pub.connectedAccountId,
      status: pub.status as "scheduled" | "publishing",
      scheduledFor: pub.scheduledFor,
      nextRetryAt: pub.nextRetryAt,
      preparedAt: pub.preparedAt,
      variantPlatform: pub.variantPlatform,
      hasVideo: publicationsWithVideo.has(pub.id),
    });
  }

  const decisions = evaluateClaimCandidates(candidates, {
    cooledDownAccountIds: cooledDownAccountIds,
    blockedAccountIds,
    now,
  });

  const claimedPublications: ClaimedPublication[] = [];

  for (const decision of decisions) {
    if (decision.action !== "claim") {
      continue;
    }

    const duePublication = dueRowsById.get(decision.publicationId)!;

    const claimed = await db
      .update(publications)
      .set({
        status: "publishing",
        processingStartedAt: now,
        processingWorkerId: workerId,
        updatedAt: now,
      })
      .where(
        and(
          eq(publications.id, decision.publicationId),
          or(
            and(
              eq(publications.status, "scheduled"),
              isNull(publications.processingStartedAt),
              eq(publications.id, decision.publicationId),
            ),
            and(
              eq(publications.status, "publishing"),
              lte(publications.processingStartedAt, staleThreshold),
              eq(publications.id, decision.publicationId),
            ),
          ),
        ),
      )
      .returning({ id: publications.id });

    if (claimed[0]) {
      claimedPublications.push({
        publicationId: claimed[0].id,
        reason: decision.reason,
      });

      await appendPublicationEvent({
        publicationId: claimed[0].id,
        fromStatus: duePublication.status as
          | "scheduled"
          | "publishing"
          | "published"
          | "failed"
          | "reconnect_needed"
          | "canceled",
        toStatus: "publishing",
        reasonCode:
          duePublication.status === "publishing"
            ? "worker_reclaimed_stale_publication"
            : "worker_claimed_publication",
        reasonMessage:
          duePublication.status === "publishing"
            ? "The worker reclaimed a stale in-flight publication."
            : "The worker claimed the scheduled publication for processing.",
        actorType: "worker",
        actorId: workerId,
      });
    }
  }

  return claimedPublications;
}
