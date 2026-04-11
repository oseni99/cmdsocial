const DEFAULT_WORKER_HEALTH_URL = "http://127.0.0.1:3000/api/worker/health";
const REQUEST_TIMEOUT_MS = 5_000;

type WorkerHealthResponse = {
  status?: "ok" | "degraded" | "critical" | "error";
  summary?: string;
  checkedAt?: string;
};

function getWorkerHealthUrl() {
  const configuredUrl = process.env.WORKER_HEALTH_URL?.trim();
  return configuredUrl || DEFAULT_WORKER_HEALTH_URL;
}

function printHealthLine(params: {
  status: string;
  summary: string;
  checkedAt: string | null;
}) {
  const checkedAtLabel = params.checkedAt ? ` (${params.checkedAt})` : "";
  console.log(`[worker:healthcheck] ${params.status.toUpperCase()}: ${params.summary}${checkedAtLabel}`);
}

async function main() {
  const endpoint = getWorkerHealthUrl();

  let response: Response;

  try {
    response = await fetch(endpoint, {
      headers: {
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "The worker health endpoint could not be reached.";

    printHealthLine({
      status: "error",
      summary: `${message} [${endpoint}]`,
      checkedAt: null,
    });
    process.exitCode = 1;
    return;
  }

  const payload = (await response.json().catch(() => null)) as WorkerHealthResponse | null;
  const status = payload?.status ?? "error";
  const summary =
    payload?.summary ??
    `The worker health endpoint returned an unreadable response. [${endpoint}]`;

  printHealthLine({
    status,
    summary,
    checkedAt: payload?.checkedAt ?? null,
  });

  if (!response.ok || status !== "ok") {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  const message =
    error instanceof Error ? error.message : "The worker healthcheck failed unexpectedly.";

  printHealthLine({
    status: "error",
    summary: message,
    checkedAt: null,
  });
  process.exitCode = 1;
});
