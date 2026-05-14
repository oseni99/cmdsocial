import assert from "node:assert/strict";
import test from "node:test";

import {
  evaluateClaimCandidates,
  getStaleThreshold,
  type ClaimCandidate,
  type ClaimEvaluationContext,
} from "./claim-eligibility";

const NOW = new Date("2026-05-14T12:00:00.000Z");

function emptyContext(overrides?: Partial<ClaimEvaluationContext>): ClaimEvaluationContext {
  return {
    cooledDownAccountIds: new Set(),
    blockedAccountIds: new Set(),
    now: NOW,
    ...overrides,
  };
}

function makeCandidate(overrides?: Partial<ClaimCandidate>): ClaimCandidate {
  return {
    id: 1,
    connectedAccountId: 100,
    status: "scheduled",
    scheduledFor: new Date("2026-05-14T11:00:00.000Z"),
    nextRetryAt: null,
    preparedAt: null,
    variantPlatform: "twitter",
    hasVideo: false,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Claim reason tests
// ---------------------------------------------------------------------------

test("claims as due_for_publish when scheduled and scheduledFor is in the past", () => {
  const decisions = evaluateClaimCandidates(
    [makeCandidate({ scheduledFor: new Date("2026-05-14T11:00:00.000Z") })],
    emptyContext(),
  );

  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].action, "claim");
  if (decisions[0].action === "claim") {
    assert.equal(decisions[0].reason, "due_for_publish");
  }
});

test("claims as retry_due when nextRetryAt is in the past", () => {
  const decisions = evaluateClaimCandidates(
    [makeCandidate({
      nextRetryAt: new Date("2026-05-14T11:30:00.000Z"),
      scheduledFor: new Date("2026-05-14T10:00:00.000Z"),
    })],
    emptyContext(),
  );

  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].action, "claim");
  if (decisions[0].action === "claim") {
    assert.equal(decisions[0].reason, "retry_due");
  }
});

test("claims as stale_publishing_reclaim when status is publishing", () => {
  const decisions = evaluateClaimCandidates(
    [makeCandidate({ status: "publishing" })],
    emptyContext(),
  );

  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].action, "claim");
  if (decisions[0].action === "claim") {
    assert.equal(decisions[0].reason, "stale_publishing_reclaim");
  }
});

test("claims as eligible_for_early_preparation when within lead window on supported platform with video", () => {
  const threeMinutesFromNow = new Date(NOW.getTime() + 3 * 60 * 1000);

  const decisions = evaluateClaimCandidates(
    [makeCandidate({
      scheduledFor: threeMinutesFromNow,
      preparedAt: null,
      variantPlatform: "instagram",
      hasVideo: true,
    })],
    emptyContext(),
  );

  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].action, "claim");
  if (decisions[0].action === "claim") {
    assert.equal(decisions[0].reason, "eligible_for_early_preparation");
  }
});

// ---------------------------------------------------------------------------
// Skip reason tests
// ---------------------------------------------------------------------------

test("skips as not_due when scheduledFor is far in the future", () => {
  const decisions = evaluateClaimCandidates(
    [makeCandidate({ scheduledFor: new Date("2026-05-15T12:00:00.000Z") })],
    emptyContext(),
  );

  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].action, "skip");
  if (decisions[0].action === "skip") {
    assert.equal(decisions[0].reason, "not_due");
  }
});

test("skips as already_claimed_account when account was claimed earlier in the batch", () => {
  const decisions = evaluateClaimCandidates(
    [
      makeCandidate({ id: 1, connectedAccountId: 100 }),
      makeCandidate({ id: 2, connectedAccountId: 100 }),
    ],
    emptyContext(),
  );

  assert.equal(decisions.length, 2);
  assert.equal(decisions[0].action, "claim");
  assert.equal(decisions[1].action, "skip");
  if (decisions[1].action === "skip") {
    assert.equal(decisions[1].reason, "already_claimed_account");
  }
});

test("skips as cooled_down_account when account is in cooldown set", () => {
  const decisions = evaluateClaimCandidates(
    [makeCandidate({ connectedAccountId: 100 })],
    emptyContext({ cooledDownAccountIds: new Set([100]) }),
  );

  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].action, "skip");
  if (decisions[0].action === "skip") {
    assert.equal(decisions[0].reason, "cooled_down_account");
  }
});

test("skips as active_publishing_block when account has active non-stale publishing row", () => {
  const decisions = evaluateClaimCandidates(
    [makeCandidate({ connectedAccountId: 100 })],
    emptyContext({ blockedAccountIds: new Set([100]) }),
  );

  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].action, "skip");
  if (decisions[0].action === "skip") {
    assert.equal(decisions[0].reason, "active_publishing_block");
  }
});

// ---------------------------------------------------------------------------
// Gate interaction tests
// ---------------------------------------------------------------------------

test("stale publishing reclaim bypasses cooldown gate", () => {
  const decisions = evaluateClaimCandidates(
    [makeCandidate({ status: "publishing", connectedAccountId: 100 })],
    emptyContext({ cooledDownAccountIds: new Set([100]) }),
  );

  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].action, "claim");
  if (decisions[0].action === "claim") {
    assert.equal(decisions[0].reason, "stale_publishing_reclaim");
  }
});

test("candidates for different accounts are all claimed", () => {
  const decisions = evaluateClaimCandidates(
    [
      makeCandidate({ id: 1, connectedAccountId: 100 }),
      makeCandidate({ id: 2, connectedAccountId: 200 }),
      makeCandidate({ id: 3, connectedAccountId: 300 }),
    ],
    emptyContext(),
  );

  assert.equal(decisions.length, 3);
  assert.equal(decisions.filter((d) => d.action === "claim").length, 3);
});

test("first candidate per account wins and second is skipped", () => {
  const decisions = evaluateClaimCandidates(
    [
      makeCandidate({ id: 1, connectedAccountId: 100 }),
      makeCandidate({ id: 2, connectedAccountId: 200 }),
      makeCandidate({ id: 3, connectedAccountId: 100 }),
    ],
    emptyContext(),
  );

  assert.equal(decisions.length, 3);
  assert.equal(decisions[0].action, "claim");
  assert.equal(decisions[0].publicationId, 1);
  assert.equal(decisions[1].action, "claim");
  assert.equal(decisions[1].publicationId, 2);
  assert.equal(decisions[2].action, "skip");
  if (decisions[2].action === "skip") {
    assert.equal(decisions[2].reason, "already_claimed_account");
  }
});

// ---------------------------------------------------------------------------
// Stale threshold
// ---------------------------------------------------------------------------

test("stale threshold is 15 minutes before now", () => {
  const threshold = getStaleThreshold(NOW);
  const expectedMs = NOW.getTime() - 15 * 60 * 1000;

  assert.equal(threshold.getTime(), expectedMs);
});
