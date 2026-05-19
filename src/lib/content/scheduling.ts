import { randomUUID } from "node:crypto";

import { asc, eq, inArray } from "drizzle-orm";

import {
  buildPublicationMediaSnapshotRows,
  type PublicationMediaSnapshotSource,
  type SnapshotMediaMode,
} from "@/lib/content/publication-media-snapshots";
import { getDb } from "@/lib/db/client";
import {
  contentMedia,
  mediaAssets,
  publicationMedia,
  publications,
  variants,
  variantMedia,
} from "@/lib/db/schema";
import { appendPublicationEvents } from "@/lib/publishing/publication-events";
import {
  getInitialPublicationAttemptAt,
  getMinimumSchedulingLeadMs,
  isScheduledTimeTooClose,
} from "@/lib/publishing/lead-time";
import {
  findExistingExactDuplicatePublicationKeys,
  getExactDuplicatePublicationKey,
  isExactDuplicatePublicationConstraintError,
} from "@/lib/publishing/exact-duplicate-guards";
import { convertWorkspaceWallClockToUtc } from "@/lib/scheduling/timezone";

type SchedulingTarget = {
  variantId: number;
  connectedAccountId: number;
  titleSnapshot: string | null;
  bodySnapshot: string;
};

export type SchedulingIntentInput = {
  contentItemId: number;
  scheduledFor: Date;
  scheduledTimezone: string;
  targets: SchedulingTarget[];
};

export type SchedulingIntentResult =
  | {
      ok: true;
      createdPublicationCount: number;
      createdPublications: Array<{
        id: number;
        variantId: number;
        connectedAccountId: number;
        publishingHistoryGroupId: string | null;
      }>;
      duplicateTargetCount: number;
      skippedTargets: Array<{
        code: "exact_duplicate";
        connectedAccountId: number;
        variantId: number;
      }>;
    }
  | {
      ok: false;
      code: "no_targets" | "all_targets_duplicate" | "scheduling_conflict";
      duplicateTargetCount: number;
      skippedTargets: Array<{
        code: "exact_duplicate";
        connectedAccountId: number;
        variantId: number;
      }>;
    };

export type SchedulingTimePreflightResult =
  | {
      ok: true;
      scheduledFor: Date;
      timezone: string;
    }
  | {
      ok: false;
      code:
        | "missing_schedule"
        | "invalid_date"
        | "invalid_time"
        | "invalid_timezone"
        | "nonexistent_time";
    }
  | {
      ok: false;
      code: "too_close";
      minimumLeadMinutes: number;
    };

export function resolveSchedulingTimePreflight(params: {
  publishDate: string;
  publishTime: string;
  timezone: string;
}): SchedulingTimePreflightResult {
  const scheduleResult = convertWorkspaceWallClockToUtc(params);

  if (!scheduleResult.ok) {
    return {
      ok: false,
      code: scheduleResult.error,
    };
  }

  if (isScheduledTimeTooClose({ scheduledFor: scheduleResult.scheduledFor })) {
    return {
      ok: false,
      code: "too_close",
      minimumLeadMinutes: Math.ceil(getMinimumSchedulingLeadMs() / 60_000),
    };
  }

  return scheduleResult;
}

async function getVariantMediaSnapshotSources(variantIds: number[]) {
  if (variantIds.length === 0) {
    return new Map<number, PublicationMediaSnapshotSource[]>();
  }

  const db = getDb();
  const rows = await db
    .select({
      variantId: variantMedia.variantId,
      mediaAssetId: mediaAssets.id,
      kind: mediaAssets.kind,
      storageKey: mediaAssets.storageKey,
      originalFilename: mediaAssets.originalFilename,
      mimeType: mediaAssets.mimeType,
      byteSize: mediaAssets.byteSize,
      width: mediaAssets.width,
      height: mediaAssets.height,
      durationSeconds: mediaAssets.durationSeconds,
      metadata: mediaAssets.metadata,
      sortOrder: variantMedia.sortOrder,
    })
    .from(variantMedia)
    .innerJoin(mediaAssets, eq(mediaAssets.id, variantMedia.mediaAssetId))
    .where(inArray(variantMedia.variantId, variantIds))
    .orderBy(asc(variantMedia.variantId), asc(variantMedia.sortOrder));

  const sourcesByVariant = new Map<number, PublicationMediaSnapshotSource[]>();

  for (const row of rows) {
    const existing = sourcesByVariant.get(row.variantId) ?? [];
    existing.push({
      mediaAssetId: row.mediaAssetId,
      kind: row.kind,
      storageKey: row.storageKey,
      originalFilename: row.originalFilename,
      mimeType: row.mimeType,
      byteSize: row.byteSize,
      width: row.width,
      height: row.height,
      durationSeconds: row.durationSeconds,
      metadata: row.metadata,
      sortOrder: row.sortOrder,
    });
    sourcesByVariant.set(row.variantId, existing);
  }

  return sourcesByVariant;
}

async function getContentMediaSnapshotSources(contentItemId: number) {
  const db = getDb();
  const rows = await db
    .select({
      mediaAssetId: mediaAssets.id,
      kind: mediaAssets.kind,
      storageKey: mediaAssets.storageKey,
      originalFilename: mediaAssets.originalFilename,
      mimeType: mediaAssets.mimeType,
      byteSize: mediaAssets.byteSize,
      width: mediaAssets.width,
      height: mediaAssets.height,
      durationSeconds: mediaAssets.durationSeconds,
      metadata: mediaAssets.metadata,
      sortOrder: contentMedia.sortOrder,
    })
    .from(contentMedia)
    .innerJoin(mediaAssets, eq(mediaAssets.id, contentMedia.mediaAssetId))
    .where(eq(contentMedia.contentItemId, contentItemId))
    .orderBy(asc(contentMedia.sortOrder));

  return rows.map((row): PublicationMediaSnapshotSource => ({
    mediaAssetId: row.mediaAssetId,
    kind: row.kind,
    storageKey: row.storageKey,
    originalFilename: row.originalFilename,
    mimeType: row.mimeType,
    byteSize: row.byteSize,
    width: row.width,
    height: row.height,
    durationSeconds: row.durationSeconds,
    metadata: row.metadata,
    sortOrder: row.sortOrder,
  }));
}

export async function acceptSchedulingIntent(
  input: SchedulingIntentInput,
): Promise<SchedulingIntentResult> {
  if (input.targets.length === 0) {
    return {
      ok: false,
      code: "no_targets",
      duplicateTargetCount: 0,
      skippedTargets: [],
    };
  }

  const seenInBatch = new Set<string>();
  const intraBatchSkipped: Array<{
    code: "exact_duplicate";
    connectedAccountId: number;
    variantId: number;
  }> = [];
  const uniqueTargets: SchedulingTarget[] = [];

  for (const target of input.targets) {
    const batchKey = getExactDuplicatePublicationKey({
      variantId: target.variantId,
      connectedAccountId: target.connectedAccountId,
    });

    if (seenInBatch.has(batchKey)) {
      intraBatchSkipped.push({
        code: "exact_duplicate",
        connectedAccountId: target.connectedAccountId,
        variantId: target.variantId,
      });
      continue;
    }

    seenInBatch.add(batchKey);
    uniqueTargets.push(target);
  }

  const existingPublicationKeys = await findExistingExactDuplicatePublicationKeys({
    candidates: uniqueTargets.map((target) => ({
      variantId: target.variantId,
      connectedAccountId: target.connectedAccountId,
    })),
    scheduledFor: input.scheduledFor,
  });
  const skippedTargetsFromDb = uniqueTargets
    .filter((target) =>
      existingPublicationKeys.has(
        getExactDuplicatePublicationKey({
          variantId: target.variantId,
          connectedAccountId: target.connectedAccountId,
        }),
      ),
    )
    .map((target) => ({
      code: "exact_duplicate" as const,
      connectedAccountId: target.connectedAccountId,
      variantId: target.variantId,
    }));
  const skippedTargets = [...intraBatchSkipped, ...skippedTargetsFromDb];
  const acceptedTargets = uniqueTargets.filter(
    (target) =>
      !existingPublicationKeys.has(
        getExactDuplicatePublicationKey({
          variantId: target.variantId,
          connectedAccountId: target.connectedAccountId,
        }),
      ),
  );

  if (acceptedTargets.length === 0) {
    return {
      ok: false,
      code: "all_targets_duplicate",
      duplicateTargetCount: skippedTargets.length,
      skippedTargets,
    };
  }

  const db = getDb();
  const variantIds = Array.from(new Set(acceptedTargets.map((target) => target.variantId)));
  const sourcesByVariant = await getVariantMediaSnapshotSources(variantIds);
  const variantMediaModeRows = await db
    .select({
      id: variants.id,
      mediaMode: variants.mediaMode,
    })
    .from(variants)
    .where(inArray(variants.id, variantIds))
    .orderBy(asc(variants.id));
  const mediaModeByVariantId = new Map<number, SnapshotMediaMode>(
    variantMediaModeRows.map((row) => [row.id, row.mediaMode as SnapshotMediaMode]),
  );
  const contentMediaSources = await getContentMediaSnapshotSources(input.contentItemId);
  const effectiveMediaByVariantId = new Map<number, PublicationMediaSnapshotSource[]>();

  for (const target of acceptedTargets) {
    if (effectiveMediaByVariantId.has(target.variantId)) {
      continue;
    }

    const mediaMode = mediaModeByVariantId.get(target.variantId) ?? "inherit";
    const effectiveSources =
      mediaMode === "none"
        ? []
        : mediaMode === "custom"
          ? (sourcesByVariant.get(target.variantId) ?? [])
          : contentMediaSources;

    effectiveMediaByVariantId.set(target.variantId, effectiveSources);
  }

  const publishingHistoryGroupId = randomUUID();
  const publicationValues = acceptedTargets.map((target) => ({
    variantId: target.variantId,
    connectedAccountId: target.connectedAccountId,
    publishingHistoryGroupId,
    titleSnapshot: target.titleSnapshot,
    bodySnapshot: target.bodySnapshot,
    scheduledFor: input.scheduledFor,
    scheduledTimezone: input.scheduledTimezone,
    status: "scheduled" as const,
    nextRetryAt: getInitialPublicationAttemptAt({
      scheduledFor: input.scheduledFor,
      mediaKinds: (effectiveMediaByVariantId.get(target.variantId) ?? []).map(
        (media) => media.kind,
      ),
    }),
  }));

  try {
    const createdPublications = await db.transaction(async (tx) => {
      const insertedPublications = await tx
        .insert(publications)
        .values(publicationValues)
        .returning({
          id: publications.id,
          variantId: publications.variantId,
          connectedAccountId: publications.connectedAccountId,
          publishingHistoryGroupId: publications.publishingHistoryGroupId,
        });

      const publicationMediaValues = buildPublicationMediaSnapshotRows({
        publications: insertedPublications,
        mediaModeByVariantId,
        sourcesByVariant,
        contentMediaSources,
      });

      if (publicationMediaValues.length > 0) {
        await tx.insert(publicationMedia).values(publicationMediaValues);
      }

      await appendPublicationEvents(
        tx,
        insertedPublications.map((publication) => ({
          publicationId: publication.id,
          fromStatus: null,
          toStatus: "scheduled" as const,
          reasonCode: "publication_scheduled",
          reasonMessage: "Publication created and queued for the requested publish time.",
          actorType: "user" as const,
          metadata: {
            variantId: publication.variantId,
          },
        })),
      );

      return insertedPublications;
    });

    return {
      ok: true,
      createdPublicationCount: createdPublications.length,
      createdPublications,
      duplicateTargetCount: skippedTargets.length,
      skippedTargets,
    };
  } catch (error) {
    if (isExactDuplicatePublicationConstraintError(error)) {
      return {
        ok: false,
        code: "scheduling_conflict",
        duplicateTargetCount: 0,
        skippedTargets: [],
      };
    }

    throw error;
  }
}
