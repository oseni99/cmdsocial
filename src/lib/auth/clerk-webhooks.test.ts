import assert from "node:assert/strict";
import test from "node:test";
import { eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { users } from "@/lib/db/schema";

import { findOrCreateClerkUser } from "./accounts";
import { handleClerkWebhookEvent } from "./clerk-webhooks";

test.after(async () => {
  await globalThis.__cmdSocialSql?.end({ timeout: 0 });
  globalThis.__cmdSocialSql = undefined;
  globalThis.__cmdSocialDb = undefined;
});

test("Clerk user.updated fills a missing local display name without changing email", async () => {
  const db = getDb();
  const prefix = `clerk-webhook-update-${process.pid}-${Date.now()}`;
  const email = `${prefix}@example.com`;
  const result = await findOrCreateClerkUser({
    clerkUserId: `${prefix}-clerk`,
    displayName: null,
    email,
    emailVerifiedAt: new Date("2026-05-09T12:00:00.000Z"),
  });

  try {
    const webhookResult = await handleClerkWebhookEvent({
      type: "user.updated",
      data: {
        id: `${prefix}-clerk`,
        first_name: "Updated",
        last_name: "Creator",
        primary_email_address_id: `${prefix}-email`,
        email_addresses: [
          {
            id: `${prefix}-email`,
            email_address: `changed-${email}`,
            verification: { status: "verified" },
          },
        ],
      },
    });

    assert.equal(webhookResult.action, "updated");

    const rows = await db
      .select({
        email: users.email,
        displayName: users.displayName,
      })
      .from(users)
      .where(eq(users.id, result.userId))
      .limit(1);

    assert.equal(rows[0]?.email, email);
    assert.equal(rows[0]?.displayName, "Updated Creator");
  } finally {
    await db.delete(users).where(eq(users.id, result.userId));
  }
});

test("Clerk user.deleted deactivates the local account and blocks relinking", async () => {
  const db = getDb();
  const prefix = `clerk-webhook-delete-${process.pid}-${Date.now()}`;
  const email = `${prefix}@example.com`;
  const result = await findOrCreateClerkUser({
    clerkUserId: `${prefix}-clerk`,
    displayName: "Delete Me",
    email,
    emailVerifiedAt: new Date("2026-05-09T12:00:00.000Z"),
  });

  try {
    const webhookResult = await handleClerkWebhookEvent({
      type: "user.deleted",
      data: {
        id: `${prefix}-clerk`,
      },
    });

    assert.equal(webhookResult.action, "deactivated");

    const rows = await db
      .select({
        clerkUserId: users.clerkUserId,
        deactivatedAt: users.deactivatedAt,
      })
      .from(users)
      .where(eq(users.id, result.userId))
      .limit(1);

    assert.equal(rows[0]?.clerkUserId, null);
    assert.ok(rows[0]?.deactivatedAt);

    await assert.rejects(
      () =>
        findOrCreateClerkUser({
          clerkUserId: `${prefix}-new-clerk`,
          displayName: "Delete Me",
          email,
          emailVerifiedAt: new Date("2026-05-09T12:00:00.000Z"),
        }),
      /account_deactivated/,
    );
  } finally {
    await db.delete(users).where(eq(users.id, result.userId));
  }
});
