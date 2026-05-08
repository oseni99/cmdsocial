import assert from "node:assert/strict";
import test from "node:test";

import {
  getInitialPublicationAttemptAt,
  getMinimumSchedulingLeadMs,
  getPublicationSlaDecision,
  isScheduledTimeTooClose,
} from "./lead-time";

test("does not start image-only publications before the requested publish time", () => {
  const scheduledFor = new Date("2026-04-09T19:00:00.000Z");

  assert.equal(
    getInitialPublicationAttemptAt({
      scheduledFor,
      mediaKinds: ["image", "image"],
    }),
    null,
  );
});

test("does not start video publications before the requested publish time", () => {
  const scheduledFor = new Date("2026-04-09T19:00:00.000Z");

  assert.equal(
    getInitialPublicationAttemptAt({
      scheduledFor,
      mediaKinds: ["video", "image"],
    }),
    null,
  );
});

test("treats times inside the minimum lead window as too close to schedule", () => {
  const now = new Date("2026-04-11T12:00:00.000Z");
  const scheduledFor = new Date(now.getTime() + getMinimumSchedulingLeadMs() - 1_000);

  assert.equal(
    isScheduledTimeTooClose({
      scheduledFor,
      now,
    }),
    true,
  );
});

test("treats times that already passed as too close to schedule", () => {
  const now = new Date("2026-04-11T20:00:00.000Z");
  const scheduledFor = new Date("2026-04-11T19:00:00.000Z");

  assert.equal(
    isScheduledTimeTooClose({
      scheduledFor,
      now,
    }),
    true,
  );
});

test("allows times outside the minimum lead window to be scheduled", () => {
  const now = new Date("2026-04-11T12:00:00.000Z");
  const scheduledFor = new Date(now.getTime() + getMinimumSchedulingLeadMs() + 1_000);

  assert.equal(
    isScheduledTimeTooClose({
      scheduledFor,
      now,
    }),
    false,
  );
});

test("allows the worker to publish on-time or slightly late publications immediately", () => {
  const scheduledFor = new Date("2026-04-11T12:00:00.000Z");
  const now = new Date("2026-04-11T12:08:00.000Z");

  assert.deepEqual(
    getPublicationSlaDecision({
      scheduledFor,
      now,
    }),
    {
      action: "publish_now",
      isLate: true,
      lateByMs: 8 * 60 * 1000,
    },
  );
});

test("fails stale publications once they are past the late publish grace window", () => {
  const scheduledFor = new Date("2026-04-11T12:00:00.000Z");
  const now = new Date("2026-04-11T12:12:00.000Z");

  assert.deepEqual(
    getPublicationSlaDecision({
      scheduledFor,
      now,
    }),
    {
      action: "fail_stale",
      staleByMs: 2 * 60 * 1000,
    },
  );
});
