import assert from "node:assert/strict";
import test from "node:test";
import { eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import {
  connectedAccounts,
  contentItems,
  providerAuthorizations,
  publications,
  users,
  variants,
  workspaces,
} from "@/lib/db/schema";

import {
  getPublishingHistoryGroupCount,
  getPublishingHistoryRows,
  getPublishingHistoryTabCounts,
} from "./queries";

const prefix = `queries-test-${process.pid}-${Date.now()}`;

let workspaceId: number;
let connectedAccountId: number;
let contentItemId: number;
let providerAuthorizationId: number;
let variantId: number;
let userId: number;

test.before(async () => {
  const db = getDb();

  const [user] = await db
    .insert(users)
    .values({ email: `${prefix}@example.com`, displayName: "Test" })
    .returning({ id: users.id });

  userId = user!.id;

  const [workspace] = await db
    .insert(workspaces)
    .values({ userId, name: `${prefix}-ws` })
    .returning({ id: workspaces.id });

  workspaceId = workspace!.id;

  const [auth] = await db
    .insert(providerAuthorizations)
    .values({
      workspaceId,
      provider: "x",
      providerUserId: `${prefix}-x-user`,
      status: "active",
    })
    .returning({ id: providerAuthorizations.id });
  providerAuthorizationId = auth!.id;

  const [account] = await db
    .insert(connectedAccounts)
    .values({
      workspaceId,
      providerAuthorizationId: auth!.id,
      platform: "x",
      accountType: "x_account",
      platformAccountId: `${prefix}-x-acct`,
      userLabel: `${prefix} X Account`,
      status: "active",
    })
    .returning({ id: connectedAccounts.id });

  connectedAccountId = account!.id;

  const [item] = await db
    .insert(contentItems)
    .values({ workspaceId, title: `${prefix} content`, body: "Test body" })
    .returning({ id: contentItems.id });

  contentItemId = item!.id;

  const [variant] = await db
    .insert(variants)
    .values({
      contentItemId,
      platform: "x",
      body: "Test variant body",
      status: "ready",
    })
    .returning({ id: variants.id });

  variantId = variant!.id;
});

test.after(async () => {
  const db = getDb();
  await db.delete(publications).where(eq(publications.variantId, variantId));
  await db.delete(variants).where(eq(variants.id, variantId));
  await db.delete(contentItems).where(eq(contentItems.id, contentItemId));
  await db.delete(connectedAccounts).where(eq(connectedAccounts.id, connectedAccountId));
  await db.delete(users).where(eq(users.id, userId));
  await globalThis.__cmdSocialSql?.end({ timeout: 0 });
  globalThis.__cmdSocialSql = undefined;
  globalThis.__cmdSocialDb = undefined;
});

async function insertPublication(overrides: Record<string, unknown> = {}) {
  const db = getDb();
  const [pub] = await db
    .insert(publications)
    .values({
      variantId,
      connectedAccountId,
      titleSnapshot: "Test title",
      bodySnapshot: "Test body snapshot",
      scheduledFor: new Date("2026-06-01T15:00:00.000Z"),
      scheduledTimezone: "America/Chicago",
      status: "scheduled",
      ...overrides,
    })
    .returning({ id: publications.id });
  return pub!.id;
}

test("getPublishingHistoryTabCounts returns correct counts per status", async () => {
  const scheduledId = await insertPublication({ status: "scheduled" });
  const publishedId = await insertPublication({
    status: "published",
    scheduledFor: new Date("2026-06-01T16:00:00.000Z"),
    publishedAt: new Date("2026-06-01T16:01:00.000Z"),
  });
  const failedId = await insertPublication({
    status: "failed",
    scheduledFor: new Date("2026-06-01T17:00:00.000Z"),
  });
  const canceledId = await insertPublication({
    status: "canceled",
    scheduledFor: new Date("2026-06-01T18:00:00.000Z"),
  });

  try {
    const counts = await getPublishingHistoryTabCounts(workspaceId);

    assert.equal(counts.scheduled, 1);
    assert.equal(counts.published, 1);
    assert.equal(counts.failed, 1);
    assert.equal(counts.paused, 1);
    assert.equal(counts.all, 4);
    assert.equal(counts.sending, 0);
  } finally {
    const db = getDb();
    for (const id of [scheduledId, publishedId, failedId, canceledId]) {
      await db.delete(publications).where(eq(publications.id, id));
    }
  }
});

test("getPublishingHistoryRows filters by status tab", async () => {
  const scheduledId = await insertPublication({ status: "scheduled" });
  const publishedId = await insertPublication({
    status: "published",
    scheduledFor: new Date("2026-06-01T16:00:00.000Z"),
    publishedAt: new Date("2026-06-01T16:01:00.000Z"),
  });

  try {
    const rows = await getPublishingHistoryRows({
      workspaceId,
      status: "scheduled",
    });

    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.status, "scheduled");

    const allRows = await getPublishingHistoryRows({
      workspaceId,
      status: "all",
    });

    assert.equal(allRows.length, 2);
  } finally {
    const db = getDb();
    await db.delete(publications).where(eq(publications.id, scheduledId));
    await db.delete(publications).where(eq(publications.id, publishedId));
  }
});

test("getPublishingHistoryRows filters by search query", async () => {
  const matchId = await insertPublication({
    titleSnapshot: "Launch announcement",
    bodySnapshot: "We are launching today",
  });
  const noMatchId = await insertPublication({
    titleSnapshot: "Unrelated post",
    bodySnapshot: "Nothing relevant here",
    scheduledFor: new Date("2026-06-01T16:00:00.000Z"),
  });

  try {
    const rows = await getPublishingHistoryRows({
      workspaceId,
      q: "launch",
    });

    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.variantTitle, "Launch announcement");
  } finally {
    const db = getDb();
    await db.delete(publications).where(eq(publications.id, matchId));
    await db.delete(publications).where(eq(publications.id, noMatchId));
  }
});

test("getPublishingHistoryGroupCount respects the search query", async () => {
  const matchId = await insertPublication({
    titleSnapshot: "Alpha unique token xyz",
    bodySnapshot: "Body one",
  });
  const noMatchId = await insertPublication({
    titleSnapshot: "Other",
    bodySnapshot: "Nothing",
    scheduledFor: new Date("2026-06-01T16:00:00.000Z"),
  });

  try {
    const count = await getPublishingHistoryGroupCount({
      workspaceId,
      status: "all",
      q: "unique token xyz",
    });

    assert.equal(count, 1);
  } finally {
    const db = getDb();
    await db.delete(publications).where(eq(publications.id, matchId));
    await db.delete(publications).where(eq(publications.id, noMatchId));
  }
});

test("getPublishingHistoryRows sorts by scheduled time", async () => {
  const earlyId = await insertPublication({
    scheduledFor: new Date("2026-06-01T10:00:00.000Z"),
    titleSnapshot: "Early post",
  });
  const lateId = await insertPublication({
    scheduledFor: new Date("2026-06-01T20:00:00.000Z"),
    titleSnapshot: "Late post",
  });

  try {
    const recentFirst = await getPublishingHistoryRows({
      workspaceId,
      sort: "recent",
    });

    assert.equal(recentFirst[0]?.variantTitle, "Late post");
    assert.equal(recentFirst[1]?.variantTitle, "Early post");

    const oldestFirst = await getPublishingHistoryRows({
      workspaceId,
      sort: "oldest",
    });

    assert.equal(oldestFirst[0]?.variantTitle, "Early post");
    assert.equal(oldestFirst[1]?.variantTitle, "Late post");
  } finally {
    const db = getDb();
    await db.delete(publications).where(eq(publications.id, earlyId));
    await db.delete(publications).where(eq(publications.id, lateId));
  }
});

test("getPublishingHistoryRows respects limit and offset", async () => {
  const ids: number[] = [];
  for (let i = 0; i < 3; i++) {
    ids.push(
      await insertPublication({
        scheduledFor: new Date(`2026-06-0${i + 1}T15:00:00.000Z`),
        titleSnapshot: `Post ${i}`,
      }),
    );
  }

  try {
    const page1 = await getPublishingHistoryRows({
      workspaceId,
      sort: "oldest",
      limit: 2,
      offset: 0,
    });

    assert.equal(page1.length, 2);

    const page2 = await getPublishingHistoryRows({
      workspaceId,
      sort: "oldest",
      limit: 2,
      offset: 2,
    });

    assert.equal(page2.length, 1);
  } finally {
    const db = getDb();
    for (const id of ids) {
      await db.delete(publications).where(eq(publications.id, id));
    }
  }
});

test("getPublishingHistoryRows maps failed tab to include reconnect_needed", async () => {
  const failedId = await insertPublication({ status: "failed" });
  const reconnectId = await insertPublication({
    status: "reconnect_needed",
    scheduledFor: new Date("2026-06-01T16:00:00.000Z"),
  });

  try {
    const rows = await getPublishingHistoryRows({
      workspaceId,
      status: "failed",
    });

    assert.equal(rows.length, 2);
    const statuses = rows.map((r) => r.status).sort();
    assert.deepEqual(statuses, ["failed", "reconnect_needed"]);
  } finally {
    const db = getDb();
    await db.delete(publications).where(eq(publications.id, failedId));
    await db.delete(publications).where(eq(publications.id, reconnectId));
  }
});

test("grouped history pagination keeps one history group on the same page", async () => {
  const db = getDb();
  const sharedTime = new Date("2026-06-10T12:00:00.000Z");

  const [auth2] = await db
    .insert(providerAuthorizations)
    .values({
      workspaceId,
      provider: "linkedin",
      providerUserId: `${prefix}-li-user`,
      status: "active",
    })
    .returning({ id: providerAuthorizations.id });

  const [account2] = await db
    .insert(connectedAccounts)
    .values({
      workspaceId,
      providerAuthorizationId: auth2!.id,
      platform: "linkedin",
      accountType: "linkedin_member",
      platformAccountId: `${prefix}-li-acct`,
      userLabel: `${prefix} LI`,
      status: "active",
    })
    .returning({ id: connectedAccounts.id });

  const [variant2] = await db
    .insert(variants)
    .values({
      contentItemId,
      platform: "linkedin",
      body: "LinkedIn variant",
      status: "ready",
    })
    .returning({ id: variants.id });

  const pub1Id = await insertPublication({ scheduledFor: sharedTime });
  const pub2Id = await insertPublication({
    variantId: variant2!.id,
    connectedAccountId: account2!.id,
    scheduledFor: sharedTime,
  });

  try {
    assert.equal(await getPublishingHistoryGroupCount({ workspaceId, status: "all" }), 1);

    const page = await getPublishingHistoryRows({
      workspaceId,
      sort: "recent",
      limit: 1,
      offset: 0,
      historyGroupPagination: true,
    });

    assert.equal(page.length, 2);
    assert.deepEqual(
      page.map((row) => row.id).sort((a, b) => a - b),
      [pub1Id, pub2Id].sort((a, b) => a - b),
    );
  } finally {
    await db.delete(publications).where(eq(publications.id, pub1Id));
    await db.delete(publications).where(eq(publications.id, pub2Id));
    await db.delete(variants).where(eq(variants.id, variant2!.id));
    await db.delete(connectedAccounts).where(eq(connectedAccounts.id, account2!.id));
    await db.delete(providerAuthorizations).where(eq(providerAuthorizations.id, auth2!.id));
  }
});

test("durable publishing history group identity separates close scheduling intents", async () => {
  const db = getDb();
  const sharedTime = new Date("2026-06-11T12:00:00.000Z");
  const firstGroupId = "11111111-1111-4111-8111-111111111111";
  const secondGroupId = "22222222-2222-4222-8222-222222222222";

  const [account2] = await db
    .insert(connectedAccounts)
    .values({
      workspaceId,
      providerAuthorizationId,
      platform: "x",
      accountType: "x_account",
      platformAccountId: `${prefix}-x-second-close-intent`,
      userLabel: `${prefix} X second`,
      status: "active",
    })
    .returning({ id: connectedAccounts.id });

  const pub1Id = await insertPublication({
    publishingHistoryGroupId: firstGroupId,
    scheduledFor: sharedTime,
  });
  const pub2Id = await insertPublication({
    publishingHistoryGroupId: secondGroupId,
    connectedAccountId: account2!.id,
    scheduledFor: sharedTime,
  });

  try {
    assert.equal(await getPublishingHistoryGroupCount({ workspaceId, status: "all" }), 2);

    const page1 = await getPublishingHistoryRows({
      workspaceId,
      sort: "oldest",
      limit: 1,
      offset: 0,
      historyGroupPagination: true,
    });
    const page2 = await getPublishingHistoryRows({
      workspaceId,
      sort: "oldest",
      limit: 1,
      offset: 1,
      historyGroupPagination: true,
    });

    assert.equal(page1.length, 1);
    assert.equal(page2.length, 1);
    assert.notEqual(page1[0]?.publishingHistoryGroupId, page2[0]?.publishingHistoryGroupId);
  } finally {
    await db.delete(publications).where(eq(publications.id, pub1Id));
    await db.delete(publications).where(eq(publications.id, pub2Id));
    await db.delete(connectedAccounts).where(eq(connectedAccounts.id, account2!.id));
  }
});

test("grouped history pagination search returns every delivery in a matched group", async () => {
  const db = getDb();
  const sharedTime = new Date("2026-06-13T12:00:00.000Z");
  const groupId = "44444444-4444-4444-8444-444444444444";

  const [auth2] = await db
    .insert(providerAuthorizations)
    .values({
      workspaceId,
      provider: "linkedin",
      providerUserId: `${prefix}-li-user-search`,
      status: "active",
    })
    .returning({ id: providerAuthorizations.id });

  const [account2] = await db
    .insert(connectedAccounts)
    .values({
      workspaceId,
      providerAuthorizationId: auth2!.id,
      platform: "linkedin",
      accountType: "linkedin_member",
      platformAccountId: `${prefix}-li-acct-search`,
      userLabel: `${prefix} LI search`,
      status: "active",
    })
    .returning({ id: connectedAccounts.id });

  const [variant2] = await db
    .insert(variants)
    .values({
      contentItemId,
      platform: "linkedin",
      body: "LinkedIn variant search",
      status: "ready",
    })
    .returning({ id: variants.id });

  const matchId = await insertPublication({
    publishingHistoryGroupId: groupId,
    scheduledFor: sharedTime,
    titleSnapshot: "Holiday promo alpha",
    bodySnapshot: "Details inside",
  });
  const noMatchId = await insertPublication({
    variantId: variant2!.id,
    connectedAccountId: account2!.id,
    publishingHistoryGroupId: groupId,
    scheduledFor: sharedTime,
    titleSnapshot: "Other channel copy",
    bodySnapshot: "Revenue memo alpha",
  });

  try {
    const count = await getPublishingHistoryGroupCount({
      workspaceId,
      status: "all",
      q: "holiday",
    });
    assert.equal(count, 1);

    const rows = await getPublishingHistoryRows({
      workspaceId,
      status: "all",
      q: "holiday",
      sort: "recent",
      limit: 10,
      offset: 0,
      historyGroupPagination: true,
    });

    assert.deepEqual(
      rows.map((row) => row.id).sort((a, b) => a - b),
      [matchId, noMatchId].sort((a, b) => a - b),
    );
  } finally {
    await db.delete(publications).where(eq(publications.id, matchId));
    await db.delete(publications).where(eq(publications.id, noMatchId));
    await db.delete(variants).where(eq(variants.id, variant2!.id));
    await db.delete(connectedAccounts).where(eq(connectedAccounts.id, account2!.id));
    await db.delete(providerAuthorizations).where(eq(providerAuthorizations.id, auth2!.id));
  }
});

test("grouped history pagination on scheduled tab returns every delivery in a scheduled group", async () => {
  const db = getDb();
  const sharedTime = new Date("2026-06-14T12:00:00.000Z");
  const groupId = "55555555-5555-4555-8555-555555555555";

  const [auth2] = await db
    .insert(providerAuthorizations)
    .values({
      workspaceId,
      provider: "linkedin",
      providerUserId: `${prefix}-li-user-mixed-sched`,
      status: "active",
    })
    .returning({ id: providerAuthorizations.id });

  const [account2] = await db
    .insert(connectedAccounts)
    .values({
      workspaceId,
      providerAuthorizationId: auth2!.id,
      platform: "linkedin",
      accountType: "linkedin_member",
      platformAccountId: `${prefix}-li-acct-mixed-sched`,
      userLabel: `${prefix} LI mixed sched`,
      status: "active",
    })
    .returning({ id: connectedAccounts.id });

  const [variant2] = await db
    .insert(variants)
    .values({
      contentItemId,
      platform: "linkedin",
      body: "LinkedIn variant mixed sched",
      status: "ready",
    })
    .returning({ id: variants.id });

  const scheduledId = await insertPublication({
    publishingHistoryGroupId: groupId,
    status: "scheduled",
    scheduledFor: sharedTime,
  });
  const canceledId = await insertPublication({
    variantId: variant2!.id,
    connectedAccountId: account2!.id,
    publishingHistoryGroupId: groupId,
    status: "canceled",
    scheduledFor: sharedTime,
  });

  try {
    const rows = await getPublishingHistoryRows({
      workspaceId,
      status: "scheduled",
      sort: "recent",
      limit: 10,
      offset: 0,
      historyGroupPagination: true,
    });

    assert.deepEqual(
      rows.map((row) => row.id).sort((a, b) => a - b),
      [scheduledId, canceledId].sort((a, b) => a - b),
    );
  } finally {
    await db.delete(publications).where(eq(publications.id, scheduledId));
    await db.delete(publications).where(eq(publications.id, canceledId));
    await db.delete(variants).where(eq(variants.id, variant2!.id));
    await db.delete(connectedAccounts).where(eq(connectedAccounts.id, account2!.id));
    await db.delete(providerAuthorizations).where(eq(providerAuthorizations.id, auth2!.id));
  }
});

test("failed grouped history tab returns every delivery in a mixed-outcome group", async () => {
  const db = getDb();
  const sharedTime = new Date("2026-06-12T12:00:00.000Z");
  const groupId = "33333333-3333-4333-8333-333333333333";

  const [account2] = await db
    .insert(connectedAccounts)
    .values({
      workspaceId,
      providerAuthorizationId,
      platform: "x",
      accountType: "x_account",
      platformAccountId: `${prefix}-x-mixed-outcome`,
      userLabel: `${prefix} X mixed`,
      status: "active",
    })
    .returning({ id: connectedAccounts.id });

  const publishedId = await insertPublication({
    publishingHistoryGroupId: groupId,
    status: "published",
    scheduledFor: sharedTime,
    publishedAt: new Date("2026-06-12T12:01:00.000Z"),
  });
  const failedId = await insertPublication({
    publishingHistoryGroupId: groupId,
    connectedAccountId: account2!.id,
    status: "failed",
    scheduledFor: sharedTime,
  });

  try {
    const counts = await getPublishingHistoryTabCounts(workspaceId);

    assert.equal(counts.all, 1);
    assert.equal(counts.failed, 1);
    assert.equal(counts.published, 0);

    const failedRows = await getPublishingHistoryRows({
      workspaceId,
      status: "failed",
      sort: "recent",
      limit: 1,
      offset: 0,
      historyGroupPagination: true,
    });

    assert.deepEqual(
      failedRows.map((row) => row.id).sort((a, b) => a - b),
      [publishedId, failedId].sort((a, b) => a - b),
    );
  } finally {
    await db.delete(publications).where(eq(publications.id, publishedId));
    await db.delete(publications).where(eq(publications.id, failedId));
    await db.delete(connectedAccounts).where(eq(connectedAccounts.id, account2!.id));
  }
});
