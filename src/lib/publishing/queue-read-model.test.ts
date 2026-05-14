import assert from "node:assert/strict";
import test from "node:test";

import { categorizePublicationHealth } from "./queue-read-model";

const NOW = new Date("2026-05-14T12:00:00.000Z");
const STALE_THRESHOLD = new Date(NOW.getTime() - 15 * 60 * 1000);

function base() {
  return {
    now: NOW,
    staleThreshold: STALE_THRESHOLD,
  };
}

// ---------------------------------------------------------------------------
// Claimable now
// ---------------------------------------------------------------------------

test("scheduled publication past due with no retry is claimable_now", () => {
  assert.equal(
    categorizePublicationHealth({
      status: "scheduled",
      scheduledFor: new Date("2026-05-14T11:00:00.000Z"),
      nextRetryAt: null,
      processingStartedAt: null,
      ...base(),
    }),
    "claimable_now",
  );
});

test("scheduled publication with retry due is claimable_now", () => {
  assert.equal(
    categorizePublicationHealth({
      status: "scheduled",
      scheduledFor: new Date("2026-05-14T10:00:00.000Z"),
      nextRetryAt: new Date("2026-05-14T11:30:00.000Z"),
      processingStartedAt: null,
      ...base(),
    }),
    "claimable_now",
  );
});

// ---------------------------------------------------------------------------
// Cooling down
// ---------------------------------------------------------------------------

test("scheduled publication with future retry is cooling_down", () => {
  assert.equal(
    categorizePublicationHealth({
      status: "scheduled",
      scheduledFor: new Date("2026-05-14T10:00:00.000Z"),
      nextRetryAt: new Date("2026-05-14T12:30:00.000Z"),
      processingStartedAt: null,
      ...base(),
    }),
    "cooling_down",
  );
});

// ---------------------------------------------------------------------------
// Active delivery
// ---------------------------------------------------------------------------

test("publishing with recent processingStartedAt is active_delivery", () => {
  assert.equal(
    categorizePublicationHealth({
      status: "publishing",
      scheduledFor: new Date("2026-05-14T11:50:00.000Z"),
      nextRetryAt: null,
      processingStartedAt: new Date("2026-05-14T11:55:00.000Z"),
      ...base(),
    }),
    "active_delivery",
  );
});

test("publishing with null processingStartedAt is active_delivery", () => {
  assert.equal(
    categorizePublicationHealth({
      status: "publishing",
      scheduledFor: new Date("2026-05-14T11:50:00.000Z"),
      nextRetryAt: null,
      processingStartedAt: null,
      ...base(),
    }),
    "active_delivery",
  );
});

// ---------------------------------------------------------------------------
// Stale delivery
// ---------------------------------------------------------------------------

test("publishing with old processingStartedAt is stale_delivery", () => {
  assert.equal(
    categorizePublicationHealth({
      status: "publishing",
      scheduledFor: new Date("2026-05-14T11:00:00.000Z"),
      nextRetryAt: null,
      processingStartedAt: new Date("2026-05-14T11:30:00.000Z"),
      ...base(),
    }),
    "stale_delivery",
  );
});

// ---------------------------------------------------------------------------
// Terminal statuses
// ---------------------------------------------------------------------------

test("reconnect_needed status is reconnect_needed", () => {
  assert.equal(
    categorizePublicationHealth({
      status: "reconnect_needed",
      scheduledFor: new Date("2026-05-14T11:00:00.000Z"),
      nextRetryAt: null,
      processingStartedAt: null,
      ...base(),
    }),
    "reconnect_needed",
  );
});

test("failed status is failed", () => {
  assert.equal(
    categorizePublicationHealth({
      status: "failed",
      scheduledFor: new Date("2026-05-14T11:00:00.000Z"),
      nextRetryAt: null,
      processingStartedAt: null,
      ...base(),
    }),
    "failed",
  );
});

// ---------------------------------------------------------------------------
// Other
// ---------------------------------------------------------------------------

test("scheduled publication not yet due is other", () => {
  assert.equal(
    categorizePublicationHealth({
      status: "scheduled",
      scheduledFor: new Date("2026-05-15T12:00:00.000Z"),
      nextRetryAt: null,
      processingStartedAt: null,
      ...base(),
    }),
    "other",
  );
});

test("published status is other", () => {
  assert.equal(
    categorizePublicationHealth({
      status: "published",
      scheduledFor: new Date("2026-05-14T11:00:00.000Z"),
      nextRetryAt: null,
      processingStartedAt: null,
      ...base(),
    }),
    "other",
  );
});
