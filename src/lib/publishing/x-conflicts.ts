export const BLOCKING_X_DUPLICATE_PUBLICATION_STATUSES = [
  "scheduled",
  "publishing",
  "reconnect_needed",
] as const;

export type BlockingXDuplicatePublicationStatus =
  (typeof BLOCKING_X_DUPLICATE_PUBLICATION_STATUSES)[number];

export type XCrossAccountConflictCandidate = {
  connectedAccountId: number;
  accountLabel: string;
  publicationStatus:
    | BlockingXDuplicatePublicationStatus
    | "published"
    | "failed"
    | "canceled";
};

export function getBlockingXCrossAccountConflicts(
  rows: XCrossAccountConflictCandidate[],
  selectedConnectedAccountIds: number[],
) {
  const selectedAccountIds = new Set(selectedConnectedAccountIds);
  const blockingStatuses = new Set<string>(BLOCKING_X_DUPLICATE_PUBLICATION_STATUSES);

  return rows.filter(
    (row) =>
      !selectedAccountIds.has(row.connectedAccountId) &&
      blockingStatuses.has(row.publicationStatus),
  );
}
