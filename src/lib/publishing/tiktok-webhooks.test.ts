import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import {
  connectedAccounts,
  contentItems,
  publicationEvents,
  publishAttempts,
  providerAuthorizations,
  publications,
  users,
  variants,
  workspaces,
} from "@/lib/db/schema";
import {
  reconcileTikTokWebhookPayload,
  verifyTikTokWebhookSignature,
} from "./tiktok-webhooks";

test.after(async () => {
  await globalThis.__cmdSocialSql?.end({ timeout: 0 });
  globalThis.__cmdSocialSql = undefined;
  globalThis.__cmdSocialDb = undefined;
});

test("verifies the TikTok webhook signature", () => {
  const originalClientSecret = process.env.TIKTOK_CLIENT_SECRET;
  process.env.TIKTOK_CLIENT_SECRET = "tiktok-secret";

  try {
    const body = JSON.stringify({
      event: "post.publish.complete",
      user_openid: "user-open-id",
      content: JSON.stringify({ publish_id: "publish-123" }),
    });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", "tiktok-secret")
      .update(`${timestamp}.${body}`)
      .digest("hex");

    assert.equal(
      verifyTikTokWebhookSignature({
        body,
        signatureHeader: `t=${timestamp},s=${signature}`,
      }),
      true,
    );
    assert.equal(
      verifyTikTokWebhookSignature({
        body,
        signatureHeader: `t=${timestamp},s=deadbeef`,
      }),
      false,
    );
  } finally {
    if (originalClientSecret === undefined) {
      delete process.env.TIKTOK_CLIENT_SECRET;
    } else {
      process.env.TIKTOK_CLIENT_SECRET = originalClientSecret;
    }
  }
});

test("reconciles a TikTok publish complete webhook idempotently", async () => {
  const db = getDb();
  const prefix = `tiktok-webhook-${Date.now()}`;
  const scheduledFor = new Date(Date.now() - 10 * 60 * 1000);
  const workspaceRows = await db
    .select({ id: workspaces.id })
    .from(workspaces)
    .orderBy(workspaces.id)
    .limit(1);
  const workspaceId =
    workspaceRows[0]?.id
    ?? (
      await db
        .insert(users)
        .values({
          email: `${prefix}@example.com`,
          displayName: prefix,
        })
        .returning({ id: users.id })
        .then(async (rows) =>
          db
            .insert(workspaces)
            .values({
              userId: rows[0].id,
              name: `${prefix}-workspace`,
            })
            .returning({ id: workspaces.id }),
        )
    )[0].id;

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
      provider: "tiktok",
      providerUserId: `${prefix}-provider-user`,
      providerUserName: `${prefix} auth`,
      accessToken: "test-access-token",
      refreshToken: "test-refresh-token",
      status: "active",
      scopes: ["video.publish"],
    })
    .returning({ id: providerAuthorizations.id });
  const authorizationId = authorizationRows[0].id;

  try {
    const variantRows = await db
      .insert(variants)
      .values({
        contentItemId,
        platform: "tiktok",
        title: null,
        body: `${prefix} body`,
        status: "ready",
        settings: {},
        validationIssues: [],
      })
      .returning({ id: variants.id });
    const variantId = variantRows[0].id;

    const connectedAccountRows = await db
      .insert(connectedAccounts)
      .values({
        workspaceId,
        providerAuthorizationId: authorizationId,
        platform: "tiktok",
        accountType: "tiktok_creator",
        platformAccountId: `${prefix}-open-id`,
        userLabel: `${prefix}-creator`,
        status: "active",
        metadata: {},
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
      })
      .returning({ id: publications.id });
    const publicationId = publicationRows[0].id;

    await db.insert(publishAttempts).values({
      publicationId,
      attemptNumber: 1,
      workerId: "queue-worker-test",
      result: "running",
      platformResponse: {
        providerResponse: {
          init: {
            data: {
              publish_id: `${prefix}-publish-id`,
            },
          },
        },
      },
    });

    const payload = {
      event: "post.publish.complete",
      user_openid: `${prefix}-open-id`,
      create_time: Math.floor(Date.now() / 1000),
      content: JSON.stringify({
        publish_id: `${prefix}-publish-id`,
        publish_type: "DIRECT_POST",
      }),
    };

    const firstResult = await reconcileTikTokWebhookPayload(payload);
    const secondResult = await reconcileTikTokWebhookPayload(payload);

    const publicationRowsAfter = await db
      .select({
        status: publications.status,
        externalPostId: publications.externalPostId,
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
    assert.equal(publicationRowsAfter[0]?.externalPostId, `${prefix}-publish-id`);
    assert.ok(publicationRowsAfter[0]?.publishedAt);
    assert.equal(publicationRowsAfter[0]?.processingStartedAt, null);
    assert.equal(publicationRowsAfter[0]?.processingWorkerId, null);
    assert.deepEqual(
      confirmationEvents.map((event) => event.reasonCode),
      ["tiktok_webhook_publish_confirmed"],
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
