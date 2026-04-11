import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const DEFAULT_LIMIT = 10;
const DEFAULT_POLL_INTERVAL_MS = 5_000;
const DEFAULT_CONCURRENCY = 3;
const DEFAULT_HEARTBEAT_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const require = createRequire(import.meta.url);

type NextEnvModule = {
  loadEnvConfig: (
    dir: string,
    dev?: boolean,
    log?: Console,
    forceReload?: boolean,
  ) => unknown;
};

export function loadWorkerEnvironment(projectDir = process.cwd(), forceReload = false) {
  const { loadEnvConfig } = require("@next/env") as NextEnvModule;
  loadEnvConfig(projectDir, true, console, forceReload);
}

function parsePositiveInt(value: string | undefined, fallback: number) {
  const parsed = Number(value);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }

  return Math.floor(parsed);
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

function buildWorkerId() {
  return `queue-worker-${Date.now()}`;
}

async function run() {
  loadWorkerEnvironment();
  const { processDuePublications } = await import("../src/lib/publishing/queue");
  const {
    cleanupWorkerHeartbeats,
    stopWorkerHeartbeat,
    touchWorkerHeartbeat,
    upsertWorkerHeartbeat,
  } = await import("../src/lib/publishing/worker-heartbeats");
  const limit = parsePositiveInt(process.env.LIMIT, DEFAULT_LIMIT);
  const concurrency = parsePositiveInt(process.env.CONCURRENCY, DEFAULT_CONCURRENCY);
  const pollIntervalMs = parsePositiveInt(
    process.env.POLL_INTERVAL_MS,
    DEFAULT_POLL_INTERVAL_MS,
  );
  const heartbeatCleanupIntervalMs = parsePositiveInt(
    process.env.HEARTBEAT_CLEANUP_INTERVAL_MS,
    DEFAULT_HEARTBEAT_CLEANUP_INTERVAL_MS,
  );
  const workerId = buildWorkerId();

  let shuttingDown = false;
  let lastHeartbeatCleanupAt = 0;

  const stop = () => {
    shuttingDown = true;
  };

  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  console.log(
    `[worker] Starting publication worker ${workerId}. Poll interval ${pollIntervalMs}ms, limit ${limit}, concurrency ${concurrency}.`,
  );

  await upsertWorkerHeartbeat({
    workerId,
    limit,
    concurrency,
    pollIntervalMs,
  });

  await cleanupWorkerHeartbeats();
  lastHeartbeatCleanupAt = Date.now();

  while (!shuttingDown) {
    try {
      await touchWorkerHeartbeat(workerId);

      const now = Date.now();
      if (now - lastHeartbeatCleanupAt >= heartbeatCleanupIntervalMs) {
        const cleanupResult = await cleanupWorkerHeartbeats();

        lastHeartbeatCleanupAt = now;

        if (cleanupResult.markedStopped > 0 || cleanupResult.deleted > 0) {
          console.log(
            `[worker] Heartbeat cleanup: ${cleanupResult.markedStopped} stale active row(s) marked, ${cleanupResult.deleted} stopped row(s) pruned.`,
          );
        }
      }

      const summary = await processDuePublications({ limit, concurrency, workerId });

      await touchWorkerHeartbeat(workerId);

      if (summary.claimed > 0) {
        console.log(
          `[worker] ${summary.workerId} processed ${summary.claimed} publication(s): ${summary.published} published, ${summary.retryScheduled} retry scheduled, ${summary.failed} failed, ${summary.reconnectNeeded} reconnect needed, ${summary.skipped} skipped.`,
        );

        for (const result of summary.results) {
          console.log(`[worker] #${result.publicationId}: ${result.result} - ${result.message}`);
        }
      }
    } catch (error) {
      console.error("[worker] Unexpected publication worker failure.", error);
    }

    if (!shuttingDown) {
      await sleep(pollIntervalMs);
    }
  }

  await stopWorkerHeartbeat(workerId);

  console.log(`[worker] Stopped publication worker ${workerId}.`);
}

function isDirectExecution() {
  const entryPath = process.argv[1];

  if (!entryPath) {
    return false;
  }

  return import.meta.url === pathToFileURL(entryPath).href;
}

if (isDirectExecution()) {
  run().catch((error) => {
    console.error("[worker] Fatal startup failure.", error);
    process.exitCode = 1;
  });
}
