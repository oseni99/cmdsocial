import { desc, eq } from "drizzle-orm";
import { createHash } from "node:crypto";

import { getDb } from "@/lib/db/client";
import { publishAttempts } from "@/lib/db/schema";
import type {
  PublishablePublication,
  PublishResult,
} from "@/lib/publishing/platforms/types";

// ---------------------------------------------------------------------------
// Constants — marker flags stored inside publishAttempts.platformResponse
// ---------------------------------------------------------------------------

const PUBLISH_RECEIPT_FLAG = "cmdSocialPublishReceipt";
const PUBLISH_STARTED_FLAG = "cmdSocialPublishStarted";

// ---------------------------------------------------------------------------
// Attempt numbering
// ---------------------------------------------------------------------------

export function getNextAttemptNumber(params: {
  retryCount: number;
  latestAttemptNumber: number | null;
}) {
  return Math.max(params.retryCount, params.latestAttemptNumber ?? 0) + 1;
}

// ---------------------------------------------------------------------------
// Publish key — deterministic hash identifying a unique publish intent
// ---------------------------------------------------------------------------

export function buildPublicationPublishKey(
  publication: PublishablePublication,
) {
  return createHash("sha256")
    .update(
      JSON.stringify({
        publicationId: publication.publicationId,
        platform: publication.variantPlatform,
        connectedAccountId: publication.connectedAccountId,
        connectedAccountPlatformAccountId:
          publication.connectedAccountPlatformAccountId,
      }),
    )
    .digest("hex");
}

// ---------------------------------------------------------------------------
// Stored marker builders (internal)
// ---------------------------------------------------------------------------

function buildStoredPublishReceipt(result: PublishResult) {
  return {
    [PUBLISH_RECEIPT_FLAG]: true,
    externalPostId: result.externalPostId,
    providerResponse: result.platformResponse,
  } satisfies Record<string, unknown>;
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

// ---------------------------------------------------------------------------
// Stored marker readers (internal)
// ---------------------------------------------------------------------------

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
    platformResponse:
      (providerResponse as Record<string, unknown> | null | undefined) ?? null,
  };
}

function readStoredPublishStartedMarker(
  platformResponse: Record<string, unknown> | null,
) {
  if (!platformResponse || platformResponse[PUBLISH_STARTED_FLAG] !== true) {
    return null;
  }

  const publishKey = platformResponse.publishKey;
  const workerId = platformResponse.workerId;
  const startedAt = platformResponse.startedAt;

  if (
    typeof publishKey !== "string" ||
    publishKey.length === 0 ||
    typeof workerId !== "string" ||
    workerId.length === 0 ||
    typeof startedAt !== "string" ||
    startedAt.length === 0
  ) {
    return null;
  }

  return {
    publishKey,
    workerId,
    startedAt,
  };
}

// ---------------------------------------------------------------------------
// Get latest attempt
// ---------------------------------------------------------------------------

export type LatestAttemptRow = {
  id: number;
  attemptNumber: number;
  result:
    | "running"
    | "success"
    | "retry_scheduled"
    | "failed"
    | "reconnect_needed"
    | "skipped";
  platformResponse: Record<string, unknown> | null;
  finishedAt: Date | null;
};

export async function getLatestAttempt(
  publicationId: number,
): Promise<LatestAttemptRow | null> {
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

// ---------------------------------------------------------------------------
// Stale attempt inspection — typed outcomes
// ---------------------------------------------------------------------------

export type StaleAttemptOutcome =
  | {
      kind: "receipt_found";
      receipt: PublishResult;
      attempt: LatestAttemptRow;
    }
  | {
      kind: "publish_started_without_receipt";
      attempt: LatestAttemptRow;
    }
  | {
      kind: "no_recovery_signal";
    };

export function inspectStaleAttempt(
  latestAttempt: LatestAttemptRow | null,
): StaleAttemptOutcome {
  if (!latestAttempt) {
    return { kind: "no_recovery_signal" };
  }

  const storedReceipt = readStoredPublishReceipt(
    latestAttempt.platformResponse ?? null,
  );

  if (storedReceipt) {
    return {
      kind: "receipt_found",
      receipt: storedReceipt,
      attempt: latestAttempt,
    };
  }

  const storedStartedMarker = readStoredPublishStartedMarker(
    latestAttempt.platformResponse ?? null,
  );

  if (storedStartedMarker && latestAttempt.result === "running") {
    return {
      kind: "publish_started_without_receipt",
      attempt: latestAttempt,
    };
  }

  return { kind: "no_recovery_signal" };
}

// ---------------------------------------------------------------------------
// Create a running attempt
// ---------------------------------------------------------------------------

export async function createRunningAttempt(params: {
  publicationId: number;
  attemptNumber: number;
  workerId: string;
}) {
  const db = getDb();

  const attemptRows = await db
    .insert(publishAttempts)
    .values({
      publicationId: params.publicationId,
      attemptNumber: params.attemptNumber,
      workerId: params.workerId,
      result: "running",
    })
    .returning({ id: publishAttempts.id });

  return attemptRows[0].id;
}

// ---------------------------------------------------------------------------
// Mark provider call started
// ---------------------------------------------------------------------------

export async function storeAttemptPublishStarted(params: {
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

// ---------------------------------------------------------------------------
// Store provider receipt
// ---------------------------------------------------------------------------

export async function storeAttemptPublishReceipt(
  attemptId: number,
  receipt: PublishResult,
) {
  const db = getDb();

  await db
    .update(publishAttempts)
    .set({
      platformResponse: buildStoredPublishReceipt(receipt),
    })
    .where(eq(publishAttempts.id, attemptId));
}

// ---------------------------------------------------------------------------
// Complete attempts — typed result paths
// ---------------------------------------------------------------------------

export type AttemptCompletionResult =
  | "success"
  | "retry_scheduled"
  | "failed"
  | "reconnect_needed"
  | "skipped";

export async function markAttemptComplete(
  attemptId: number,
  values: {
    result: AttemptCompletionResult;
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

// ---------------------------------------------------------------------------
// Build stored receipt (exposed for callers that need the JSON shape, e.g.
// when passing platformResponse to markAttemptComplete on the success path)
// ---------------------------------------------------------------------------

export function buildReceiptPayload(result: PublishResult) {
  return buildStoredPublishReceipt(result);
}

// ---------------------------------------------------------------------------
// Delete attempt (used when an attempt is abandoned before actual publishing)
// ---------------------------------------------------------------------------

export async function deleteAttempt(attemptId: number) {
  const db = getDb();
  await db.delete(publishAttempts).where(eq(publishAttempts.id, attemptId));
}
