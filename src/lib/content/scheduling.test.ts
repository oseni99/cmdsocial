import assert from "node:assert/strict";
import test from "node:test";
import { eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import {
  connectedAccounts,
  contentItems,
  contentMedia,
  mediaAssets,
  publicationEvents,
  publicationMedia,
  publications,
  providerAuthorizations,
  users,
  variants,
  workspaces,
} from "@/lib/db/schema";
import { acceptSchedulingIntent, resolveSchedulingTimePreflight } from "./scheduling";

test.after(async () => {
  await globalThis.__cmdSocialSql?.end({ timeout: 0 });
  globalThis.__cmdSocialSql = undefined;
  globalThis.__cmdSocialDb = undefined;
});

async function createSchedulingFixture(prefix: string) {
  const db = getDb();
  const userRows = await db
    .insert(users)
    .values({
      email: `${prefix}@example.com`,
      displayName: `${prefix} user`,
    })
    .returning({ id: users.id });
  const userId = userRows[0].id;

  const workspaceRows = await db
    .insert(workspaces)
    .values({
      userId,
      name: `${prefix} workspace`,
      isDefault: false,
    })
    .returning({ id: workspaces.id });
  const workspaceId = workspaceRows[0].id;

  const contentRows = await db
    .insert(contentItems)
    .values({
      workspaceId,
      title: null,
      body: `${prefix} base body`,
      stage: "ready",
    })
    .returning({ id: contentItems.id });
  const contentItemId = contentRows[0].id;

  const authorizationRows = await db
    .insert(providerAuthorizations)
    .values({
      workspaceId,
      provider: "x",
      providerUserId: `${prefix}-provider-user`,
      providerUserName: `${prefix} auth`,
      accessToken: "test-access-token",
      status: "active",
      scopes: [],
    })
    .returning({ id: providerAuthorizations.id });
  const authorizationId = authorizationRows[0].id;

  const accountRows = await db
    .insert(connectedAccounts)
    .values({
      workspaceId,
      providerAuthorizationId: authorizationId,
      platform: "x",
      accountType: "x_account",
      platformAccountId: `${prefix}-platform-account`,
      userLabel: `${prefix} account`,
      status: "active",
    })
    .returning({ id: connectedAccounts.id });
  const connectedAccountId = accountRows[0].id;

  const variantRows = await db
    .insert(variants)
    .values({
      contentItemId,
      platform: "x",
      title: null,
      body: `${prefix} x body`,
      status: "ready",
      validationIssues: [],
    })
    .returning({ id: variants.id });
  const variantId = variantRows[0].id;

  const assetRows = await db
    .insert(mediaAssets)
    .values({
      workspaceId,
      kind: "image",
      status: "ready",
      storageKey: `workspaces/1/content/${contentItemId}/source-media/${prefix}.png`,
      originalFilename: `${prefix}.png`,
      mimeType: "image/png",
      byteSize: 1234,
      width: 1200,
      height: 630,
      metadata: { fixture: prefix },
    })
    .returning({ id: mediaAssets.id });
  const mediaAssetId = assetRows[0].id;

  await db.insert(contentMedia).values({
    contentItemId,
    mediaAssetId,
    sortOrder: 0,
  });

  return {
    authorizationId,
    connectedAccountId,
    contentItemId,
    mediaAssetId,
    userId,
    variantId,
    workspaceId,
  };
}

test("resolveSchedulingTimePreflight returns a UTC instant for valid workspace time", () => {
  const result = resolveSchedulingTimePreflight({
    publishDate: "2099-01-15",
    publishTime: "09:30",
    timezone: "America/Chicago",
  });

  assert.equal(result.ok, true);

  if (result.ok) {
    assert.equal(result.timezone, "America/Chicago");
    assert.equal(result.scheduledFor.toISOString(), "2099-01-15T15:30:00.000Z");
  }
});

test("resolveSchedulingTimePreflight returns wall-clock validation failures", () => {
  assert.deepEqual(
    resolveSchedulingTimePreflight({
      publishDate: "",
      publishTime: "09:30",
      timezone: "America/Chicago",
    }),
    {
      ok: false,
      code: "missing_schedule",
    },
  );

  assert.deepEqual(
    resolveSchedulingTimePreflight({
      publishDate: "2099-01-15",
      publishTime: "25:00",
      timezone: "America/Chicago",
    }),
    {
      ok: false,
      code: "invalid_time",
    },
  );
});

test("resolveSchedulingTimePreflight rejects times inside the minimum lead window", () => {
  const result = resolveSchedulingTimePreflight({
    publishDate: "2000-01-01",
    publishTime: "09:30",
    timezone: "America/Chicago",
  });

  assert.equal(result.ok, false);

  if (!result.ok) {
    assert.equal(result.code, "too_close");
    assert.equal(result.minimumLeadMinutes, 1);
  }
});

test("acceptSchedulingIntent creates publications with media snapshots and events", async () => {
  const db = getDb();
  const prefix = `test-scheduling-${Date.now()}`;
  const fixture = await createSchedulingFixture(prefix);
  const scheduledFor = new Date(Date.now() + 10 * 60 * 1000);

  try {
    const result = await acceptSchedulingIntent({
      contentItemId: fixture.contentItemId,
      scheduledFor,
      scheduledTimezone: "America/Chicago",
      targets: [
        {
          variantId: fixture.variantId,
          connectedAccountId: fixture.connectedAccountId,
          titleSnapshot: null,
          bodySnapshot: `${prefix} x body`,
        },
      ],
    });

    assert.equal(result.ok, true);
    assert.equal(result.createdPublicationCount, 1);
    assert.equal(result.duplicateTargetCount, 0);

    const publicationId = result.ok ? result.createdPublications[0]?.id : null;
    assert.ok(publicationId);

    const publicationRows = await db
      .select({
        status: publications.status,
        variantId: publications.variantId,
        connectedAccountId: publications.connectedAccountId,
        publishingHistoryGroupId: publications.publishingHistoryGroupId,
        bodySnapshot: publications.bodySnapshot,
        scheduledTimezone: publications.scheduledTimezone,
      })
      .from(publications)
      .where(eq(publications.id, publicationId))
      .limit(1);

    assert.deepEqual(publicationRows[0], {
      status: "scheduled",
      variantId: fixture.variantId,
      connectedAccountId: fixture.connectedAccountId,
      publishingHistoryGroupId: result.createdPublications[0]?.publishingHistoryGroupId,
      bodySnapshot: `${prefix} x body`,
      scheduledTimezone: "America/Chicago",
    });
    assert.match(publicationRows[0]?.publishingHistoryGroupId ?? "", /^[0-9a-f-]{36}$/);

    const mediaRows = await db
      .select({
        mediaAssetId: publicationMedia.mediaAssetId,
        storageKey: publicationMedia.storageKey,
        snapshotSource: publicationMedia.metadata,
      })
      .from(publicationMedia)
      .where(eq(publicationMedia.publicationId, publicationId));

    assert.equal(mediaRows.length, 1);
    assert.equal(mediaRows[0]?.mediaAssetId, fixture.mediaAssetId);
    assert.match(mediaRows[0]?.storageKey ?? "", new RegExp(`${prefix}\\.png$`));
    assert.equal(mediaRows[0]?.snapshotSource.snapshotSource, "content_media");

    const eventRows = await db
      .select({
        toStatus: publicationEvents.toStatus,
        reasonCode: publicationEvents.reasonCode,
      })
      .from(publicationEvents)
      .where(eq(publicationEvents.publicationId, publicationId));

    assert.deepEqual(eventRows, [
      {
        toStatus: "scheduled",
        reasonCode: "publication_scheduled",
      },
    ]);
  } finally {
    await db
      .delete(providerAuthorizations)
      .where(eq(providerAuthorizations.id, fixture.authorizationId));
    await db
      .delete(contentItems)
      .where(eq(contentItems.id, fixture.contentItemId));
    await db.delete(users).where(eq(users.id, fixture.userId));
  }
});

test("acceptSchedulingIntent skips exact duplicate targets", async () => {
  const db = getDb();
  const prefix = `test-scheduling-duplicate-${Date.now()}`;
  const fixture = await createSchedulingFixture(prefix);
  const scheduledFor = new Date(Date.now() + 20 * 60 * 1000);

  try {
    await db.insert(publications).values({
      variantId: fixture.variantId,
      connectedAccountId: fixture.connectedAccountId,
      titleSnapshot: null,
      bodySnapshot: `${prefix} x body`,
      scheduledFor,
      scheduledTimezone: "America/Chicago",
      status: "scheduled",
    });

    const result = await acceptSchedulingIntent({
      contentItemId: fixture.contentItemId,
      scheduledFor,
      scheduledTimezone: "America/Chicago",
      targets: [
        {
          variantId: fixture.variantId,
          connectedAccountId: fixture.connectedAccountId,
          titleSnapshot: null,
          bodySnapshot: `${prefix} x body`,
        },
      ],
    });

    assert.deepEqual(result, {
      ok: false,
      code: "all_targets_duplicate",
      duplicateTargetCount: 1,
      skippedTargets: [
        {
          code: "exact_duplicate",
          connectedAccountId: fixture.connectedAccountId,
          variantId: fixture.variantId,
        },
      ],
    });
  } finally {
    await db
      .delete(providerAuthorizations)
      .where(eq(providerAuthorizations.id, fixture.authorizationId));
    await db
      .delete(contentItems)
      .where(eq(contentItems.id, fixture.contentItemId));
    await db.delete(users).where(eq(users.id, fixture.userId));
  }
});

test("acceptSchedulingIntent schedules new targets while reporting duplicate targets", async () => {
  const db = getDb();
  const prefix = `test-scheduling-partial-${Date.now()}`;
  const fixture = await createSchedulingFixture(prefix);
  const scheduledFor = new Date(Date.now() + 30 * 60 * 1000);

  try {
    const secondAccountRows = await db
      .insert(connectedAccounts)
      .values({
        workspaceId: fixture.workspaceId,
        providerAuthorizationId: fixture.authorizationId,
        platform: "x",
        accountType: "x_account",
        platformAccountId: `${prefix}-platform-account-2`,
        userLabel: `${prefix} account 2`,
        status: "active",
      })
      .returning({ id: connectedAccounts.id });
    const secondConnectedAccountId = secondAccountRows[0].id;

    await db.insert(publications).values({
      variantId: fixture.variantId,
      connectedAccountId: fixture.connectedAccountId,
      titleSnapshot: null,
      bodySnapshot: `${prefix} x body`,
      scheduledFor,
      scheduledTimezone: "America/Chicago",
      status: "scheduled",
    });

    const result = await acceptSchedulingIntent({
      contentItemId: fixture.contentItemId,
      scheduledFor,
      scheduledTimezone: "America/Chicago",
      targets: [
        {
          variantId: fixture.variantId,
          connectedAccountId: fixture.connectedAccountId,
          titleSnapshot: null,
          bodySnapshot: `${prefix} x body`,
        },
        {
          variantId: fixture.variantId,
          connectedAccountId: secondConnectedAccountId,
          titleSnapshot: null,
          bodySnapshot: `${prefix} x body`,
        },
      ],
    });

    assert.equal(result.ok, true);

    if (!result.ok) {
      return;
    }

    assert.equal(result.createdPublicationCount, 1);
    assert.equal(result.createdPublications[0]?.connectedAccountId, secondConnectedAccountId);
    assert.equal(result.duplicateTargetCount, 1);
    assert.deepEqual(result.skippedTargets, [
      {
        code: "exact_duplicate",
        connectedAccountId: fixture.connectedAccountId,
        variantId: fixture.variantId,
      },
    ]);
  } finally {
    await db
      .delete(providerAuthorizations)
      .where(eq(providerAuthorizations.id, fixture.authorizationId));
    await db
      .delete(contentItems)
      .where(eq(contentItems.id, fixture.contentItemId));
    await db.delete(users).where(eq(users.id, fixture.userId));
  }
});

test("acceptSchedulingIntent dedupes intra-batch duplicate targets", async () => {
  const db = getDb();
  const prefix = `test-scheduling-intrabatch-${Date.now()}`;
  const fixture = await createSchedulingFixture(prefix);
  const scheduledFor = new Date(Date.now() + 40 * 60 * 1000);
  const target = {
    variantId: fixture.variantId,
    connectedAccountId: fixture.connectedAccountId,
    titleSnapshot: null,
    bodySnapshot: `${prefix} x body`,
  };

  try {
    const result = await acceptSchedulingIntent({
      contentItemId: fixture.contentItemId,
      scheduledFor,
      scheduledTimezone: "America/Chicago",
      targets: [target, target],
    });

    assert.equal(result.ok, true);

    if (!result.ok) {
      return;
    }

    assert.equal(result.createdPublicationCount, 1);
    assert.equal(result.duplicateTargetCount, 1);
    assert.deepEqual(result.skippedTargets, [
      {
        code: "exact_duplicate",
        connectedAccountId: fixture.connectedAccountId,
        variantId: fixture.variantId,
      },
    ]);
  } finally {
    await db
      .delete(publications)
      .where(eq(publications.variantId, fixture.variantId));
    await db
      .delete(providerAuthorizations)
      .where(eq(providerAuthorizations.id, fixture.authorizationId));
    await db
      .delete(contentItems)
      .where(eq(contentItems.id, fixture.contentItemId));
    await db.delete(users).where(eq(users.id, fixture.userId));
  }
});

test("acceptSchedulingIntent allows scheduling when only a canceled publication occupies the slot", async () => {
  const db = getDb();
  const prefix = `test-scheduling-after-cancel-${Date.now()}`;
  const fixture = await createSchedulingFixture(prefix);
  const scheduledFor = new Date(Date.now() + 50 * 60 * 1000);

  try {
    await db.insert(publications).values({
      variantId: fixture.variantId,
      connectedAccountId: fixture.connectedAccountId,
      titleSnapshot: null,
      bodySnapshot: `${prefix} x body`,
      scheduledFor,
      scheduledTimezone: "America/Chicago",
      status: "canceled",
    });

    const result = await acceptSchedulingIntent({
      contentItemId: fixture.contentItemId,
      scheduledFor,
      scheduledTimezone: "America/Chicago",
      targets: [
        {
          variantId: fixture.variantId,
          connectedAccountId: fixture.connectedAccountId,
          titleSnapshot: null,
          bodySnapshot: `${prefix} x body`,
        },
      ],
    });

    assert.equal(result.ok, true);

    if (!result.ok) {
      return;
    }

    assert.equal(result.createdPublicationCount, 1);
    assert.equal(result.duplicateTargetCount, 0);
    assert.deepEqual(result.skippedTargets, []);
  } finally {
    await db
      .delete(publications)
      .where(eq(publications.variantId, fixture.variantId));
    await db
      .delete(providerAuthorizations)
      .where(eq(providerAuthorizations.id, fixture.authorizationId));
    await db
      .delete(contentItems)
      .where(eq(contentItems.id, fixture.contentItemId));
    await db.delete(users).where(eq(users.id, fixture.userId));
  }
});
