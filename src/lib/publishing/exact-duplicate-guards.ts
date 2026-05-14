import { and, eq, inArray, notInArray } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { publications } from "@/lib/db/schema";

export const EXACT_DUPLICATE_PUBLICATION_UNIQUE_CONSTRAINT =
  "publications_variant_connected_account_scheduled_for_unique";

/**
 * Statuses covered by the partial unique index on (variant_id, connected_account_id, scheduled_for).
 * Must stay aligned with `activeQueueExactDuplicateUnique` in schema and the matching migration.
 */
export const EXACT_DUPLICATE_PUBLICATION_INDEX_STATUSES = [
  "scheduled",
  "publishing",
  "reconnect_needed",
  "failed",
] as const;

export function isExactDuplicatePublicationConstraintError(error: unknown) {
  if (!error || typeof error !== "object") {
    return false;
  }

  const candidate = error as { code?: string; constraint?: string; constraint_name?: string };
  return (
    candidate.code === "23505"
    && (
      candidate.constraint === EXACT_DUPLICATE_PUBLICATION_UNIQUE_CONSTRAINT
      || candidate.constraint_name === EXACT_DUPLICATE_PUBLICATION_UNIQUE_CONSTRAINT
    )
  );
}

export type ExactDuplicatePublicationCandidate = {
  connectedAccountId: number;
  variantId: number;
};

type ExactDuplicatePublicationRow = ExactDuplicatePublicationCandidate & {
  publicationId: number;
};

export function getExactDuplicatePublicationKey(candidate: ExactDuplicatePublicationCandidate) {
  return `${candidate.variantId}:${candidate.connectedAccountId}`;
}

export function getIntraBatchExactDuplicateKeys(
  candidates: ExactDuplicatePublicationCandidate[],
) {
  const seen = new Set<string>();
  const duplicates = new Set<string>();

  for (const candidate of candidates) {
    const key = getExactDuplicatePublicationKey(candidate);

    if (seen.has(key)) {
      duplicates.add(key);
      continue;
    }

    seen.add(key);
  }

  return duplicates;
}

export async function findExistingExactDuplicatePublicationKeys(params: {
  candidates: ExactDuplicatePublicationCandidate[];
  excludePublicationIds?: number[];
  scheduledFor: Date;
}) {
  if (params.candidates.length === 0) {
    return new Set<string>();
  }

  const db = getDb();
  const variantIds = Array.from(new Set(params.candidates.map((candidate) => candidate.variantId)));
  const connectedAccountIds = Array.from(
    new Set(params.candidates.map((candidate) => candidate.connectedAccountId)),
  );
  const excludePublicationIds = Array.from(new Set(params.excludePublicationIds ?? []));
  const activeDuplicateStatuses = [...EXACT_DUPLICATE_PUBLICATION_INDEX_STATUSES];

  const whereClause =
    excludePublicationIds.length > 0
      ? and(
          inArray(publications.variantId, variantIds),
          inArray(publications.connectedAccountId, connectedAccountIds),
          eq(publications.scheduledFor, params.scheduledFor),
          inArray(publications.status, activeDuplicateStatuses),
          notInArray(publications.id, excludePublicationIds),
        )
      : and(
          inArray(publications.variantId, variantIds),
          inArray(publications.connectedAccountId, connectedAccountIds),
          eq(publications.scheduledFor, params.scheduledFor),
          inArray(publications.status, activeDuplicateStatuses),
        );

  const rows = await db
    .select({
      publicationId: publications.id,
      variantId: publications.variantId,
      connectedAccountId: publications.connectedAccountId,
    })
    .from(publications)
    .where(whereClause);

  return new Set(
    rows.map((row: ExactDuplicatePublicationRow) => getExactDuplicatePublicationKey(row)),
  );
}
