import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
} from "drizzle-orm";
import { createHash } from "node:crypto";

import { getDb } from "@/lib/db/client";
import { normalizeVariantSettings } from "@/lib/content/variant-settings";
import {
  PermanentPublishError,
  ReconnectRequiredError,
  RetryablePublishError,
} from "@/lib/publishing/errors";
import { getPublicationValidationIssues } from "@/lib/content/variant-validation";
import { getPublicationSlaDecision } from "@/lib/publishing/lead-time";
import { appendPublicationEvent } from "@/lib/publishing/publication-events";
import { getPublishingAdapter } from "@/lib/publishing/platforms";
import type { PublishablePublication } from "@/lib/publishing/platforms/types";
import {
  connectedAccounts,
  contentItems,
  publicationMedia,
  publications,
  publishAttempts,
  providerAuthorizations,
  variants,
} from "@/lib/db/schema";
import type { PublishResult } from "@/lib/publishing/platforms/types";

const MAX_RETRY_COUNT = 3;
const RETRY_DELAYS_MINUTES = [5, 15, 60];
const RATE_LIMIT_RETRY_DELAYS_MINUTES = [15, 30, 60];
const STALE_CLAIM_MINUTES = 15;
const DEFAULT_PROCESS_CONCURRENCY = 3;
const PUBLISH_RECEIPT_FLAG = "cmdSocialPublishReceipt";
const PUBLISH_STARTED_FLAG = "cmdSocialPublishStarted";
const MEDIA_PREPARATION_LEAD_MS = 5 * 60 * 1000;

export type PublicationProcessResult = {
  publicationId: number;
  result:
    | "published"
    | "retry_scheduled"
    | "failed"
    | "reconnect_needed"
    | "skipped";
  message: string;
};

export type QueueRunSummary = {
  workerId: string;
  claimed: number;
  published: number;
  retryScheduled: number;
  failed: number;
  reconnectNeeded: number;
  skipped: number;
  results: PublicationProcessResult[];
};

function buildWorkerId() {
  return `queue-worker-${Date.now()}`;
}

function normalizeConcurrency(concurrency: number | undefined) {
  if (!Number.isFinite(concurrency) || (concurrency ?? 0) <= 0) {
    return DEFAULT_PROCESS_CONCURRENCY;
  }

  return Math.floor(concurrency!);
}

function isRateLimitedRetryCode(code: string | null | undefined) {
  return typeof code === "string" && code.endsWith("_rate_limited");
}

function getRetryDelayMs(retryCount: number, errorCode?: string | null) {
  const retryDelays = isRateLimitedRetryCode(errorCode)
    ? RATE_LIMIT_RETRY_DELAYS_MINUTES
    : RETRY_DELAYS_MINUTES;
  const delayMinutes = retryDelays[Math.min(retryCount, retryDelays.length - 1)];
  return delayMinutes * 60 * 1000;
}

export function getNextAttemptNumber(params: {
  retryCount: number;
  latestAttemptNumber: number | null;
}) {
  return Math.max(params.retryCount, params.latestAttemptNumber ?? 0) + 1;
}

async function claimDuePublicationIds(limit: number, workerId: string) {
  const db = getDb();
  const now = new Date();
  const staleThreshold = new Date(now.getTime() - STALE_CLAIM_MINUTES * 60 * 1000);
  const preparationLeadThreshold = new Date(now.getTime() + MEDIA_PREPARATION_LEAD_MS);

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

  const claimedIds: number[] = [];
  const claimedConnectedAccountIds = new Set<number>();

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
    .where(inArray(publications.id, dueRows.map((row) => row.id)));

  const duePublicationMediaRows = await db
    .select({
      publicationId: publicationMedia.publicationId,
      kind: publicationMedia.kind,
    })
    .from(publicationMedia)
    .where(inArray(publicationMedia.publicationId, dueRows.map((row) => row.id)));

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

  const cooledDownConnectedAccountIds = new Set(
    cooledDownAccountRows.map((row) => row.connectedAccountId),
  );

  for (const row of dueRows) {
    const duePublication = dueRowsById.get(row.id);

    if (!duePublication) {
      continue;
    }

    const isDueForPublish =
      (duePublication.nextRetryAt && duePublication.nextRetryAt <= now)
      || (!duePublication.nextRetryAt && duePublication.scheduledFor <= now);
    const isEligibleForEarlyPreparation =
      duePublication.status === "scheduled"
      && duePublication.preparedAt === null
      && (
        duePublication.variantPlatform === "instagram"
        || duePublication.variantPlatform === "threads"
        || duePublication.variantPlatform === "facebook"
      )
      && publicationsWithVideo.has(duePublication.id)
      && duePublication.scheduledFor > now
      && duePublication.scheduledFor <= preparationLeadThreshold;

    if (!isDueForPublish && !isEligibleForEarlyPreparation) {
      continue;
    }

    if (claimedConnectedAccountIds.has(duePublication.connectedAccountId)) {
      continue;
    }

    if (
      duePublication.status === "scheduled" &&
      cooledDownConnectedAccountIds.has(duePublication.connectedAccountId)
    ) {
      continue;
    }

    const activePublicationRows = await db
      .select({
        id: publications.id,
      })
      .from(publications)
      .where(
        and(
          eq(publications.connectedAccountId, duePublication.connectedAccountId),
          eq(publications.status, "publishing"),
          isNotNull(publications.processingStartedAt),
          gte(publications.processingStartedAt, staleThreshold),
        ),
      )
      .limit(1);

    if (activePublicationRows[0] && activePublicationRows[0].id !== row.id) {
      continue;
    }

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
          eq(publications.id, row.id),
          or(
            and(
              eq(publications.status, "scheduled"),
              isNull(publications.processingStartedAt),
              eq(publications.id, row.id),
            ),
            and(
              eq(publications.status, "publishing"),
              lte(publications.processingStartedAt, staleThreshold),
              eq(publications.id, row.id),
            ),
          ),
        )
      )
      .returning({ id: publications.id });

    if (claimed[0]) {
      claimedIds.push(claimed[0].id);
      claimedConnectedAccountIds.add(duePublication.connectedAccountId);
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

  return claimedIds;
}

async function loadClaimedPublication(publicationId: number) {
  const db = getDb();

  const rows = await db
    .select({
      publicationId: publications.id,
      publicationPreparation: publications.publicationPreparation,
      preparedAt: publications.preparedAt,
      scheduledFor: publications.scheduledFor,
      nextRetryAt: publications.nextRetryAt,
      retryCount: publications.retryCount,
      variantId: variants.id,
      variantTitle: publications.titleSnapshot,
      variantBody: publications.bodySnapshot,
      variantStatus: variants.status,
      variantPlatform: variants.platform,
      variantSettings: variants.settings,
      contentItemTitle: contentItems.title,
      connectedAccountId: connectedAccounts.id,
      connectedAccountPlatformAccountId: connectedAccounts.platformAccountId,
      connectedAccountStatus: connectedAccounts.status,
      connectedAccountPlatform: connectedAccounts.platform,
      connectedAccountLabel: connectedAccounts.userLabel,
      connectedAccountHandle: connectedAccounts.platformHandle,
      connectedAccountMetadata: connectedAccounts.metadata,
      authorizationId: providerAuthorizations.id,
      authorizationProvider: providerAuthorizations.provider,
      authorizationStatus: providerAuthorizations.status,
      accessToken: providerAuthorizations.accessToken,
      refreshToken: providerAuthorizations.refreshToken,
      tokenExpiresAt: providerAuthorizations.tokenExpiresAt,
    })
    .from(publications)
    .innerJoin(variants, eq(variants.id, publications.variantId))
    .innerJoin(contentItems, eq(contentItems.id, variants.contentItemId))
    .innerJoin(connectedAccounts, eq(connectedAccounts.id, publications.connectedAccountId))
    .innerJoin(
      providerAuthorizations,
      eq(providerAuthorizations.id, connectedAccounts.providerAuthorizationId),
    )
    .where(eq(publications.id, publicationId))
    .limit(1);

  const publication = rows[0];

  if (!publication) {
    return null;
  }

  const publicationMediaRows = await db
    .select({
      id: publicationMedia.id,
      kind: publicationMedia.kind,
      storageKey: publicationMedia.storageKey,
      originalFilename: publicationMedia.originalFilename,
      mimeType: publicationMedia.mimeType,
      byteSize: publicationMedia.byteSize,
      width: publicationMedia.width,
      height: publicationMedia.height,
      durationSeconds: publicationMedia.durationSeconds,
      metadata: publicationMedia.metadata,
      sortOrder: publicationMedia.sortOrder,
    })
    .from(publicationMedia)
    .where(eq(publicationMedia.publicationId, publicationId))
    .orderBy(asc(publicationMedia.sortOrder));

  return {
    ...publication,
    variantSettings: normalizeVariantSettings(publication.variantSettings),
    publicationMedia: publicationMediaRows,
  };
}

async function getLatestAttempt(publicationId: number) {
  const db = getDb();
  const rows = await db
    .select({
      id: publishAttempts.id,
      attemptNumber: publishAttempts.attemptNumber,
      result: publishAttempts.result,
      platformResponse: publishAttempts.platformResponse,
      finishedAt: publishAttempts.finishedAt,
    })
    .from(publishAttempts)
    .where(eq(publishAttempts.publicationId, publicationId))
    .orderBy(desc(publishAttempts.attemptNumber))
    .limit(1);

  return rows[0] ?? null;
}

function buildStoredPublishReceipt(result: PublishResult) {
  return {
    [PUBLISH_RECEIPT_FLAG]: true,
    externalPostId: result.externalPostId,
    providerResponse: result.platformResponse,
  } satisfies Record<string, unknown>;
}

function buildPublicationPublishKey(publication: PublishablePublication) {
  return createHash("sha256")
    .update(
      JSON.stringify({
        publicationId: publication.publicationId,
        platform: publication.variantPlatform,
        connectedAccountId: publication.connectedAccountId,
        connectedAccountPlatformAccountId: publication.connectedAccountPlatformAccountId,
      }),
    )
    .digest("hex");
}

function buildStoredPublishStartedMarker(params: {
  publication: PublishablePublication;
  workerId: string;
  startedAt: Date;
}) {
  return {
    [PUBLISH_STARTED_FLAG]: true,
    publishKey: buildPublicationPublishKey(params.publication),
    workerId: params.workerId,
    startedAt: params.startedAt.toISOString(),
  } satisfies Record<string, unknown>;
}

function readStoredPublishReceipt(
  platformResponse: Record<string, unknown> | null,
): PublishResult | null {
  if (!platformResponse || platformResponse[PUBLISH_RECEIPT_FLAG] !== true) {
    return null;
  }

  const externalPostId = platformResponse.externalPostId;
  const providerResponse = platformResponse.providerResponse;

  if (typeof externalPostId !== "string" || externalPostId.length === 0) {
    return null;
  }

  if (
    providerResponse !== null &&
    providerResponse !== undefined &&
    (typeof providerResponse !== "object" || Array.isArray(providerResponse))
  ) {
    return null;
  }

  return {
    externalPostId,
    platformResponse: (providerResponse as Record<string, unknown> | null | undefined) ?? null,
  };
}

function readStoredPublishStartedMarker(platformResponse: Record<string, unknown> | null) {
  if (!platformResponse || platformResponse[PUBLISH_STARTED_FLAG] !== true) {
    return null;
  }

  const publishKey = platformResponse.publishKey;
  const workerId = platformResponse.workerId;
  const startedAt = platformResponse.startedAt;

  if (
    typeof publishKey !== "string"
    || publishKey.length === 0
    || typeof workerId !== "string"
    || workerId.length === 0
    || typeof startedAt !== "string"
    || startedAt.length === 0
  ) {
    return null;
  }

  return {
    publishKey,
    workerId,
    startedAt,
  };
}

function validatePublicationBeforePublish(publication: PublishablePublication) {
  if (publication.variantPlatform !== publication.connectedAccountPlatform) {
    throw new PermanentPublishError(
      "Variant platform does not match the connected account platform.",
      "platform_mismatch",
    );
  }

  if (publication.variantStatus !== "ready") {
    throw new PermanentPublishError(
      "Only ready variants can be published by the queue.",
      "variant_not_ready",
    );
  }

  const validationIssues = getPublicationValidationIssues(publication);

  if (validationIssues.length > 0) {
    throw new PermanentPublishError(
      validationIssues[0],
      "variant_validation_failed",
    );
  }
}

async function markAttemptComplete(
  attemptId: number,
  values: {
    result:
      | "success"
      | "retry_scheduled"
      | "failed"
      | "reconnect_needed"
      | "skipped";
    errorCode?: string | null;
    errorMessage?: string | null;
    platformResponse?: Record<string, unknown> | null;
  },
) {
  const db = getDb();

  await db
    .update(publishAttempts)
    .set({
      result: values.result,
      errorCode: values.errorCode ?? null,
      errorMessage: values.errorMessage ?? null,
      platformResponse: values.platformResponse ?? null,
      finishedAt: new Date(),
    })
    .where(eq(publishAttempts.id, attemptId));
}

async function storeAttemptPublishReceipt(attemptId: number, receipt: PublishResult) {
  const db = getDb();

  await db
    .update(publishAttempts)
    .set({
      platformResponse: buildStoredPublishReceipt(receipt),
    })
    .where(eq(publishAttempts.id, attemptId));
}

async function storeAttemptPublishStarted(params: {
  attemptId: number;
  publication: PublishablePublication;
  workerId: string;
  startedAt: Date;
}) {
  const db = getDb();

  await db
    .update(publishAttempts)
    .set({
      platformResponse: buildStoredPublishStartedMarker({
        publication: params.publication,
        workerId: params.workerId,
        startedAt: params.startedAt,
      }),
    })
    .where(eq(publishAttempts.id, params.attemptId));
}

async function finalizePublicationAsPublished(params: {
  publicationId: number;
  receipt: PublishResult;
  finishedAt: Date;
  workerId?: string | null;
}) {
  const db = getDb();

  await db
    .update(publications)
    .set({
      status: "published",
      publishedAt: params.finishedAt,
      nextRetryAt: null,
      lastAttemptedAt: params.finishedAt,
      processingStartedAt: null,
      processingWorkerId: null,
      externalPostId: params.receipt.externalPostId,
      lastErrorCode: null,
      lastErrorMessage: null,
      updatedAt: params.finishedAt,
    })
    .where(eq(publications.id, params.publicationId));

  await appendPublicationEvent({
    publicationId: params.publicationId,
    fromStatus: "publishing",
    toStatus: "published",
    reasonCode: "publication_published",
    reasonMessage: "The provider accepted the publication and returned an external post id.",
    actorType: "worker",
    actorId: params.workerId ?? null,
    metadata: {
      externalPostId: params.receipt.externalPostId,
    },
  });
}

async function finalizePublicationAsPrepared(params: {
  publicationId: number;
  preparationState: Record<string, unknown>;
  finishedAt: Date;
  workerId?: string | null;
}) {
  const db = getDb();

  await db
    .update(publications)
    .set({
      status: "scheduled",
      publicationPreparation: params.preparationState,
      preparedAt: params.finishedAt,
      nextRetryAt: null,
      lastAttemptedAt: params.finishedAt,
      processingStartedAt: null,
      processingWorkerId: null,
      lastErrorCode: null,
      lastErrorMessage: null,
      updatedAt: params.finishedAt,
    })
    .where(eq(publications.id, params.publicationId));

  await appendPublicationEvent({
    publicationId: params.publicationId,
    fromStatus: "publishing",
    toStatus: "scheduled",
    reasonCode: "provider_media_prepared",
    reasonMessage: "Provider media was prepared early and the publication was returned to the schedule.",
    actorType: "worker",
    actorId: params.workerId ?? null,
    metadata: {
      preparedAt: params.finishedAt.toISOString(),
    },
  });
}

async function processClaimedPublication(
  publicationId: number,
  workerId: string,
): Promise<PublicationProcessResult> {
  const db = getDb();
  const publication = await loadClaimedPublication(publicationId);

  if (!publication) {
    return {
      publicationId,
      result: "skipped",
      message: "Publication disappeared before it could be processed.",
    };
  }

  const latestAttempt = await getLatestAttempt(publicationId);
  const storedReceipt = readStoredPublishReceipt(latestAttempt?.platformResponse ?? null);
  const storedStartedMarker = readStoredPublishStartedMarker(latestAttempt?.platformResponse ?? null);
  const finishedAt = new Date();

  if (storedReceipt && latestAttempt) {
    await finalizePublicationAsPublished({
      publicationId,
      receipt: storedReceipt,
      finishedAt,
      workerId,
    });

    if (latestAttempt.result !== "success" || latestAttempt.finishedAt === null) {
      await markAttemptComplete(latestAttempt.id, {
        result: "success",
        platformResponse: latestAttempt.platformResponse,
      });
    }

    return {
      publicationId,
      result: "published",
      message: `Recovered prior publish success for ${publication.connectedAccountPlatform} without re-posting.`,
    };
  }

  if (storedStartedMarker && latestAttempt?.result === "running") {
    const failure = new PermanentPublishError(
      "A previous publish attempt may already have reached the provider, so automatic replay was stopped to avoid creating a duplicate external post.",
      "publish_outcome_unknown",
    );

    await db
      .update(publications)
      .set({
        status: "failed",
        nextRetryAt: null,
        lastAttemptedAt: finishedAt,
        processingStartedAt: null,
        processingWorkerId: null,
        lastErrorCode: failure.code,
        lastErrorMessage: failure.message,
        updatedAt: finishedAt,
      })
      .where(eq(publications.id, publicationId));

    await appendPublicationEvent({
      publicationId,
      fromStatus: "publishing",
      toStatus: "failed",
      reasonCode: failure.code,
      reasonMessage: failure.message,
      actorType: "worker",
      actorId: workerId,
    });

    if (latestAttempt) {
      await markAttemptComplete(latestAttempt.id, {
        result: "failed",
        errorCode: failure.code,
        errorMessage: failure.message,
        platformResponse: latestAttempt.platformResponse,
      });
    }

    return {
      publicationId,
      result: "failed",
      message: failure.message,
    };
  }

  const attemptNumber = getNextAttemptNumber({
    retryCount: publication.retryCount,
    latestAttemptNumber: latestAttempt?.attemptNumber ?? null,
  });
  const attemptRows = await db
    .insert(publishAttempts)
    .values({
      publicationId,
      attemptNumber,
      workerId,
      result: "running",
    })
    .returning({ id: publishAttempts.id });

  const attemptId = attemptRows[0].id;

  try {
    validatePublicationBeforePublish(publication);

    const adapter = getPublishingAdapter(publication.variantPlatform);
    const shouldPrepareEarly =
      publication.preparedAt == null
      && publication.scheduledFor > finishedAt
      && adapter.canPrepareBeforeScheduledTime?.(publication) === true
      && typeof adapter.prepare === "function";

    const slaDecision = getPublicationSlaDecision({
      scheduledFor: publication.scheduledFor,
      now: finishedAt,
    });

    if (slaDecision.action === "wait" && !shouldPrepareEarly) {
      await db
        .update(publications)
        .set({
          status: "scheduled",
          processingStartedAt: null,
          processingWorkerId: null,
          updatedAt: finishedAt,
        })
        .where(eq(publications.id, publicationId));

      await appendPublicationEvent({
        publicationId,
        fromStatus: "publishing",
        toStatus: "scheduled",
        reasonCode: "released_until_due",
        reasonMessage: "The worker released the publication because it is not due yet.",
        actorType: "worker",
        actorId: workerId,
      });

      await db.delete(publishAttempts).where(eq(publishAttempts.id, attemptId));

      return {
        publicationId,
        result: "skipped",
        message: "Publication is not due yet, so the worker released it without publishing.",
      };
    }

    if (slaDecision.action === "fail_stale") {
      throw new PermanentPublishError(
        "This publication missed the automatic publish window and was stopped instead of posting late.",
        "missed_publish_window",
      );
    }

    if (shouldPrepareEarly && adapter.prepare) {
      const prepared = await adapter.prepare(publication);

      await finalizePublicationAsPrepared({
        publicationId,
        preparationState: prepared.preparationState,
        finishedAt,
        workerId,
      });

      await db.delete(publishAttempts).where(eq(publishAttempts.id, attemptId));

      return {
        publicationId,
        result: "skipped",
        message: "Prepared provider media and held final publish until the scheduled time.",
      };
    }

    await storeAttemptPublishStarted({
      attemptId,
      publication,
      workerId,
      startedAt: finishedAt,
    });

    const published =
      publication.preparedAt != null && typeof adapter.publishPrepared === "function"
        ? await adapter.publishPrepared(publication)
        : await adapter.publish(publication);

    await storeAttemptPublishReceipt(attemptId, published);
    await finalizePublicationAsPublished({
      publicationId,
      receipt: published,
      finishedAt,
      workerId,
    });

    await markAttemptComplete(attemptId, {
      result: "success",
      platformResponse: buildStoredPublishReceipt(published),
    });

    return {
      publicationId,
      result: "published",
      message: `Published to ${publication.connectedAccountPlatform}.`,
    };
  } catch (error) {
    if (error instanceof RetryablePublishError) {
      const nextRetryCount = publication.retryCount + 1;

      if (nextRetryCount >= MAX_RETRY_COUNT) {
        await db
          .update(publications)
          .set({
            status: "failed",
            retryCount: nextRetryCount,
            nextRetryAt: null,
            lastAttemptedAt: finishedAt,
            processingStartedAt: null,
            processingWorkerId: null,
            lastErrorCode: error.code,
            lastErrorMessage: error.message,
            updatedAt: finishedAt,
          })
          .where(eq(publications.id, publicationId));

        await appendPublicationEvent({
          publicationId,
          fromStatus: "publishing",
          toStatus: "failed",
          reasonCode: error.code,
          reasonMessage: error.message,
          actorType: "worker",
          actorId: workerId,
        });

        await markAttemptComplete(attemptId, {
          result: "failed",
          errorCode: error.code,
          errorMessage: error.message,
          platformResponse: error.platformResponse,
        });

        return {
          publicationId,
          result: "failed",
          message: "Retry limit reached. Publication marked failed.",
        };
      }

      const tentativeNextRetryAt = new Date(
        finishedAt.getTime() + getRetryDelayMs(publication.retryCount, error.code),
      );
      const nextRetryAt =
        publication.preparedAt == null && publication.scheduledFor > finishedAt
          ? new Date(Math.min(tentativeNextRetryAt.getTime(), publication.scheduledFor.getTime()))
          : tentativeNextRetryAt;

      await db
        .update(publications)
        .set({
          status: "scheduled",
          retryCount: nextRetryCount,
          nextRetryAt,
          lastAttemptedAt: finishedAt,
          processingStartedAt: null,
          processingWorkerId: null,
          lastErrorCode: error.code,
          lastErrorMessage: error.message,
          updatedAt: finishedAt,
        })
        .where(eq(publications.id, publicationId));

      await appendPublicationEvent({
        publicationId,
        fromStatus: "publishing",
        toStatus: "scheduled",
        reasonCode: error.code,
        reasonMessage: error.message,
        actorType: "worker",
        actorId: workerId,
        metadata: {
          nextRetryAt: nextRetryAt.toISOString(),
        },
      });

      await markAttemptComplete(attemptId, {
        result: "retry_scheduled",
        errorCode: error.code,
        errorMessage: error.message,
        platformResponse: error.platformResponse,
      });

      return {
        publicationId,
        result: "retry_scheduled",
        message: `Retry scheduled for ${nextRetryAt.toLocaleString("en-US")}.`,
      };
    }

    if (error instanceof ReconnectRequiredError) {
      await db
        .update(publications)
        .set({
          status: "reconnect_needed",
          nextRetryAt: null,
          lastAttemptedAt: finishedAt,
          processingStartedAt: null,
          processingWorkerId: null,
          lastErrorCode: error.code,
          lastErrorMessage: error.message,
          updatedAt: finishedAt,
        })
        .where(eq(publications.id, publicationId));

      await appendPublicationEvent({
        publicationId,
        fromStatus: "publishing",
        toStatus: "reconnect_needed",
        reasonCode: error.code,
        reasonMessage: error.message,
        actorType: "worker",
        actorId: workerId,
      });

      await markAttemptComplete(attemptId, {
        result: "reconnect_needed",
        errorCode: error.code,
        errorMessage: error.message,
        platformResponse: error.platformResponse,
      });

      return {
        publicationId,
        result: "reconnect_needed",
        message: error.message,
      };
    }

    const failure =
      error instanceof PermanentPublishError
        ? error
        : new PermanentPublishError("Unexpected queue failure.", "unexpected_publish_error");

    await db
      .update(publications)
      .set({
        status: "failed",
        nextRetryAt: null,
        lastAttemptedAt: finishedAt,
        processingStartedAt: null,
        processingWorkerId: null,
        lastErrorCode: failure.code,
        lastErrorMessage: failure.message,
        updatedAt: finishedAt,
      })
      .where(eq(publications.id, publicationId));

    await appendPublicationEvent({
      publicationId,
      fromStatus: "publishing",
      toStatus: "failed",
      reasonCode: failure.code,
      reasonMessage: failure.message,
      actorType: "worker",
      actorId: workerId,
    });

    await markAttemptComplete(attemptId, {
      result: "failed",
      errorCode: failure.code,
      errorMessage: failure.message,
      platformResponse: failure.platformResponse,
    });

    return {
      publicationId,
      result: "failed",
      message: failure.message,
    };
  }
}

async function processClaimedPublicationsWithConcurrency(params: {
  claimedIds: number[];
  workerId: string;
  concurrency?: number;
}) {
  const concurrency = normalizeConcurrency(params.concurrency);

  if (params.claimedIds.length <= 1 || concurrency === 1) {
    const sequentialResults: PublicationProcessResult[] = [];

    for (const publicationId of params.claimedIds) {
      sequentialResults.push(await processClaimedPublication(publicationId, params.workerId));
    }

    return sequentialResults;
  }

  const results: PublicationProcessResult[] = new Array(params.claimedIds.length);
  let nextIndex = 0;

  async function runWorker() {
    while (true) {
      const currentIndex = nextIndex;
      nextIndex += 1;

      if (currentIndex >= params.claimedIds.length) {
        return;
      }

      results[currentIndex] = await processClaimedPublication(
        params.claimedIds[currentIndex],
        params.workerId,
      );
    }
  }

  const runnerCount = Math.min(concurrency, params.claimedIds.length);
  await Promise.all(Array.from({ length: runnerCount }, () => runWorker()));

  return results;
}

export async function processDuePublications({
  limit = 10,
  workerId = buildWorkerId(),
  concurrency = DEFAULT_PROCESS_CONCURRENCY,
}: {
  limit?: number;
  workerId?: string;
  concurrency?: number;
} = {}): Promise<QueueRunSummary> {
  const claimedIds = await claimDuePublicationIds(limit, workerId);
  const results = await processClaimedPublicationsWithConcurrency({
    claimedIds,
    workerId,
    concurrency,
  });

  return {
    workerId,
    claimed: claimedIds.length,
    published: results.filter((result) => result.result === "published").length,
    retryScheduled: results.filter((result) => result.result === "retry_scheduled").length,
    failed: results.filter((result) => result.result === "failed").length,
    reconnectNeeded: results.filter((result) => result.result === "reconnect_needed").length,
    skipped: results.filter((result) => result.result === "skipped").length,
    results,
  };
}
