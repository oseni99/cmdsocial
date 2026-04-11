import assert from "node:assert/strict";
import test from "node:test";

import { getBlockingXCrossAccountConflicts } from "./x-conflicts";

test("ignores published history on another X account", () => {
  const conflicts = getBlockingXCrossAccountConflicts(
    [
      {
        connectedAccountId: 17,
        accountLabel: "@theeoluwatosin",
        publicationStatus: "published",
      },
    ],
    [16],
  );

  assert.deepEqual(conflicts, []);
});

test("keeps blocking active queued X conflicts on another account", () => {
  const conflicts = getBlockingXCrossAccountConflicts(
    [
      {
        connectedAccountId: 17,
        accountLabel: "@theeoluwatosin",
        publicationStatus: "scheduled",
      },
      {
        connectedAccountId: 18,
        accountLabel: "@anotheracct",
        publicationStatus: "reconnect_needed",
      },
      {
        connectedAccountId: 19,
        accountLabel: "@oldacct",
        publicationStatus: "failed",
      },
    ],
    [16],
  );

  assert.deepEqual(conflicts, [
    {
      connectedAccountId: 17,
      accountLabel: "@theeoluwatosin",
      publicationStatus: "scheduled",
    },
    {
      connectedAccountId: 18,
      accountLabel: "@anotheracct",
      publicationStatus: "reconnect_needed",
    },
  ]);
});
