import assert from "node:assert/strict";
import test from "node:test";

import { publicationBelongsToNextCluster } from "./queue-read-model";

const t = new Date("2026-06-01T15:00:00.000Z");

test("next cluster uses publishing history group when anchor has a group id", () => {
  const g1 = "11111111-1111-4111-8111-111111111111";
  const g2 = "22222222-2222-4222-8222-222222222222";

  assert.equal(
    publicationBelongsToNextCluster(
      {
        publishingHistoryGroupId: g1,
        contentItemId: 1,
        scheduledFor: t,
      },
      {
        publishingHistoryGroupId: g1,
        contentItemId: 1,
        scheduledFor: t,
      },
    ),
    true,
  );

  assert.equal(
    publicationBelongsToNextCluster(
      {
        publishingHistoryGroupId: g2,
        contentItemId: 1,
        scheduledFor: t,
      },
      {
        publishingHistoryGroupId: g1,
        contentItemId: 1,
        scheduledFor: t,
      },
    ),
    false,
  );
});

test("next cluster falls back to content and time when anchor has no group id", () => {
  assert.equal(
    publicationBelongsToNextCluster(
      {
        publishingHistoryGroupId: null,
        contentItemId: 1,
        scheduledFor: t,
      },
      {
        publishingHistoryGroupId: null,
        contentItemId: 1,
        scheduledFor: t,
      },
    ),
    true,
  );

  assert.equal(
    publicationBelongsToNextCluster(
      {
        publishingHistoryGroupId: null,
        contentItemId: 2,
        scheduledFor: t,
      },
      {
        publishingHistoryGroupId: null,
        contentItemId: 1,
        scheduledFor: t,
      },
    ),
    false,
  );
});
