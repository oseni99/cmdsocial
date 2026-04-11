import assert from "node:assert/strict";
import test from "node:test";
import { like } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { workerHeartbeats } from "@/lib/db/schema";
import * as queue from "./queue";
import {
  cleanupWorkerHeartbeats,
  getAbandonedHeartbeatThreshold,
  getStoppedHeartbeatRetentionThreshold,
  shouldMarkHeartbeatStopped,
  shouldPruneHeartbeat,
} from "./worker-heartbeats";

test.after(async () => {
  await globalThis.__cmdSocialSql?.end({ timeout: 0 });
  globalThis.__cmdSocialSql = undefined;
  globalThis.__cmdSocialDb = undefined;
});

test("marks only active heartbeats older than the abandoned threshold as stopped", () => {
  const now = new Date("2026-03-27T12:00:00.000Z");
  const threshold = getAbandonedHeartbeatThreshold(now);

  assert.equal(
    shouldMarkHeartbeatStopped({
      lastSeenAt: threshold,
      stoppedAt: null,
      now,
    }),
    true,
  );

  assert.equal(
    shouldMarkHeartbeatStopped({
      lastSeenAt: new Date(threshold.getTime() + 1),
      stoppedAt: null,
      now,
    }),
    false,
  );

  assert.equal(
    shouldMarkHeartbeatStopped({
      lastSeenAt: new Date(threshold.getTime() - 60_000),
      stoppedAt: new Date("2026-03-27T05:00:00.000Z"),
      now,
    }),
    false,
  );
});

test("prunes only stopped heartbeats older than the retention threshold", () => {
  const now = new Date("2026-03-27T12:00:00.000Z");
  const threshold = getStoppedHeartbeatRetentionThreshold(now);

  assert.equal(
    shouldPruneHeartbeat({
      stoppedAt: threshold,
      now,
    }),
    true,
  );

  assert.equal(
    shouldPruneHeartbeat({
      stoppedAt: new Date(threshold.getTime() + 1),
      now,
    }),
    false,
  );

  assert.equal(
    shouldPruneHeartbeat({
      stoppedAt: null,
      now,
    }),
    false,
  );
});

test("queue barrel keeps exposing the public processor and read-model API", () => {
  assert.equal(typeof queue.processDuePublications, "function");
  assert.equal(typeof queue.getQueuePublications, "function");
  assert.equal(typeof queue.getQueueWorkerHealthSummary, "function");
  assert.equal(typeof queue.getQueueWorkerHeartbeatStatus, "function");
});

test("getQueueWorkerHealthSummary binds timestamp-safe values for the Publishing health query", async () => {
  await assert.doesNotReject(() => queue.getQueueWorkerHealthSummary(1));
});

test("cleanupWorkerHeartbeats updates only the qualifying heartbeat rows in Postgres", async () => {
  const db = getDb();
  const prefix = `test-heartbeat-${Date.now()}`;
  const now = new Date();
  const staleActiveLastSeenAt = new Date(getAbandonedHeartbeatThreshold(now).getTime() - 1_000);
  const freshActiveLastSeenAt = new Date(now.getTime() - 1_000);
  const oldStoppedAt = new Date(getStoppedHeartbeatRetentionThreshold(now).getTime() - 1_000);

  await db
    .delete(workerHeartbeats)
    .where(like(workerHeartbeats.workerId, `${prefix}-%`));

  try {
    await db.insert(workerHeartbeats).values([
      {
        workerId: `${prefix}-stale-active`,
        startedAt: staleActiveLastSeenAt,
        lastSeenAt: staleActiveLastSeenAt,
        stoppedAt: null,
        limit: 10,
        concurrency: 3,
        pollIntervalMs: 250,
      },
      {
        workerId: `${prefix}-old-stopped`,
        startedAt: new Date(oldStoppedAt.getTime() - 60_000),
        lastSeenAt: oldStoppedAt,
        stoppedAt: oldStoppedAt,
        limit: 10,
        concurrency: 3,
        pollIntervalMs: 250,
      },
      {
        workerId: `${prefix}-fresh-active`,
        startedAt: freshActiveLastSeenAt,
        lastSeenAt: freshActiveLastSeenAt,
        stoppedAt: null,
        limit: 10,
        concurrency: 3,
        pollIntervalMs: 250,
      },
    ]);

    const summary = await cleanupWorkerHeartbeats();
    const remainingRows = await db
      .select({
        workerId: workerHeartbeats.workerId,
        lastSeenAt: workerHeartbeats.lastSeenAt,
        stoppedAt: workerHeartbeats.stoppedAt,
      })
      .from(workerHeartbeats)
      .where(like(workerHeartbeats.workerId, `${prefix}-%`));

    assert.equal(summary.markedStopped >= 1, true);
    assert.equal(summary.deleted >= 1, true);

    const staleActiveRow = remainingRows.find((row) => row.workerId === `${prefix}-stale-active`);
    const oldStoppedRow = remainingRows.find((row) => row.workerId === `${prefix}-old-stopped`);
    const freshActiveRow = remainingRows.find((row) => row.workerId === `${prefix}-fresh-active`);

    assert.ok(staleActiveRow);
    assert.equal(staleActiveRow.stoppedAt?.toISOString(), staleActiveRow.lastSeenAt.toISOString());
    assert.equal(oldStoppedRow, undefined);
    assert.ok(freshActiveRow);
    assert.equal(freshActiveRow.stoppedAt, null);
  } finally {
    await db
      .delete(workerHeartbeats)
      .where(like(workerHeartbeats.workerId, `${prefix}-%`));
  }
});

test("getQueueWorkerHeartbeatStatus classifies active and stale workers from heartbeat rows", async () => {
  const db = getDb();
  const prefix = `test-heartbeat-status-${Date.now()}`;
  const now = new Date();
  const freshestActiveLastSeenAt = new Date(now.getTime() + 60_000);
  const staleActiveLastSeenAt = new Date(now.getTime() - 60_000);

  await db
    .delete(workerHeartbeats)
    .where(like(workerHeartbeats.workerId, `${prefix}-%`));

  try {
    const baseline = await queue.getQueueWorkerHeartbeatStatus();

    await db.insert(workerHeartbeats).values([
      {
        workerId: `${prefix}-active`,
        startedAt: new Date(freshestActiveLastSeenAt.getTime() - 60_000),
        lastSeenAt: freshestActiveLastSeenAt,
        stoppedAt: null,
        limit: 11,
        concurrency: 4,
        pollIntervalMs: 500,
      },
      {
        workerId: `${prefix}-stale`,
        startedAt: new Date(staleActiveLastSeenAt.getTime() - 60_000),
        lastSeenAt: staleActiveLastSeenAt,
        stoppedAt: null,
        limit: 9,
        concurrency: 2,
        pollIntervalMs: 250,
      },
      {
        workerId: `${prefix}-stopped`,
        startedAt: new Date(now.getTime() - 120_000),
        lastSeenAt: new Date(now.getTime() - 120_000),
        stoppedAt: new Date(now.getTime() - 30_000),
        limit: 7,
        concurrency: 1,
        pollIntervalMs: 250,
      },
    ]);

    const status = await queue.getQueueWorkerHeartbeatStatus();

    assert.equal(status.latestWorkerId, `${prefix}-active`);
    assert.equal(status.lastSeenAt?.toISOString(), freshestActiveLastSeenAt.toISOString());
    assert.deepEqual(status.latestWorkerConfig, {
      limit: 11,
      concurrency: 4,
      pollIntervalMs: 500,
    });
    assert.equal(status.activeWorkerCount >= baseline.activeWorkerCount + 1, true);
    assert.equal(status.staleWorkerCount >= baseline.staleWorkerCount + 1, true);
  } finally {
    await db
      .delete(workerHeartbeats)
      .where(like(workerHeartbeats.workerId, `${prefix}-%`));
  }
});
