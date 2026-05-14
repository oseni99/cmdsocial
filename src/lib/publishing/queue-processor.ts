import { claimDuePublications } from "@/lib/publishing/claim-eligibility";
import { deliverClaimedPublication } from "@/lib/publishing/publication-lifecycle";

export { getNextAttemptNumber } from "@/lib/publishing/publish-attempt-ledger";

const DEFAULT_PROCESS_CONCURRENCY = 3;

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

async function deliverClaimedPublicationsWithConcurrency(params: {
  claimedIds: number[];
  workerId: string;
  concurrency?: number;
}) {
  const concurrency = normalizeConcurrency(params.concurrency);

  if (params.claimedIds.length <= 1 || concurrency === 1) {
    const sequentialResults: PublicationProcessResult[] = [];

    for (const publicationId of params.claimedIds) {
      sequentialResults.push(await deliverClaimedPublication(publicationId, params.workerId));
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

      results[currentIndex] = await deliverClaimedPublication(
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
  const claimed = await claimDuePublications(limit, workerId);
  const claimedIds = claimed.map((c) => c.publicationId);
  const results = await deliverClaimedPublicationsWithConcurrency({
    claimedIds,
    workerId,
    concurrency,
  });

  return {
    workerId,
    claimed: claimed.length,
    published: results.filter((result) => result.result === "published").length,
    retryScheduled: results.filter((result) => result.result === "retry_scheduled").length,
    failed: results.filter((result) => result.result === "failed").length,
    reconnectNeeded: results.filter((result) => result.result === "reconnect_needed").length,
    skipped: results.filter((result) => result.result === "skipped").length,
    results,
  };
}
