import assert from "node:assert/strict";
import test from "node:test";
import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import {
  connectedAccounts,
  contentItems,
  publicationEvents,
  publishAttempts,
  providerAuthorizations,
  publications,
  variants,
  workspaces,
} from "@/lib/db/schema";
import {
  reconcileFacebookPageWebhookPayload,
  validateMetaWebhookVerifyToken,
  verifyMetaWebhookSignature,
} from "./facebook-webhooks";

test.after(async () => {
  await globalThis.__cmdSocialSql?.end({ timeout: 0 });
  globalThis.__cmdSocialSql = undefined;
  globalThis.__cmdSocialDb = undefined;
});

test("validates the Meta webhook verify token and signature", () => {
  const originalVerifyToken = process.env.META_WEBHOOK_VERIFY_TOKEN;
  const originalAppSecret = process.env.META_APP_SECRET;

  process.env.META_WEBHOOK_VERIFY_TOKEN = "meta-webhook-token";
  process.env.META_APP_SECRET = "meta-secret";

  try {
    const body = JSON.stringify({ object: "page" });
    const signature = createHmac("sha256", "meta-secret")
      .update(body)
      .digest("hex");

    assert.equal(validateMetaWebhookVerifyToken("meta-webhook-token"), true);
    assert.equal(validateMetaWebhookVerifyToken("wrong-token"), false);
    assert.equal(
      verifyMetaWebhookSignature({
        body,
        signatureHeader: `sha256=${signature}`,
      }),
      true,
    );
    assert.equal(
      verifyMetaWebhookSignature({
        body,
        signatureHeader: "sha256=deadbeef",
      }),
      false,
    );
  } finally {
    if (originalVerifyToken === undefined) {
      delete process.env.META_WEBHOOK_VERIFY_TOKEN;
    } else {
      process.env.META_WEBHOOK_VERIFY_TOKEN = originalVerifyToken;
    }

    if (originalAppSecret === undefined) {
      delete process.env.META_APP_SECRET;
    } else {
      process.env.META_APP_SECRET = originalAppSecret;
    }
  }
});

test("reconciles a Facebook feed publish confirmation idempotently", async () => {
  const db = getDb();
  const prefix = `facebook-webhook-${Date.now()}`;
  const scheduledFor = new Date(Date.now() - 10 * 60 * 1000);
  const workspaceRows = await db
    .select({ id: workspaces.id })
    .from(workspaces)
    .orderBy(workspaces.id)
    .limit(1);
  const workspaceId = workspaceRows[0]?.id;

  assert.ok(workspaceId, "Expected at least one workspace fixture for publishing tests.");

  const contentRows = await db
    .insert(contentItems)
    .values({
      workspaceId,
      title: null,
      body: `${prefix} body`,
      stage: "ready",
    })
    .returning({ id: contentItems.id });
  const contentItemId = contentRows[0].id;

  const authorizationRows = await db
    .insert(providerAuthorizations)
    .values({
      workspaceId,
      provider: "meta",
      providerUserId: `${prefix}-provider-user`,
      providerUserName: `${prefix} auth`,
      accessToken: "test-access-token",
      status: "active",
      scopes: [],
    })
    .returning({ id: providerAuthorizations.id });
  const authorizationId = authorizationRows[0].id;

  try {
    const variantRows = await db
      .insert(variants)
      .values({
        contentItemId,
        platform: "facebook",
        title: null,
        body: `${prefix} body`,
        status: "ready",
        validationIssues: [],
      })
      .returning({ id: variants.id });
    const variantId = variantRows[0].id;

    const connectedAccountRows = await db
    .insert(connectedAccounts)
      .values({
        workspaceId,
        providerAuthorizationId: authorizationId,
        platform: "facebook",
        accountType: "facebook_page",
        platformAccountId: `${prefix}-page-id`,
        userLabel: `${prefix}-page`,
        status: "active",
        metadata: {
          pageAccessToken: "page-token",
        },
      })
      .returning({ id: connectedAccounts.id });
    const connectedAccountId = connectedAccountRows[0].id;

    const publicationRows = await db
      .insert(publications)
      .values({
        variantId,
        connectedAccountId,
        titleSnapshot: null,
        bodySnapshot: `${prefix} body`,
        scheduledFor,
        status: "publishing",
        externalPostId: `${prefix}-post-id`,
      })
      .returning({ id: publications.id });
    const publicationId = publicationRows[0].id;

    const payload = {
      object: "page",
      entry: [
        {
          id: `${prefix}-page-id`,
          time: Date.now(),
          changes: [
            {
              field: "feed",
              value: {
                post_id: `${prefix}-post-id`,
                post: {
                  id: `${prefix}-post-id`,
                  is_published: true,
                },
              },
            },
          ],
        },
      ],
    };

    const firstResult = await reconcileFacebookPageWebhookPayload(payload);
    const secondResult = await reconcileFacebookPageWebhookPayload(payload);

    const publicationRowsAfter = await db
      .select({
        status: publications.status,
        publishedAt: publications.publishedAt,
        processingStartedAt: publications.processingStartedAt,
        processingWorkerId: publications.processingWorkerId,
      })
      .from(publications)
      .where(eq(publications.id, publicationId))
      .limit(1);

    const confirmationEvents = await db
      .select({
        reasonCode: publicationEvents.reasonCode,
      })
      .from(publicationEvents)
      .where(eq(publicationEvents.publicationId, publicationId));

    assert.equal(firstResult.handled, true);
    assert.equal(firstResult.matched, 1);
    assert.equal(firstResult.updated, 1);
    assert.equal(firstResult.confirmed, 1);
    assert.equal(secondResult.matched, 1);
    assert.equal(secondResult.updated, 0);
    assert.equal(secondResult.confirmed, 0);
    assert.equal(publicationRowsAfter[0]?.status, "published");
    assert.ok(publicationRowsAfter[0]?.publishedAt);
    assert.equal(publicationRowsAfter[0]?.processingStartedAt, null);
    assert.equal(publicationRowsAfter[0]?.processingWorkerId, null);
    assert.deepEqual(
      confirmationEvents.map((event) => event.reasonCode),
      ["facebook_feed_publish_confirmed"],
    );
  } finally {
    await db
      .delete(providerAuthorizations)
      .where(eq(providerAuthorizations.id, authorizationId));
    await db
      .delete(contentItems)
      .where(eq(contentItems.id, contentItemId));
  }
});

test("reconciles older Facebook video publications from the saved publish attempt post id", async () => {
  const db = getDb();
  const prefix = `facebook-webhook-video-${Date.now()}`;
  const scheduledFor = new Date(Date.now() - 10 * 60 * 1000);
  const workspaceRows = await db
    .select({ id: workspaces.id })
    .from(workspaces)
    .orderBy(workspaces.id)
    .limit(1);
  const workspaceId = workspaceRows[0]?.id;

  assert.ok(workspaceId, "Expected at least one workspace fixture for publishing tests.");

  const contentRows = await db
    .insert(contentItems)
    .values({
      workspaceId,
      title: null,
      body: `${prefix} body`,
      stage: "ready",
    })
    .returning({ id: contentItems.id });
  const contentItemId = contentRows[0].id;

  const authorizationRows = await db
    .insert(providerAuthorizations)
    .values({
      workspaceId,
      provider: "meta",
      providerUserId: `${prefix}-provider-user`,
      providerUserName: `${prefix} auth`,
      accessToken: "test-access-token",
      status: "active",
      scopes: [],
    })
    .returning({ id: providerAuthorizations.id });
  const authorizationId = authorizationRows[0].id;

  try {
    const variantRows = await db
      .insert(variants)
      .values({
        contentItemId,
        platform: "facebook",
        title: null,
        body: `${prefix} body`,
        status: "ready",
        validationIssues: [],
      })
      .returning({ id: variants.id });
    const variantId = variantRows[0].id;

    const connectedAccountRows = await db
      .insert(connectedAccounts)
      .values({
        workspaceId,
        providerAuthorizationId: authorizationId,
        platform: "facebook",
        accountType: "facebook_page",
        platformAccountId: `${prefix}-page-id`,
        userLabel: `${prefix}-page`,
        status: "active",
        metadata: {
          pageAccessToken: "page-token",
        },
      })
      .returning({ id: connectedAccounts.id });
    const connectedAccountId = connectedAccountRows[0].id;

    const publicationRows = await db
      .insert(publications)
      .values({
        variantId,
        connectedAccountId,
        titleSnapshot: null,
        bodySnapshot: `${prefix} body`,
        scheduledFor,
        status: "published",
        externalPostId: `${prefix}-video-id`,
        publishedAt: scheduledFor,
      })
      .returning({ id: publications.id });
    const publicationId = publicationRows[0].id;

    await db.insert(publishAttempts).values({
      publicationId,
      attemptNumber: 1,
      result: "success",
      workerId: `${prefix}-worker`,
      platformResponse: {
        externalPostId: `${prefix}-video-id`,
        providerResponse: {
          publishReel: {
            success: true,
            post_id: `${prefix}-feed-post-id`,
          },
        },
      },
    });

    const payload = {
      object: "page",
      entry: [
        {
          id: `${prefix}-page-id`,
          time: Date.now(),
          changes: [
            {
              field: "feed",
              value: {
                post_id: `${prefix}-feed-post-id`,
                post: {
                  id: `${prefix}-feed-post-id`,
                  is_published: true,
                },
              },
            },
          ],
        },
      ],
    };

    const result = await reconcileFacebookPageWebhookPayload(payload);

    const publicationRow = await db
      .select({
        status: publications.status,
        externalPostId: publications.externalPostId,
      })
      .from(publications)
      .where(eq(publications.id, publicationId))
      .limit(1);

    const confirmationEvents = await db
      .select({
        reasonCode: publicationEvents.reasonCode,
      })
      .from(publicationEvents)
      .where(eq(publicationEvents.publicationId, publicationId));

    assert.equal(result.handled, true);
    assert.equal(result.matched, 1);
    assert.equal(result.updated, 0);
    assert.equal(result.confirmed, 1);
    assert.equal(publicationRow[0]?.status, "published");
    assert.equal(publicationRow[0]?.externalPostId, `${prefix}-feed-post-id`);
    assert.deepEqual(
      confirmationEvents.map((event) => event.reasonCode),
      ["facebook_feed_publish_confirmed"],
    );
  } finally {
    await db
      .delete(providerAuthorizations)
      .where(eq(providerAuthorizations.id, authorizationId));
    await db
      .delete(contentItems)
      .where(eq(contentItems.id, contentItemId));
  }
});

test("reconciles Facebook feed confirmations when the webhook sends the raw post id", async () => {
  const db = getDb();
  const prefix = `facebook-webhook-prefixed-${Date.now()}`;
  const scheduledFor = new Date(Date.now() - 10 * 60 * 1000);
  const workspaceRows = await db
    .select({ id: workspaces.id })
    .from(workspaces)
    .orderBy(workspaces.id)
    .limit(1);
  const workspaceId = workspaceRows[0]?.id;

  assert.ok(workspaceId, "Expected at least one workspace fixture for publishing tests.");

  const contentRows = await db
    .insert(contentItems)
    .values({
      workspaceId,
      title: null,
      body: `${prefix} body`,
      stage: "ready",
    })
    .returning({ id: contentItems.id });
  const contentItemId = contentRows[0].id;

  const authorizationRows = await db
    .insert(providerAuthorizations)
    .values({
      workspaceId,
      provider: "meta",
      providerUserId: `${prefix}-provider-user`,
      providerUserName: `${prefix} auth`,
      accessToken: "test-access-token",
      status: "active",
      scopes: [],
    })
    .returning({ id: providerAuthorizations.id });
  const authorizationId = authorizationRows[0].id;

  try {
    const variantRows = await db
      .insert(variants)
      .values({
        contentItemId,
        platform: "facebook",
        title: null,
        body: `${prefix} body`,
        status: "ready",
        validationIssues: [],
      })
      .returning({ id: variants.id });
    const variantId = variantRows[0].id;

    const connectedAccountRows = await db
      .insert(connectedAccounts)
      .values({
        workspaceId,
        providerAuthorizationId: authorizationId,
        platform: "facebook",
        accountType: "facebook_page",
        platformAccountId: `${prefix}-page-id`,
        userLabel: `${prefix}-page`,
        status: "active",
        metadata: {
          pageAccessToken: "page-token",
        },
      })
      .returning({ id: connectedAccounts.id });
    const connectedAccountId = connectedAccountRows[0].id;

    const prefixedPostId = `${prefix}-page-id_${prefix}-post-id`;
    const publicationRows = await db
      .insert(publications)
      .values({
        variantId,
        connectedAccountId,
        titleSnapshot: null,
        bodySnapshot: `${prefix} body`,
        scheduledFor,
        status: "publishing",
        externalPostId: prefixedPostId,
      })
      .returning({ id: publications.id });
    const publicationId = publicationRows[0].id;

    const payload = {
      object: "page",
      entry: [
        {
          id: `${prefix}-page-id`,
          time: Date.now(),
          changes: [
            {
              field: "feed",
              value: {
                post_id: `${prefix}-post-id`,
                post: {
                  id: `${prefix}-post-id`,
                  is_published: true,
                },
              },
            },
          ],
        },
      ],
    };

    const result = await reconcileFacebookPageWebhookPayload(payload);

    const publicationRow = await db
      .select({
        status: publications.status,
        externalPostId: publications.externalPostId,
      })
      .from(publications)
      .where(eq(publications.id, publicationId))
      .limit(1);

    assert.equal(result.handled, true);
    assert.equal(result.matched, 1);
    assert.equal(result.updated, 1);
    assert.equal(result.confirmed, 1);
    assert.equal(publicationRow[0]?.status, "published");
    assert.equal(publicationRow[0]?.externalPostId, `${prefix}-post-id`);
  } finally {
    await db
      .delete(providerAuthorizations)
      .where(eq(providerAuthorizations.id, authorizationId));
    await db
      .delete(contentItems)
      .where(eq(contentItems.id, contentItemId));
  }
});

test("reconciles Facebook photo feed confirmations that use published=1", async () => {
  const db = getDb();
  const prefix = `facebook-webhook-photo-${Date.now()}`;
  const scheduledFor = new Date(Date.now() - 10 * 60 * 1000);
  const workspaceRows = await db
    .select({ id: workspaces.id })
    .from(workspaces)
    .orderBy(workspaces.id)
    .limit(1);
  const workspaceId = workspaceRows[0]?.id;

  assert.ok(workspaceId, "Expected at least one workspace fixture for publishing tests.");

  const contentRows = await db
    .insert(contentItems)
    .values({
      workspaceId,
      title: null,
      body: `${prefix} body`,
      stage: "ready",
    })
    .returning({ id: contentItems.id });
  const contentItemId = contentRows[0].id;

  const authorizationRows = await db
    .insert(providerAuthorizations)
    .values({
      workspaceId,
      provider: "meta",
      providerUserId: `${prefix}-provider-user`,
      providerUserName: `${prefix} auth`,
      accessToken: "test-access-token",
      status: "active",
      scopes: [],
    })
    .returning({ id: providerAuthorizations.id });
  const authorizationId = authorizationRows[0].id;

  try {
    const variantRows = await db
      .insert(variants)
      .values({
        contentItemId,
        platform: "facebook",
        title: null,
        body: `${prefix} body`,
        status: "ready",
        validationIssues: [],
      })
      .returning({ id: variants.id });
    const variantId = variantRows[0].id;

    const connectedAccountRows = await db
      .insert(connectedAccounts)
      .values({
        workspaceId,
        providerAuthorizationId: authorizationId,
        platform: "facebook",
        accountType: "facebook_page",
        platformAccountId: `${prefix}-page-id`,
        userLabel: `${prefix}-page`,
        status: "active",
        metadata: {
          pageAccessToken: "page-token",
        },
      })
      .returning({ id: connectedAccounts.id });
    const connectedAccountId = connectedAccountRows[0].id;

    const publicationRows = await db
      .insert(publications)
      .values({
        variantId,
        connectedAccountId,
        titleSnapshot: null,
        bodySnapshot: `${prefix} body`,
        scheduledFor,
        status: "published",
        externalPostId: `${prefix}-page-id_${prefix}-photo-post-id`,
        publishedAt: scheduledFor,
      })
      .returning({ id: publications.id });
    const publicationId = publicationRows[0].id;

    const payload = {
      object: "page",
      entry: [
        {
          id: `${prefix}-page-id`,
          time: Date.now(),
          changes: [
            {
              field: "feed",
              value: {
                post_id: `${prefix}-page-id_${prefix}-photo-post-id`,
                item: "photo",
                verb: "add",
                published: 1,
              },
            },
          ],
        },
      ],
    };

    const result = await reconcileFacebookPageWebhookPayload(payload);

    const confirmationEvents = await db
      .select({
        reasonCode: publicationEvents.reasonCode,
      })
      .from(publicationEvents)
      .where(eq(publicationEvents.publicationId, publicationId));

    assert.equal(result.handled, true);
    assert.equal(result.matched, 1);
    assert.equal(result.updated, 0);
    assert.equal(result.confirmed, 1);
    assert.deepEqual(
      confirmationEvents.map((event) => event.reasonCode),
      ["facebook_feed_publish_confirmed"],
    );
  } finally {
    await db
      .delete(providerAuthorizations)
      .where(eq(providerAuthorizations.id, authorizationId));
    await db
      .delete(contentItems)
      .where(eq(contentItems.id, contentItemId));
  }
});

test("reconciles Facebook video feed confirmations that use published=1", async () => {
  const db = getDb();
  const prefix = `facebook-webhook-video-feed-${Date.now()}`;
  const scheduledFor = new Date(Date.now() - 10 * 60 * 1000);
  const workspaceRows = await db
    .select({ id: workspaces.id })
    .from(workspaces)
    .orderBy(workspaces.id)
    .limit(1);
  const workspaceId = workspaceRows[0]?.id;

  assert.ok(workspaceId, "Expected at least one workspace fixture for publishing tests.");

  const contentRows = await db
    .insert(contentItems)
    .values({
      workspaceId,
      title: null,
      body: `${prefix} body`,
      stage: "ready",
    })
    .returning({ id: contentItems.id });
  const contentItemId = contentRows[0].id;

  const authorizationRows = await db
    .insert(providerAuthorizations)
    .values({
      workspaceId,
      provider: "meta",
      providerUserId: `${prefix}-provider-user`,
      providerUserName: `${prefix} auth`,
      accessToken: "test-access-token",
      status: "active",
      scopes: [],
    })
    .returning({ id: providerAuthorizations.id });
  const authorizationId = authorizationRows[0].id;

  try {
    const variantRows = await db
      .insert(variants)
      .values({
        contentItemId,
        platform: "facebook",
        title: null,
        body: `${prefix} body`,
        status: "ready",
        validationIssues: [],
      })
      .returning({ id: variants.id });
    const variantId = variantRows[0].id;

    const connectedAccountRows = await db
      .insert(connectedAccounts)
      .values({
        workspaceId,
        providerAuthorizationId: authorizationId,
        platform: "facebook",
        accountType: "facebook_page",
        platformAccountId: `${prefix}-page-id`,
        userLabel: `${prefix}-page`,
        status: "active",
        metadata: {
          pageAccessToken: "page-token",
        },
      })
      .returning({ id: connectedAccounts.id });
    const connectedAccountId = connectedAccountRows[0].id;

    const publicationRows = await db
      .insert(publications)
      .values({
        variantId,
        connectedAccountId,
        titleSnapshot: null,
        bodySnapshot: `${prefix} body`,
        scheduledFor,
        status: "published",
        externalPostId: `${prefix}-page-id_${prefix}-video-post-id`,
        publishedAt: scheduledFor,
      })
      .returning({ id: publications.id });
    const publicationId = publicationRows[0].id;

    const payload = {
      object: "page",
      entry: [
        {
          id: `${prefix}-page-id`,
          time: Date.now(),
          changes: [
            {
              field: "feed",
              value: {
                post_id: `${prefix}-page-id_${prefix}-video-post-id`,
                item: "video",
                verb: "add",
                published: 1,
                video_id: `${prefix}-video-id`,
              },
            },
          ],
        },
      ],
    };

    const result = await reconcileFacebookPageWebhookPayload(payload);

    const confirmationEvents = await db
      .select({
        reasonCode: publicationEvents.reasonCode,
      })
      .from(publicationEvents)
      .where(eq(publicationEvents.publicationId, publicationId));

    assert.equal(result.handled, true);
    assert.equal(result.matched, 1);
    assert.equal(result.updated, 0);
    assert.equal(result.confirmed, 1);
    assert.deepEqual(
      confirmationEvents.map((event) => event.reasonCode),
      ["facebook_feed_publish_confirmed"],
    );
  } finally {
    await db
      .delete(providerAuthorizations)
      .where(eq(providerAuthorizations.id, authorizationId));
    await db
      .delete(contentItems)
      .where(eq(contentItems.id, contentItemId));
  }
});
