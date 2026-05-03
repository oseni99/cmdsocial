import assert from "node:assert/strict";
import test from "node:test";

import {
  getExactDuplicatePublicationKey,
  getIntraBatchExactDuplicateKeys,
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
