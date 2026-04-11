import assert from "node:assert/strict";
import test from "node:test";

import {
  planPublicationMediaBackfill,
  type LegacyPublicationMediaRow,
  type PublicationMediaBackfillCandidate,
} from "./publication-media-backfill";

function buildRow(
  overrides: Partial<LegacyPublicationMediaRow> = {},
): LegacyPublicationMediaRow {
  return {
    id: 1,
    publicationId: 120,
    variantId: 105,
    contentItemId: 26,
    storageKey: "workspaces/1/publications/120/00-legacy-100days.png",
    originalFilename: "100days.png",
    mimeType: "image/png",
    sortOrder: 0,
    snapshotSource: "content_media",
    ...overrides,
  };
}

function buildCandidate(
  overrides: Partial<PublicationMediaBackfillCandidate> = {},
): PublicationMediaBackfillCandidate {
  return {
    mediaAssetId: 50,
    storageKey: "workspaces/1/content/26/source-media/canonical-100days.png",
    originalFilename: "100days.png",
    mimeType: "image/png",
    sortOrder: 0,
    ...overrides,
  };
}

test("matches by exact sort order when the snapshot source is inherited content media", () => {
  const decision = planPublicationMediaBackfill({
    row: buildRow(),
    contentCandidates: [buildCandidate()],
    variantCandidates: [],
  });

  assert.deepEqual(decision, {
    status: "matched",
    reason: "exact_sort_order",
    row: buildRow(),
    candidate: buildCandidate(),
  });
});

test("falls back to a unique filename match when the sort order changed later", () => {
  const decision = planPublicationMediaBackfill({
    row: buildRow({ sortOrder: 2 }),
    contentCandidates: [buildCandidate({ sortOrder: 0 })],
    variantCandidates: [],
  });

  assert.deepEqual(decision, {
    status: "matched",
    reason: "unique_filename",
    row: buildRow({ sortOrder: 2 }),
    candidate: buildCandidate({ sortOrder: 0 }),
  });
});

test("matches variant custom snapshots against variant media candidates", () => {
  const decision = planPublicationMediaBackfill({
    row: buildRow({
      snapshotSource: "variant_media_custom",
      sortOrder: 1,
    }),
    contentCandidates: [],
    variantCandidates: [buildCandidate({ mediaAssetId: 77, sortOrder: 1 })],
  });

  assert.equal(decision.status, "matched");
  assert.equal(decision.reason, "exact_sort_order");
  if (decision.status === "matched") {
    assert.equal(decision.candidate.mediaAssetId, 77);
  }
});

test("skips rows when multiple candidates would be ambiguous", () => {
  const decision = planPublicationMediaBackfill({
    row: buildRow(),
    contentCandidates: [
      buildCandidate({ mediaAssetId: 50, sortOrder: 1 }),
      buildCandidate({ mediaAssetId: 51, sortOrder: 2 }),
    ],
    variantCandidates: [],
  });

  assert.deepEqual(decision, {
    status: "skipped",
    reason: "ambiguous_candidate_match",
    row: buildRow(),
  });
});

test("skips rows with unsupported snapshot sources", () => {
  const decision = planPublicationMediaBackfill({
    row: buildRow({ snapshotSource: "legacy_unknown_source" }),
    contentCandidates: [buildCandidate()],
    variantCandidates: [],
  });

  assert.deepEqual(decision, {
    status: "skipped",
    reason: "unsupported_snapshot_source",
    row: buildRow({ snapshotSource: "legacy_unknown_source" }),
  });
});
