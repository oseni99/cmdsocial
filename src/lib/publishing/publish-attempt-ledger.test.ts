import assert from "node:assert/strict";
import test from "node:test";

import {
  buildPublicationPublishKey,
  buildReceiptPayload,
  getNextAttemptNumber,
  inspectStaleAttempt,
} from "./publish-attempt-ledger";

// ---------------------------------------------------------------------------
// getNextAttemptNumber
// ---------------------------------------------------------------------------

test("ledger: starts at attempt one when no attempt history exists yet", () => {
  assert.equal(
    getNextAttemptNumber({ retryCount: 0, latestAttemptNumber: null }),
    1,
  );
});

test("ledger: moves forward from existing attempt history even if retryCount stayed at zero", () => {
  assert.equal(
    getNextAttemptNumber({ retryCount: 0, latestAttemptNumber: 1 }),
    2,
  );
});

test("ledger: stays monotonic when retryCount and attempt history are both present", () => {
  assert.equal(
    getNextAttemptNumber({ retryCount: 2, latestAttemptNumber: 3 }),
    4,
  );
});

test("ledger: uses retryCount when it is higher than latest attempt number", () => {
  assert.equal(
    getNextAttemptNumber({ retryCount: 5, latestAttemptNumber: 2 }),
    6,
  );
});

// ---------------------------------------------------------------------------
// buildReceiptPayload / marker shape
// ---------------------------------------------------------------------------

test("ledger: buildReceiptPayload includes the receipt flag and preserves fields", () => {
  const payload = buildReceiptPayload({
    externalPostId: "ext-123",
    platformResponse: { mock: true },
  });

  assert.equal(payload.cmdSocialPublishReceipt, true);
  assert.equal(payload.externalPostId, "ext-123");
  assert.deepEqual(payload.providerResponse, { mock: true });
});

test("ledger: buildReceiptPayload handles null platformResponse", () => {
  const payload = buildReceiptPayload({
    externalPostId: "ext-456",
    platformResponse: null,
  });

  assert.equal(payload.cmdSocialPublishReceipt, true);
  assert.equal(payload.externalPostId, "ext-456");
  assert.equal(payload.providerResponse, null);
});

// ---------------------------------------------------------------------------
// buildPublicationPublishKey
// ---------------------------------------------------------------------------

test("ledger: buildPublicationPublishKey returns a deterministic hex string", () => {
  const publication = {
    publicationId: 1,
    variantPlatform: "facebook" as const,
    connectedAccountId: 10,
    connectedAccountPlatformAccountId: "page-123",
  } as Parameters<typeof buildPublicationPublishKey>[0];

  const key1 = buildPublicationPublishKey(publication);
  const key2 = buildPublicationPublishKey(publication);

  assert.equal(typeof key1, "string");
  assert.ok(key1.length > 0);
  assert.equal(key1, key2);
});

test("ledger: buildPublicationPublishKey differs for different publications", () => {
  const base = {
    publicationId: 1,
    variantPlatform: "facebook" as const,
    connectedAccountId: 10,
    connectedAccountPlatformAccountId: "page-123",
  } as Parameters<typeof buildPublicationPublishKey>[0];

  const other = {
    ...base,
    publicationId: 2,
  } as Parameters<typeof buildPublicationPublishKey>[0];

  assert.notEqual(
    buildPublicationPublishKey(base),
    buildPublicationPublishKey(other),
  );
});

// ---------------------------------------------------------------------------
// inspectStaleAttempt
// ---------------------------------------------------------------------------

test("ledger: inspectStaleAttempt returns no_recovery_signal when latestAttempt is null", () => {
  const outcome = inspectStaleAttempt(null);
  assert.equal(outcome.kind, "no_recovery_signal");
});

test("ledger: inspectStaleAttempt returns receipt_found when a stored receipt is present", () => {
  const outcome = inspectStaleAttempt({
    id: 1,
    attemptNumber: 1,
    result: "running",
    platformResponse: {
      cmdSocialPublishReceipt: true,
      externalPostId: "ext-789",
      providerResponse: { ok: true },
    },
    finishedAt: null,
  });

  assert.equal(outcome.kind, "receipt_found");
  if (outcome.kind === "receipt_found") {
    assert.equal(outcome.receipt.externalPostId, "ext-789");
    assert.deepEqual(outcome.receipt.platformResponse, { ok: true });
    assert.equal(outcome.attempt.id, 1);
  }
});

test("ledger: inspectStaleAttempt returns publish_started_without_receipt for a running attempt with started marker", () => {
  const outcome = inspectStaleAttempt({
    id: 2,
    attemptNumber: 1,
    result: "running",
    platformResponse: {
      cmdSocialPublishStarted: true,
      publishKey: "abc123",
      workerId: "worker-1",
      startedAt: new Date().toISOString(),
    },
    finishedAt: null,
  });

  assert.equal(outcome.kind, "publish_started_without_receipt");
  if (outcome.kind === "publish_started_without_receipt") {
    assert.equal(outcome.attempt.id, 2);
  }
});

test("ledger: inspectStaleAttempt returns no_recovery_signal when started marker is present but attempt is not running", () => {
  const outcome = inspectStaleAttempt({
    id: 3,
    attemptNumber: 1,
    result: "failed",
    platformResponse: {
      cmdSocialPublishStarted: true,
      publishKey: "abc123",
      workerId: "worker-1",
      startedAt: new Date().toISOString(),
    },
    finishedAt: new Date(),
  });

  assert.equal(outcome.kind, "no_recovery_signal");
});

test("ledger: inspectStaleAttempt returns no_recovery_signal for an attempt with unrelated platformResponse", () => {
  const outcome = inspectStaleAttempt({
    id: 4,
    attemptNumber: 1,
    result: "running",
    platformResponse: { someOtherField: true },
    finishedAt: null,
  });

  assert.equal(outcome.kind, "no_recovery_signal");
});

test("ledger: inspectStaleAttempt returns no_recovery_signal for a completed attempt without markers", () => {
  const outcome = inspectStaleAttempt({
    id: 5,
    attemptNumber: 2,
    result: "success",
    platformResponse: null,
    finishedAt: new Date(),
  });

  assert.equal(outcome.kind, "no_recovery_signal");
});

test("ledger: inspectStaleAttempt rejects receipt with empty externalPostId", () => {
  const outcome = inspectStaleAttempt({
    id: 6,
    attemptNumber: 1,
    result: "running",
    platformResponse: {
      cmdSocialPublishReceipt: true,
      externalPostId: "",
      providerResponse: null,
    },
    finishedAt: null,
  });

  assert.equal(outcome.kind, "no_recovery_signal");
});

test("ledger: inspectStaleAttempt rejects receipt with non-string externalPostId", () => {
  const outcome = inspectStaleAttempt({
    id: 7,
    attemptNumber: 1,
    result: "running",
    platformResponse: {
      cmdSocialPublishReceipt: true,
      externalPostId: 123,
      providerResponse: null,
    },
    finishedAt: null,
  });

  assert.equal(outcome.kind, "no_recovery_signal");
});

test("ledger: inspectStaleAttempt rejects started marker with empty publishKey", () => {
  const outcome = inspectStaleAttempt({
    id: 8,
    attemptNumber: 1,
    result: "running",
    platformResponse: {
      cmdSocialPublishStarted: true,
      publishKey: "",
      workerId: "worker-1",
      startedAt: new Date().toISOString(),
    },
    finishedAt: null,
  });

  assert.equal(outcome.kind, "no_recovery_signal");
});
