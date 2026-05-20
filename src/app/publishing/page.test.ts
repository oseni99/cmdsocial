import assert from "node:assert/strict";
import test from "node:test";

import {
  buildPublishingHistoryRows,
  formatPublicationEventReasonCode,
  getPublicationDisplayTitle,
  getPublicationEventTransitionLabel,
  getPublicationHistoryStatusDetail,
  getPublishingQueueHealthHint,
} from "./page";

function createPublication(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    status: "scheduled",
    scheduledFor: new Date("2026-06-01T15:00:00.000Z"),
    scheduledTimezone: "America/Chicago",
    nextRetryAt: null,
    lastAttemptedAt: null,
    publishedAt: null,
    retryCount: 0,
    externalPostId: null,
    lastErrorCode: null,
    lastErrorMessage: null,
    variantTitle: "Launch post",
    variantBody: "A shared post body for every destination.",
    variantPlatform: "x",
    contentItemId: 10,
    contentItemTitle: "Launch campaign",
    connectedAccountId: 100,
    connectionLabel: "Acme X",
    connectionStatus: "active",
    authorizationStatus: "active",
    latestAttempt: null,
    attemptCount: 0,
    recentEvents: [],
    ...overrides,
  } as never;
}

test("prefers a saved variant title when present", () => {
  assert.equal(
    getPublicationDisplayTitle({
      variantTitle: "LinkedIn launch note",
      contentItemTitle: "Fallback content title",
      variantBody: "This is the body preview that should not be used.",
    }),
    "LinkedIn launch note",
  );
});

test("falls back to content item title when the variant title is blank", () => {
  assert.equal(
    getPublicationDisplayTitle({
      variantTitle: "   ",
      contentItemTitle: "Source post title",
      variantBody: "This body preview should still be ignored.",
    }),
    "Source post title",
  );
});

test("uses a cleaned body preview when no title exists", () => {
  assert.equal(
    getPublicationDisplayTitle({
      variantTitle: null,
      contentItemTitle: null,
      variantBody: "   this is a test content\nwith extra spacing that should collapse   ",
    }),
    "this is a test content with extra spacing that should collapse",
  );
});

test("returns a truncated body preview for long untitled publications", () => {
  assert.equal(
    getPublicationDisplayTitle({
      variantTitle: null,
      contentItemTitle: "",
      variantBody:
        "This is a long publication body that should be shortened into a tidy preview when no title exists on the card.",
    }),
    "This is a long publication body that should be shortened into a tidy pr…",
  );
});

test("groups publications scheduled together into one publishing history row", () => {
  const rows = buildPublishingHistoryRows({
    activeSort: "recent",
    activeTab: "all",
    isReadOnly: false,
    owner: "Acme Team",
    publications: [
      createPublication({
        id: 1,
        variantPlatform: "x",
        connectedAccountId: 101,
        connectionLabel: "Acme X",
      }),
      createPublication({
        id: 2,
        variantPlatform: "tiktok",
        connectedAccountId: 102,
        connectionLabel: "Acme TikTok",
      }),
    ],
    query: "",
  });

  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0]?.publicationIds, [1, 2]);
  assert.deepEqual(rows[0]?.platforms, ["x", "tiktok"]);
  assert.equal(rows[0]?.status, "scheduled");
});

test("grouped publishing history uses groupId in open link when rows share a durable group id", () => {
  const groupId = "11111111-1111-4111-8111-111111111111";
  const shared = new Date("2026-06-01T15:00:00.000Z");
  const rows = buildPublishingHistoryRows({
    activeSort: "recent",
    activeTab: "all",
    isReadOnly: false,
    owner: "Acme Team",
    publications: [
      createPublication({
        id: 1,
        publishingHistoryGroupId: groupId,
        scheduledFor: shared,
      }),
      createPublication({
        id: 2,
        publishingHistoryGroupId: groupId,
        variantPlatform: "tiktok",
        connectedAccountId: 102,
        connectionLabel: "Acme TikTok",
        scheduledFor: shared,
      }),
    ],
    query: "",
  });

  assert.equal(rows.length, 1);
  assert.ok(rows[0]?.openHref?.includes(`groupId=${groupId}`), rows[0]?.openHref);
  assert.ok(!rows[0]?.openHref?.includes("bucket="));
});

test("grouped publishing history uses bucket open link when durable group ids are absent", () => {
  const shared = new Date("2026-06-01T15:00:00.000Z");
  const bucket = Math.floor(shared.getTime() / 300_000);
  const rows = buildPublishingHistoryRows({
    activeSort: "recent",
    activeTab: "all",
    isReadOnly: false,
    owner: "Acme Team",
    publications: [
      createPublication({
        id: 1,
        scheduledFor: shared,
      }),
      createPublication({
        id: 2,
        variantPlatform: "tiktok",
        connectedAccountId: 102,
        connectionLabel: "Acme TikTok",
        scheduledFor: shared,
      }),
    ],
    query: "",
  });

  assert.equal(rows.length, 1);
  assert.ok(rows[0]?.openHref?.includes(`bucket=${bucket}`));
  assert.ok(!rows[0]?.openHref?.includes("groupId="));
});

test("keeps separately scheduled publications as separate publishing history rows", () => {
  const rows = buildPublishingHistoryRows({
    activeSort: "recent",
    activeTab: "all",
    isReadOnly: false,
    owner: "Acme Team",
    publications: [
      createPublication({ id: 1 }),
      createPublication({
        id: 2,
        scheduledFor: new Date("2026-06-02T15:00:00.000Z"),
      }),
    ],
    query: "",
  });

  assert.equal(rows.length, 2);
});

test("uses durable publishing history group identity before scheduled-time bucketing", () => {
  const rows = buildPublishingHistoryRows({
    activeSort: "recent",
    activeTab: "all",
    isReadOnly: false,
    owner: "Acme Team",
    publications: [
      createPublication({
        id: 1,
        publishingHistoryGroupId: "11111111-1111-4111-8111-111111111111",
        scheduledFor: new Date("2026-06-01T15:00:00.000Z"),
      }),
      createPublication({
        id: 2,
        publishingHistoryGroupId: "22222222-2222-4222-8222-222222222222",
        scheduledFor: new Date("2026-06-01T15:01:00.000Z"),
      }),
    ],
    query: "",
  });

  assert.equal(rows.length, 2);
  assert.deepEqual(
    rows.map((row) => row.publicationIds),
    [[2], [1]],
  );
});

test("grouped publishing history rows surface channel-level attention states", () => {
  const rows = buildPublishingHistoryRows({
    activeSort: "recent",
    activeTab: "failed",
    isReadOnly: false,
    owner: "Acme Team",
    publications: [
      createPublication({
        id: 1,
        variantPlatform: "x",
        status: "published",
        publishedAt: new Date("2026-06-01T15:02:00.000Z"),
      }),
      createPublication({
        id: 2,
        variantPlatform: "tiktok",
        status: "failed",
        lastErrorMessage: "TikTok rejected this post.",
      }),
    ],
    query: "",
  });

  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.status, "failed");
  assert.equal(rows[0]?.statusDetail, "TikTok rejected this post.");
  assert.equal(rows[0]?.secondaryHref, "/content/10");
});

test("formats publication event reason codes into readable labels", () => {
  assert.equal(
    formatPublicationEventReasonCode("worker_reclaimed_stale_publication"),
    "Worker Reclaimed Stale Publication",
  );
});

test("formats publication event transitions with both statuses when available", () => {
  assert.equal(
    getPublicationEventTransitionLabel({
      fromStatus: "publishing",
      toStatus: "published",
    }),
    "publishing → published",
  );
});

test("formats publication event transitions without a from status for created rows", () => {
  assert.equal(
    getPublicationEventTransitionLabel({
      fromStatus: null,
      toStatus: "scheduled",
    }),
    "scheduled",
  );
});

test("history detail explains reconnect-needed publications inline", () => {
  assert.equal(
    getPublicationHistoryStatusDetail({
      status: "reconnect_needed",
      connectionLabel: "Acme LinkedIn",
      lastErrorMessage: null,
    }),
    "Acme LinkedIn needs to be reconnected before this post can continue.",
  );
});

test("history detail prefers the last failure message for failed publications", () => {
  assert.equal(
    getPublicationHistoryStatusDetail({
      status: "failed",
      connectionLabel: "Acme X",
      lastErrorMessage: "X rejected this post because the media upload timed out.",
      latestAttempt: { errorMessage: "Attempt error" },
    }),
    "X rejected this post because the media upload timed out.",
  );
});

test("history detail falls back to the pause event reason for canceled publications", () => {
  assert.equal(
    getPublicationHistoryStatusDetail({
      status: "canceled",
      connectionLabel: "Acme Instagram",
      lastErrorMessage: null,
      recentEvents: [{ reasonMessage: "A user paused this publication from the Publishing dashboard." }],
    }),
    "A user paused this publication from the Publishing dashboard.",
  );
});

test("queue health hint escalates stuck sends when items are stale", () => {
  assert.deepEqual(
    getPublishingQueueHealthHint({
      overdueScheduled: 0,
      stalePublishing: 2,
      activeWorkerCount: 1,
      staleWorkerCount: 0,
    }),
    {
      title: "Sending looks stuck",
      copy:
        "2 posts have been sending for too long. Open Publishing History and review the stuck items before they pile up.",
    },
  );
});

test("queue health hint uses singular stale-send grammar", () => {
  assert.deepEqual(
    getPublishingQueueHealthHint({
      overdueScheduled: 0,
      stalePublishing: 1,
      activeWorkerCount: 1,
      staleWorkerCount: 0,
    }),
    {
      title: "Sending looks stuck",
      copy:
        "1 post has been sending for too long. Open Publishing History and review the stuck items before they pile up.",
    },
  );
});

test("queue health hint escalates overdue scheduled posts when no worker is active", () => {
  assert.deepEqual(
    getPublishingQueueHealthHint({
      overdueScheduled: 1,
      stalePublishing: 0,
      activeWorkerCount: 0,
      staleWorkerCount: 1,
    }),
    {
      title: "Scheduled posts are waiting",
      copy:
        "1 scheduled post is overdue right now. Review the queue and get delivery moving again so these posts can go out.",
    },
  );
});

test("queue health hint stays quiet when queue health looks normal", () => {
  assert.equal(
    getPublishingQueueHealthHint({
      overdueScheduled: 0,
      stalePublishing: 0,
      activeWorkerCount: 1,
      staleWorkerCount: 0,
    }),
    null,
  );
});

test("queue health hint keeps stale-heartbeat wording user-facing", () => {
  assert.deepEqual(
    getPublishingQueueHealthHint({
      overdueScheduled: 0,
      stalePublishing: 0,
      activeWorkerCount: 0,
      staleWorkerCount: 1,
    }),
    {
      title: "Delivery looks paused",
      copy:
        "Publishing is quiet right now, but new scheduled posts may not move until delivery is active again. Check the queue before the next post is due.",
    },
  );
});
