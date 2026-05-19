import assert from "node:assert/strict";
import test from "node:test";
import { and, eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { users, workspaceActivityEvents, workspaceMemberships, workspaces } from "@/lib/db/schema";

import { findOrCreateClerkUser } from "./accounts";
import { handleClerkWebhookEvent } from "./clerk-webhooks";

test.after(async () => {
  await globalThis.__cmdSocialSql?.end({ timeout: 0 });
  globalThis.__cmdSocialSql = undefined;
  globalThis.__cmdSocialDb = undefined;
});

test("Clerk user.updated syncs first and last name without changing email or display name", async () => {
  const db = getDb();
  const prefix = `clerk-webhook-update-${process.pid}-${Date.now()}`;
  const email = `${prefix}@example.com`;
  const result = await findOrCreateClerkUser({
    clerkUserId: `${prefix}-clerk`,
    firstName: "Original",
    lastName: "Profile",
    displayName: "CMD Handle",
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
        firstName: users.firstName,
        lastName: users.lastName,
        displayName: users.displayName,
      })
      .from(users)
      .where(eq(users.id, result.userId))
      .limit(1);

    assert.equal(rows[0]?.email, email);
    assert.equal(rows[0]?.firstName, "Updated");
    assert.equal(rows[0]?.lastName, "Creator");
    assert.equal(rows[0]?.displayName, "CMD Handle");
  } finally {
    await db.delete(users).where(eq(users.id, result.userId));
  }
});

test("Clerk user.updated preserves stored names when name fields are omitted from payload", async () => {
  const db = getDb();
  const prefix = `clerk-webhook-update-names-omit-${process.pid}-${Date.now()}`;
  const email = `${prefix}@example.com`;
  const result = await findOrCreateClerkUser({
    clerkUserId: `${prefix}-clerk`,
    firstName: "Kept",
    lastName: "Names",
    displayName: "Display Unchanged",
    email,
    emailVerifiedAt: new Date("2026-05-09T12:00:00.000Z"),
  });

  try {
    const webhookResult = await handleClerkWebhookEvent({
      type: "user.updated",
      data: {
        id: `${prefix}-clerk`,
        primary_email_address_id: `${prefix}-email`,
        email_addresses: [
          {
            id: `${prefix}-email`,
            email_address: email,
            verification: { status: "verified" },
          },
        ],
      },
    });

    assert.equal(webhookResult.action, "updated");

    const rows = await db
      .select({
        firstName: users.firstName,
        lastName: users.lastName,
        displayName: users.displayName,
      })
      .from(users)
      .where(eq(users.id, result.userId))
      .limit(1);

    assert.equal(rows[0]?.firstName, "Kept");
    assert.equal(rows[0]?.lastName, "Names");
    assert.equal(rows[0]?.displayName, "Display Unchanged");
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

test("Clerk user.created logs a member_added activity event with signup source", async () => {
  const db = getDb();
  const prefix = `clerk-webhook-created-${process.pid}-${Date.now()}`;
  const email = `${prefix}@example.com`;

  const webhookResult = await handleClerkWebhookEvent({
    type: "user.created",
    data: {
      id: `${prefix}-clerk`,
      first_name: "New",
      last_name: "User",
      primary_email_address_id: `${prefix}-email`,
      email_addresses: [
        {
          id: `${prefix}-email`,
          email_address: email,
          verification: { status: "verified" },
        },
      ],
    },
  });

  assert.equal(webhookResult.action, "created");
  assert.ok("userId" in webhookResult && webhookResult.userId);
  assert.ok("workspaceId" in webhookResult && webhookResult.workspaceId);

  const userId = "userId" in webhookResult ? webhookResult.userId : 0;
  const workspaceId = "workspaceId" in webhookResult ? webhookResult.workspaceId : 0;

  try {
    const events = await db
      .select({
        eventType: workspaceActivityEvents.eventType,
        actorUserId: workspaceActivityEvents.actorUserId,
        subjectUserId: workspaceActivityEvents.subjectUserId,
        metadata: workspaceActivityEvents.metadata,
      })
      .from(workspaceActivityEvents)
      .where(
        and(
          eq(workspaceActivityEvents.workspaceId, workspaceId),
          eq(workspaceActivityEvents.eventType, "member_added"),
          eq(workspaceActivityEvents.subjectUserId, userId),
        ),
      );

    assert.equal(events.length, 1);
    assert.equal(events[0]?.actorUserId, null);
    assert.equal(events[0]?.subjectUserId, userId);
    assert.deepEqual(events[0]?.metadata, { source: "signup" });

    const createdUsers = await db
      .select({
        firstName: users.firstName,
        lastName: users.lastName,
        displayName: users.displayName,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    assert.equal(createdUsers[0]?.firstName, "New");
    assert.equal(createdUsers[0]?.lastName, "User");
    assert.equal(createdUsers[0]?.displayName, null);
  } finally {
    await db.delete(workspaceActivityEvents).where(eq(workspaceActivityEvents.workspaceId, workspaceId));
    await db.delete(users).where(eq(users.id, userId));
  }
});

test("Clerk user.created does not duplicate signup member_added on replay", async () => {
  const db = getDb();
  const prefix = `clerk-webhook-created-dup-${process.pid}-${Date.now()}`;
  const email = `${prefix}@example.com`;

  const payload = {
    type: "user.created" as const,
    data: {
      id: `${prefix}-clerk`,
      first_name: "New",
      last_name: "User",
      primary_email_address_id: `${prefix}-email`,
      email_addresses: [
        {
          id: `${prefix}-email`,
          email_address: email,
          verification: { status: "verified" },
        },
      ],
    },
  };

  const first = await handleClerkWebhookEvent(payload);
  const second = await handleClerkWebhookEvent(payload);

  assert.equal(first.action, "created");
  assert.equal(second.action, "existing");

  const userId = "userId" in first ? first.userId : 0;
  const workspaceId = "workspaceId" in first ? first.workspaceId : 0;

  try {
    const events = await db
      .select({ id: workspaceActivityEvents.id })
      .from(workspaceActivityEvents)
      .where(
        and(
          eq(workspaceActivityEvents.workspaceId, workspaceId),
          eq(workspaceActivityEvents.eventType, "member_added"),
          eq(workspaceActivityEvents.subjectUserId, userId),
        ),
      );

    assert.equal(events.length, 1);
  } finally {
    await db.delete(workspaceActivityEvents).where(eq(workspaceActivityEvents.workspaceId, workspaceId));
    await db.delete(users).where(eq(users.id, userId));
  }
});

test("Clerk user.deleted logs member_deactivated events to all workspaces", async () => {
  const db = getDb();
  const prefix = `clerk-webhook-deactivate-${process.pid}-${Date.now()}`;
  const email = `${prefix}@example.com`;
  const result = await findOrCreateClerkUser({
    clerkUserId: `${prefix}-clerk`,
    displayName: "Deactivate Me",
    email,
    emailVerifiedAt: new Date("2026-05-09T12:00:00.000Z"),
  });

  const secondWorkspaceRows = await db
    .insert(workspaces)
    .values({ userId: result.userId, name: `${prefix}-second-ws` })
    .returning({ id: workspaces.id });
  const secondWorkspaceId = secondWorkspaceRows[0]!.id;

  await db.insert(workspaceMemberships).values({
    workspaceId: secondWorkspaceId,
    userId: result.userId,
    role: "member",
  });

  try {
    const webhookResult = await handleClerkWebhookEvent({
      type: "user.deleted",
      data: {
        id: `${prefix}-clerk`,
      },
    });

    assert.equal(webhookResult.action, "deactivated");

    const events = await db
      .select({
        eventType: workspaceActivityEvents.eventType,
        actorUserId: workspaceActivityEvents.actorUserId,
        subjectUserId: workspaceActivityEvents.subjectUserId,
        metadata: workspaceActivityEvents.metadata,
        workspaceId: workspaceActivityEvents.workspaceId,
      })
      .from(workspaceActivityEvents)
      .where(
        and(
          eq(workspaceActivityEvents.eventType, "member_deactivated"),
          eq(workspaceActivityEvents.subjectUserId, result.userId),
        ),
      );

    assert.equal(events.length, 2);

    const eventWorkspaceIds = events.map((e) => e.workspaceId).sort((a, b) => (a ?? 0) - (b ?? 0));
    const expectedIds = [result.workspaceId, secondWorkspaceId].sort((a, b) => a - b);
    assert.deepEqual(eventWorkspaceIds, expectedIds);

    for (const event of events) {
      assert.equal(event.actorUserId, null);
      assert.deepEqual(event.metadata, { reason: "account_deleted" });
    }
  } finally {
    await db.delete(workspaceActivityEvents).where(eq(workspaceActivityEvents.subjectUserId, result.userId));
    await db.delete(workspaceMemberships).where(eq(workspaceMemberships.workspaceId, secondWorkspaceId));
    await db.delete(workspaces).where(eq(workspaces.id, secondWorkspaceId));
    await db.delete(users).where(eq(users.id, result.userId));
  }
});

test("Clerk user.updated does not create any activity event", async () => {
  const db = getDb();
  const prefix = `clerk-webhook-noevent-${process.pid}-${Date.now()}`;
  const email = `${prefix}@example.com`;
  const result = await findOrCreateClerkUser({
    clerkUserId: `${prefix}-clerk`,
    displayName: null,
    email,
    emailVerifiedAt: new Date("2026-05-09T12:00:00.000Z"),
  });

  try {
    await handleClerkWebhookEvent({
      type: "user.updated",
      data: {
        id: `${prefix}-clerk`,
        first_name: "Updated",
        last_name: "Name",
        primary_email_address_id: `${prefix}-email`,
        email_addresses: [
          {
            id: `${prefix}-email`,
            email_address: email,
            verification: { status: "verified" },
          },
        ],
      },
    });

    const events = await db
      .select({ id: workspaceActivityEvents.id })
      .from(workspaceActivityEvents)
      .where(eq(workspaceActivityEvents.subjectUserId, result.userId));

    assert.equal(events.length, 0);
  } finally {
    await db.delete(users).where(eq(users.id, result.userId));
  }
});
