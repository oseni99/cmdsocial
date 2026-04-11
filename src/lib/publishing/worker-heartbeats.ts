import { and, eq, isNotNull, isNull, lte, sql } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { workerHeartbeats } from "@/lib/db/schema";

const STOPPED_HEARTBEAT_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const ABANDONED_HEARTBEAT_GRACE_MS = 6 * 60 * 60 * 1000;

export type WorkerHeartbeatRuntimeConfig = {
  workerId: string;
  limit: number;
  concurrency: number;
  pollIntervalMs: number;
};

export type WorkerHeartbeatCleanupSummary = {
  markedStopped: number;
  deleted: number;
};

export function getAbandonedHeartbeatThreshold(now: Date) {
  return new Date(now.getTime() - ABANDONED_HEARTBEAT_GRACE_MS);
}

export function getStoppedHeartbeatRetentionThreshold(now: Date) {
  return new Date(now.getTime() - STOPPED_HEARTBEAT_RETENTION_MS);
}

export function shouldMarkHeartbeatStopped(params: {
  lastSeenAt: Date;
  stoppedAt: Date | null;
  now: Date;
}) {
  return (
    params.stoppedAt === null &&
    params.lastSeenAt.getTime() <= getAbandonedHeartbeatThreshold(params.now).getTime()
  );
}

export function shouldPruneHeartbeat(params: {
  stoppedAt: Date | null;
  now: Date;
}) {
  return (
    params.stoppedAt !== null &&
    params.stoppedAt.getTime() <= getStoppedHeartbeatRetentionThreshold(params.now).getTime()
  );
}

export async function upsertWorkerHeartbeat(params: WorkerHeartbeatRuntimeConfig) {
  const db = getDb();
  const now = new Date();

  await db
    .insert(workerHeartbeats)
    .values({
      workerId: params.workerId,
      startedAt: now,
      lastSeenAt: now,
      stoppedAt: null,
      limit: params.limit,
      concurrency: params.concurrency,
      pollIntervalMs: params.pollIntervalMs,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: workerHeartbeats.workerId,
      set: {
        startedAt: now,
        lastSeenAt: now,
        stoppedAt: null,
        limit: params.limit,
        concurrency: params.concurrency,
        pollIntervalMs: params.pollIntervalMs,
        updatedAt: now,
      },
    });
}

export async function touchWorkerHeartbeat(workerId: string) {
  const db = getDb();
  const now = new Date();

  await db
    .update(workerHeartbeats)
    .set({
      lastSeenAt: now,
      updatedAt: now,
      stoppedAt: null,
    })
    .where(eq(workerHeartbeats.workerId, workerId));
}

export async function stopWorkerHeartbeat(workerId: string) {
  const db = getDb();
  const now = new Date();

  await db
    .update(workerHeartbeats)
    .set({
      lastSeenAt: now,
      stoppedAt: now,
      updatedAt: now,
    })
    .where(eq(workerHeartbeats.workerId, workerId));
}

export async function cleanupWorkerHeartbeats(): Promise<WorkerHeartbeatCleanupSummary> {
  const db = getDb();
  const now = new Date();
  const abandonedThreshold = getAbandonedHeartbeatThreshold(now);
  const stoppedRetentionThreshold = getStoppedHeartbeatRetentionThreshold(now);

  const markedStoppedRows = await db
    .update(workerHeartbeats)
    .set({
      stoppedAt: sql`coalesce(${workerHeartbeats.stoppedAt}, ${workerHeartbeats.lastSeenAt})`,
      updatedAt: now,
    })
    .where(
      and(
        isNull(workerHeartbeats.stoppedAt),
        lte(workerHeartbeats.lastSeenAt, abandonedThreshold),
      ),
    )
    .returning({ id: workerHeartbeats.id });

  const deletedRows = await db
    .delete(workerHeartbeats)
    .where(
      and(
        isNotNull(workerHeartbeats.stoppedAt),
        lte(workerHeartbeats.stoppedAt, stoppedRetentionThreshold),
      ),
    )
    .returning({ id: workerHeartbeats.id });

  return {
    markedStopped: markedStoppedRows.length,
    deleted: deletedRows.length,
  };
}
