import assert from "node:assert/strict";
import test from "node:test";
import { eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { providerWebhookEvents } from "@/lib/db/schema";
import {
  finalizeProviderWebhookEvent,
  recordProviderWebhookEvent,
} from "@/lib/publishing/provider-webhook-events";

test.after(async () => {
  await globalThis.__cmdSocialSql?.end({ timeout: 0 });
  globalThis.__cmdSocialSql = undefined;
  globalThis.__cmdSocialDb = undefined;
});

test("records and finalizes provider webhook events", async () => {
  const db = getDb();
  const received = await recordProviderWebhookEvent({
    provider: "meta",
    providerObject: "page",
    requestSignature: "sha256=testsig",
    body: JSON.stringify({ object: "page", entry: [] }),
    payload: { object: "page", entry: [] },
    metadata: { source: "test" },
  });

  await finalizeProviderWebhookEvent({
    webhookEventId: received.id,
    status: "handled",
    matchedCount: 1,
    updatedCount: 0,
    confirmedCount: 1,
    metadata: { source: "test", finalized: true },
  });

  const rows = await db
    .select({
      provider: providerWebhookEvents.provider,
      providerObject: providerWebhookEvents.providerObject,
      deliveryKey: providerWebhookEvents.deliveryKey,
      status: providerWebhookEvents.status,
      matchedCount: providerWebhookEvents.matchedCount,
      confirmedCount: providerWebhookEvents.confirmedCount,
      metadata: providerWebhookEvents.metadata,
      processedAt: providerWebhookEvents.processedAt,
    })
    .from(providerWebhookEvents)
    .where(eq(providerWebhookEvents.id, received.id))
    .limit(1);

  try {
    assert.equal(rows[0]?.provider, "meta");
    assert.equal(rows[0]?.providerObject, "page");
    assert.equal(rows[0]?.deliveryKey, received.deliveryKey);
    assert.equal(rows[0]?.status, "handled");
    assert.equal(rows[0]?.matchedCount, 1);
    assert.equal(rows[0]?.confirmedCount, 1);
    assert.deepEqual(rows[0]?.metadata, { source: "test", finalized: true });
    assert.ok(rows[0]?.processedAt);
  } finally {
    await db.delete(providerWebhookEvents).where(eq(providerWebhookEvents.id, received.id));
  }
});
