import { NextResponse } from "next/server";

import { isAuthRequiredError } from "@/lib/auth/session";
import { getDatabaseSetupHint } from "@/lib/db/config";
import { requireDefaultWorkspace } from "@/lib/db/workspace";
import {
  getQueueWorkerHeartbeatStatus,
  getQueueWorkerHealthSummary,
} from "@/lib/publishing/queue";

export const dynamic = "force-dynamic";

type WorkerHealthStatus = "ok" | "degraded" | "critical" | "error";

function getOverallStatus(params: {
  activeWorkerCount: number;
  overdueScheduled: number;
  stalePublishing: number;
  reconnectNeeded: number;
  failed: number;
  staleWorkerCount: number;
  lastSeenAt: Date | null;
}): WorkerHealthStatus {
  if (params.stalePublishing > 0) {
    return "critical";
  }

  if (params.overdueScheduled > 0 && params.activeWorkerCount === 0) {
    return "critical";
  }

  if (params.activeWorkerCount === 0) {
    return "degraded";
  }

  if (
    params.overdueScheduled > 0 ||
    params.reconnectNeeded > 0 ||
    params.failed > 0 ||
    params.staleWorkerCount > 0 ||
    params.lastSeenAt === null
  ) {
    return "degraded";
  }

  return "ok";
}

function getSummary(status: WorkerHealthStatus, params: {
  activeWorkerCount: number;
  overdueScheduled: number;
  stalePublishing: number;
  reconnectNeeded: number;
  failed: number;
  staleWorkerCount: number;
}) {
  if (status === "critical") {
    if (params.stalePublishing > 0) {
      return "One or more publications appear stale in publishing and need operator attention.";
    }

    return "Due publications are waiting without an active worker heartbeat.";
  }

  if (status === "degraded") {
    if (params.activeWorkerCount === 0) {
      return "No active worker heartbeat is visible right now, even though the queue may still be clear.";
    }

    if (params.overdueScheduled > 0) {
      return "The worker is running, but due publications are still waiting to be claimed.";
    }

    if (params.reconnectNeeded > 0 || params.failed > 0) {
      return "The worker is running, but some publications still need manual recovery.";
    }

    if (params.staleWorkerCount > 0) {
      return "The worker is running, but stale heartbeat rows remain from older runs.";
    }

    return "The worker is partially healthy, but follow-up checks are still recommended.";
  }

  if (status === "ok") {
    return "The worker heartbeat is active and the queue does not currently show overdue or stale work.";
  }

  return "Worker health could not be determined.";
}

export async function GET() {
  try {
    const workspace = await requireDefaultWorkspace({ onMissing: "throw" });
    const [queueHealth, workerHeartbeat] = await Promise.all([
      getQueueWorkerHealthSummary(workspace.id),
      getQueueWorkerHeartbeatStatus(),
    ]);

    const status = getOverallStatus({
      activeWorkerCount: workerHeartbeat.activeWorkerCount,
      overdueScheduled: queueHealth.overdueScheduled,
      stalePublishing: queueHealth.stalePublishing,
      reconnectNeeded: queueHealth.reconnectNeeded,
      failed: queueHealth.failed,
      staleWorkerCount: workerHeartbeat.staleWorkerCount,
      lastSeenAt: workerHeartbeat.lastSeenAt,
    });

    return NextResponse.json(
      {
        status,
        checkedAt: new Date().toISOString(),
        workspaceId: workspace.id,
        summary: getSummary(status, {
          activeWorkerCount: workerHeartbeat.activeWorkerCount,
          overdueScheduled: queueHealth.overdueScheduled,
          stalePublishing: queueHealth.stalePublishing,
          reconnectNeeded: queueHealth.reconnectNeeded,
          failed: queueHealth.failed,
          staleWorkerCount: workerHeartbeat.staleWorkerCount,
        }),
        queue: queueHealth,
        worker: {
          activeWorkerCount: workerHeartbeat.activeWorkerCount,
          staleWorkerCount: workerHeartbeat.staleWorkerCount,
          lastSeenAt: workerHeartbeat.lastSeenAt?.toISOString() ?? null,
          latestWorkerId: workerHeartbeat.latestWorkerId,
          latestWorkerConfig: workerHeartbeat.latestWorkerConfig,
        },
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    if (isAuthRequiredError(error)) {
      return NextResponse.json(
        {
          status: "error",
          checkedAt: new Date().toISOString(),
          summary: "Authentication required.",
        },
        {
          status: 401,
          headers: {
            "Cache-Control": "no-store",
          },
        },
      );
    }

    const message =
      error instanceof Error && error.message.includes("No default workspace found")
        ? error.message
        : `Worker health is unavailable. ${getDatabaseSetupHint()}`;

    return NextResponse.json(
      {
        status: "error",
        checkedAt: new Date().toISOString(),
        summary: message,
      },
      {
        status: 503,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  }
}
