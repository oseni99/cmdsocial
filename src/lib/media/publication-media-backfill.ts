export type LegacyPublicationMediaRow = {
  id: number;
  publicationId: number;
  variantId: number;
  contentItemId: number;
  storageKey: string;
  originalFilename: string | null;
  mimeType: string;
  sortOrder: number;
  snapshotSource: string | null;
};

export type PublicationMediaBackfillCandidate = {
  mediaAssetId: number;
  storageKey: string;
  originalFilename: string | null;
  mimeType: string;
  sortOrder: number;
};

export type PublicationMediaBackfillDecision =
  | {
      status: "matched";
      reason: "exact_sort_order" | "unique_filename";
      row: LegacyPublicationMediaRow;
      candidate: PublicationMediaBackfillCandidate;
    }
  | {
      status: "skipped";
      reason:
        | "unsupported_snapshot_source"
        | "no_candidate_match"
        | "ambiguous_candidate_match";
      row: LegacyPublicationMediaRow;
    };

export function planPublicationMediaBackfill(params: {
  row: LegacyPublicationMediaRow;
  contentCandidates: PublicationMediaBackfillCandidate[];
  variantCandidates: PublicationMediaBackfillCandidate[];
}): PublicationMediaBackfillDecision {
  const candidatePool =
    params.row.snapshotSource === "content_media"
      ? params.contentCandidates
      : params.row.snapshotSource === "variant_media_custom"
        ? params.variantCandidates
        : null;

  if (!candidatePool) {
    return {
      status: "skipped",
      reason: "unsupported_snapshot_source",
      row: params.row,
    };
  }

  const matchingFilenameAndMime = candidatePool.filter(
    (candidate) =>
      candidate.originalFilename === params.row.originalFilename &&
      candidate.mimeType === params.row.mimeType,
  );
  const exactSortOrderMatches = matchingFilenameAndMime.filter(
    (candidate) => candidate.sortOrder === params.row.sortOrder,
  );

  if (exactSortOrderMatches.length === 1) {
    return {
      status: "matched",
      reason: "exact_sort_order",
      row: params.row,
      candidate: exactSortOrderMatches[0],
    };
  }

  if (matchingFilenameAndMime.length === 1) {
    return {
      status: "matched",
      reason: "unique_filename",
      row: params.row,
      candidate: matchingFilenameAndMime[0],
    };
  }

  return {
    status: "skipped",
    reason:
      matchingFilenameAndMime.length === 0
        ? "no_candidate_match"
        : "ambiguous_candidate_match",
    row: params.row,
  };
}
