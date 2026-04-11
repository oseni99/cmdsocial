import { and, asc, eq, inArray, isNull, like } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import {
  contentMedia,
  mediaAssets,
  publicationMedia,
  publications,
  variantMedia,
  variants,
} from "@/lib/db/schema";
import {
  planPublicationMediaBackfill,
  type LegacyPublicationMediaRow,
  type PublicationMediaBackfillCandidate,
} from "@/lib/media/publication-media-backfill";
import { getMediaStorage } from "@/lib/media/storage";

function parseArgs(argv: string[]) {
  return {
    apply: argv.includes("--apply"),
  };
}

function groupCandidatesById<T extends { contentItemId?: number; variantId?: number }>(
  rows: T[],
  key: "contentItemId" | "variantId",
) {
  const grouped = new Map<number, T[]>();

  for (const row of rows) {
    const id = row[key];

    if (!Number.isInteger(id)) {
      continue;
    }

    const numericId = id as number;
    const existing = grouped.get(numericId) ?? [];
    existing.push(row);
    grouped.set(numericId, existing);
  }

  return grouped;
}

async function loadLegacyPublicationMediaRows() {
  const db = getDb();
  const rows = await db
    .select({
      id: publicationMedia.id,
      publicationId: publicationMedia.publicationId,
      variantId: publications.variantId,
      contentItemId: variants.contentItemId,
      storageKey: publicationMedia.storageKey,
      originalFilename: publicationMedia.originalFilename,
      mimeType: publicationMedia.mimeType,
      sortOrder: publicationMedia.sortOrder,
      snapshotSource: publicationMedia.metadata,
    })
    .from(publicationMedia)
    .innerJoin(publications, eq(publications.id, publicationMedia.publicationId))
    .innerJoin(variants, eq(variants.id, publications.variantId))
    .where(
      and(
        isNull(publicationMedia.mediaAssetId),
        like(publicationMedia.storageKey, "workspaces/%/publications/%"),
      ),
    )
    .orderBy(asc(publicationMedia.id));

  return rows.map(
    (row): LegacyPublicationMediaRow => ({
      id: row.id,
      publicationId: row.publicationId,
      variantId: row.variantId,
      contentItemId: row.contentItemId,
      storageKey: row.storageKey,
      originalFilename: row.originalFilename,
      mimeType: row.mimeType,
      sortOrder: row.sortOrder,
      snapshotSource:
        typeof row.snapshotSource?.snapshotSource === "string"
          ? row.snapshotSource.snapshotSource
          : null,
    }),
  );
}

async function loadContentCandidates(contentItemIds: number[]) {
  if (contentItemIds.length === 0) {
    return new Map<number, PublicationMediaBackfillCandidate[]>();
  }

  const db = getDb();
  const rows = await db
    .select({
      contentItemId: contentMedia.contentItemId,
      mediaAssetId: mediaAssets.id,
      storageKey: mediaAssets.storageKey,
      originalFilename: mediaAssets.originalFilename,
      mimeType: mediaAssets.mimeType,
      sortOrder: contentMedia.sortOrder,
    })
    .from(contentMedia)
    .innerJoin(mediaAssets, eq(mediaAssets.id, contentMedia.mediaAssetId))
    .where(inArray(contentMedia.contentItemId, contentItemIds))
    .orderBy(asc(contentMedia.contentItemId), asc(contentMedia.sortOrder));

  return groupCandidatesById(rows, "contentItemId");
}

async function loadVariantCandidates(variantIds: number[]) {
  if (variantIds.length === 0) {
    return new Map<number, PublicationMediaBackfillCandidate[]>();
  }

  const db = getDb();
  const rows = await db
    .select({
      variantId: variantMedia.variantId,
      mediaAssetId: mediaAssets.id,
      storageKey: mediaAssets.storageKey,
      originalFilename: mediaAssets.originalFilename,
      mimeType: mediaAssets.mimeType,
      sortOrder: variantMedia.sortOrder,
    })
    .from(variantMedia)
    .innerJoin(mediaAssets, eq(mediaAssets.id, variantMedia.mediaAssetId))
    .where(inArray(variantMedia.variantId, variantIds))
    .orderBy(asc(variantMedia.variantId), asc(variantMedia.sortOrder));

  return groupCandidatesById(rows, "variantId");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const legacyRows = await loadLegacyPublicationMediaRows();
  const contentCandidatesByContentId = await loadContentCandidates(
    Array.from(new Set(legacyRows.map((row) => row.contentItemId))),
  );
  const variantCandidatesByVariantId = await loadVariantCandidates(
    Array.from(new Set(legacyRows.map((row) => row.variantId))),
  );

  const decisions = legacyRows.map((row) =>
    planPublicationMediaBackfill({
      row,
      contentCandidates:
        contentCandidatesByContentId.get(row.contentItemId) ?? [],
      variantCandidates:
        variantCandidatesByVariantId.get(row.variantId) ?? [],
    }),
  );

  const matched = decisions.filter(
    (decision): decision is Extract<typeof decision, { status: "matched" }> =>
      decision.status === "matched",
  );
  const skipped = decisions.filter(
    (decision): decision is Extract<typeof decision, { status: "skipped" }> =>
      decision.status === "skipped",
  );
  const skippedReasonCounts = skipped.reduce<Record<string, number>>((counts, decision) => {
    counts[decision.reason] = (counts[decision.reason] ?? 0) + 1;
    return counts;
  }, {});

  console.log(
    JSON.stringify(
      {
        mode: args.apply ? "apply" : "dry-run",
        scannedLegacyRows: legacyRows.length,
        matchedRows: matched.length,
        skippedRows: skipped.length,
        skippedReasonCounts,
        sampleMatches: matched.slice(0, 10).map((decision) => ({
          publicationMediaId: decision.row.id,
          publicationId: decision.row.publicationId,
          from: decision.row.storageKey,
          to: decision.candidate.storageKey,
          mediaAssetId: decision.candidate.mediaAssetId,
          reason: decision.reason,
        })),
        sampleSkips: skipped.slice(0, 10).map((decision) => ({
          publicationMediaId: decision.row.id,
          publicationId: decision.row.publicationId,
          storageKey: decision.row.storageKey,
          snapshotSource: decision.row.snapshotSource,
          originalFilename: decision.row.originalFilename,
          reason: decision.reason,
        })),
      },
      null,
      2,
    ),
  );

  if (!args.apply || matched.length === 0) {
    return;
  }

  const db = getDb();
  const storage = getMediaStorage();

  for (const decision of matched) {
    await db
      .update(publicationMedia)
      .set({
        mediaAssetId: decision.candidate.mediaAssetId,
        storageKey: decision.candidate.storageKey,
        updatedAt: new Date(),
      })
      .where(eq(publicationMedia.id, decision.row.id));
  }

  let deletedObjects = 0;
  let deleteFailures = 0;

  for (const decision of matched) {
    if (decision.row.storageKey === decision.candidate.storageKey) {
      continue;
    }

    const remainingRows = await db
      .select({ id: publicationMedia.id })
      .from(publicationMedia)
      .where(eq(publicationMedia.storageKey, decision.row.storageKey))
      .limit(1);

    if (remainingRows.length > 0) {
      continue;
    }

    try {
      await storage.delete(decision.row.storageKey);
      deletedObjects += 1;
    } catch (error) {
      deleteFailures += 1;
      console.error(
        `Failed to delete legacy publication blob ${decision.row.storageKey}:`,
        error,
      );
    }
  }

  console.log(
    JSON.stringify(
      {
        appliedRows: matched.length,
        deletedObjects,
        deleteFailures,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
