import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { loadWorkerEnvironment } from "./run-publication-worker";

const TEST_ENV_KEY = "CMD_SOCIAL_WORKER_TEST_VALUE";
const ORIGINAL_ENV = {
  [TEST_ENV_KEY]: process.env[TEST_ENV_KEY],
  __NEXT_PROCESSED_ENV: process.env.__NEXT_PROCESSED_ENV,
};

function restoreEnv() {
  if (ORIGINAL_ENV[TEST_ENV_KEY] === undefined) {
    delete process.env[TEST_ENV_KEY];
  } else {
    process.env[TEST_ENV_KEY] = ORIGINAL_ENV[TEST_ENV_KEY];
  }

  if (ORIGINAL_ENV.__NEXT_PROCESSED_ENV === undefined) {
    delete process.env.__NEXT_PROCESSED_ENV;
  } else {
    process.env.__NEXT_PROCESSED_ENV = ORIGINAL_ENV.__NEXT_PROCESSED_ENV;
  }
}

test.afterEach(() => {
  restoreEnv();
});

test("loadWorkerEnvironment loads .env.local values for the standalone worker", async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "cmd-social-worker-env-"));

  try {
    delete process.env[TEST_ENV_KEY];
    delete process.env.__NEXT_PROCESSED_ENV;

    await writeFile(
      path.join(tempDir, ".env.local"),
      `${TEST_ENV_KEY}=loaded-from-dotenv-local\n`,
      "utf8",
    );

    loadWorkerEnvironment(tempDir, true);

    assert.equal(process.env[TEST_ENV_KEY], "loaded-from-dotenv-local");
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});
