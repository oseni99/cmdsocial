import assert from "node:assert/strict";
import test from "node:test";

import { DatabaseUnavailableError, runSessionDbQuery } from "./session";

test("runSessionDbQuery wraps database failures in a database-unavailable error", async () => {
  await assert.rejects(
    () =>
      runSessionDbQuery(async () => {
        throw new Error("connect ECONNREFUSED 127.0.0.1:5432");
      }),
    (error: unknown) => {
      assert.equal(error instanceof DatabaseUnavailableError, true);
      assert.match(
        (error as Error).message,
        /Database unavailable\. Start Postgres with `pnpm db:up`, then run `pnpm db:setup`\./,
      );
      return true;
    },
  );
});

test("runSessionDbQuery leaves existing database-unavailable errors unchanged", async () => {
  const original = new DatabaseUnavailableError("Database unavailable. Custom hint.");

  await assert.rejects(
    () =>
      runSessionDbQuery(async () => {
        throw original;
      }),
    (error: unknown) => {
      assert.equal(error, original);
      return true;
    },
  );
});
