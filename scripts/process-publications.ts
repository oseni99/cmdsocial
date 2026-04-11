import { processDuePublications } from "../src/lib/publishing/queue";

async function run() {
  const limit = Number(process.env.LIMIT ?? 10);
  const summary = await processDuePublications({ limit });

  console.log(`Worker ${summary.workerId} claimed ${summary.claimed} publication(s).`);
  console.log(
    `Published ${summary.published}, retries scheduled ${summary.retryScheduled}, failed ${summary.failed}, reconnect needed ${summary.reconnectNeeded}, skipped ${summary.skipped}.`,
  );

  for (const result of summary.results) {
    console.log(`#${result.publicationId}: ${result.result} - ${result.message}`);
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
