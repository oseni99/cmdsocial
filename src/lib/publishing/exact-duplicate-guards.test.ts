import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  EXACT_DUPLICATE_PUBLICATION_INDEX_STATUSES,
  EXACT_DUPLICATE_PUBLICATION_UNIQUE_CONSTRAINT,
  getExactDuplicatePublicationKey,
  getIntraBatchExactDuplicateKeys,
  isExactDuplicatePublicationConstraintError,
} from "./exact-duplicate-guards";

test("exact duplicate keys stay stable per variant and account pair", () => {
  assert.equal(
    getExactDuplicatePublicationKey({
      variantId: 42,
      connectedAccountId: 7,
    }),
    "42:7",
  );
});

test("intra-batch duplicate detection finds repeated variant-account pairs", () => {
  const duplicates = getIntraBatchExactDuplicateKeys([
    { variantId: 11, connectedAccountId: 3 },
    { variantId: 11, connectedAccountId: 3 },
    { variantId: 11, connectedAccountId: 4 },
    { variantId: 12, connectedAccountId: 3 },
    { variantId: 12, connectedAccountId: 3 },
  ]);

  assert.deepEqual(Array.from(duplicates).sort(), ["11:3", "12:3"]);
});

test("exact-duplicate constraint detector recognizes Postgres unique-violation shape", () => {
  assert.equal(
    isExactDuplicatePublicationConstraintError({
      code: "23505",
      constraint: EXACT_DUPLICATE_PUBLICATION_UNIQUE_CONSTRAINT,
      message: "duplicate key value violates unique constraint",
    }),
    true,
  );

  assert.equal(
    isExactDuplicatePublicationConstraintError({
      code: "23505",
      constraint_name: EXACT_DUPLICATE_PUBLICATION_UNIQUE_CONSTRAINT,
      message: "duplicate key value violates unique constraint",
    }),
    true,
  );

  assert.equal(
    isExactDuplicatePublicationConstraintError({
      code: "23505",
      constraint: "some_other_unique_index",
      constraint_name: "some_other_unique_index",
      message: "duplicate key value violates unique constraint",
    }),
    false,
  );

  assert.equal(isExactDuplicatePublicationConstraintError(null), false);
  assert.equal(isExactDuplicatePublicationConstraintError("not an error"), false);
});

test("exact-duplicate constraint name matches the migration that creates it", () => {
  const migrationsDir = path.join(process.cwd(), "drizzle");
  const migrationFile = readdirSync(migrationsDir).find(
    (entry) => entry.endsWith("_publications_exact_duplicate_unique.sql"),
  );

  assert.ok(
    migrationFile,
    "Expected a drizzle migration that creates the publications exact-duplicate unique index.",
  );

  const migrationSql = readFileSync(path.join(migrationsDir, migrationFile!), "utf8");

  assert.match(
    migrationSql,
    new RegExp(`CREATE\\s+UNIQUE\\s+INDEX[^"]*"${EXACT_DUPLICATE_PUBLICATION_UNIQUE_CONSTRAINT}"`, "i"),
    "Migration must create the exact unique index name the catch handlers detect.",
  );

  for (const status of EXACT_DUPLICATE_PUBLICATION_INDEX_STATUSES) {
    assert.match(
      migrationSql,
      new RegExp(`'${status}'`),
      `Migration partial index must include status "${status}" so duplicate detection stays aligned.`,
    );
  }
});
