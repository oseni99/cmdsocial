import assert from "node:assert/strict";
import test from "node:test";
import { eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { users, workspaceMemberships, workspaces } from "@/lib/db/schema";

import { findOrCreateClerkUser } from "./accounts";

test.after(async () => {
  await globalThis.__cmdSocialSql?.end({ timeout: 0 });
  globalThis.__cmdSocialSql = undefined;
  globalThis.__cmdSocialDb = undefined;
});

test("findOrCreateClerkUser links an existing email user and ensures a workspace", async () => {
  const db = getDb();
  const prefix = `clerk-link-${process.pid}-${Date.now()}`;
  const email = `${prefix}@example.com`;
  const insertedUsers = await db
    .insert(users)
    .values({
      email,
      displayName: "Existing Creator",
      timezone: "America/Chicago",
    })
    .returning({ id: users.id });
  const userId = insertedUsers[0]?.id;

  assert.ok(userId);

  try {
    const result = await findOrCreateClerkUser({
      clerkUserId: `${prefix}-clerk`,
      firstName: "Clerk",
      lastName: "Creator",
      displayName: "Clerk Creator",
      email,
      emailVerifiedAt: new Date("2026-05-09T12:00:00.000Z"),
    });

    assert.equal(result.userId, userId);
    assert.equal(result.action, "linked");

    const linkedUsers = await db
      .select({
        clerkUserId: users.clerkUserId,
        firstName: users.firstName,
        lastName: users.lastName,
        displayName: users.displayName,
        activeWorkspaceId: users.activeWorkspaceId,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    assert.equal(linkedUsers[0]?.clerkUserId, `${prefix}-clerk`);
    assert.equal(linkedUsers[0]?.firstName, "Clerk");
    assert.equal(linkedUsers[0]?.lastName, "Creator");
    assert.equal(linkedUsers[0]?.displayName, "Existing Creator");
    assert.equal(linkedUsers[0]?.activeWorkspaceId, result.workspaceId);

    const memberships = await db
      .select({ id: workspaceMemberships.id })
      .from(workspaceMemberships)
      .where(eq(workspaceMemberships.userId, userId));

    assert.equal(memberships.length, 1);
  } finally {
    await db.delete(users).where(eq(users.id, userId));
  }
});

test("findOrCreateClerkUser creates a new local user and default workspace", async () => {
  const db = getDb();
  const prefix = `clerk-create-${process.pid}-${Date.now()}`;
  const email = `${prefix}@example.com`;

  const result = await findOrCreateClerkUser({
    clerkUserId: `${prefix}-clerk`,
    firstName: "New",
    lastName: "Creator",
    displayName: null,
    email,
    emailVerifiedAt: new Date("2026-05-09T12:00:00.000Z"),
  });

  try {
    assert.equal(result.action, "created");

    const createdUsers = await db
      .select({
        clerkUserId: users.clerkUserId,
        firstName: users.firstName,
        lastName: users.lastName,
        displayName: users.displayName,
        activeWorkspaceId: users.activeWorkspaceId,
      })
      .from(users)
      .where(eq(users.id, result.userId))
      .limit(1);

    assert.equal(createdUsers[0]?.clerkUserId, `${prefix}-clerk`);
    assert.equal(createdUsers[0]?.firstName, "New");
    assert.equal(createdUsers[0]?.lastName, "Creator");
    assert.equal(createdUsers[0]?.displayName, null);
    assert.equal(createdUsers[0]?.activeWorkspaceId, result.workspaceId);

    const createdWorkspaces = await db
      .select({ name: workspaces.name })
      .from(workspaces)
      .where(eq(workspaces.id, result.workspaceId))
      .limit(1);

    assert.equal(createdWorkspaces[0]?.name, "New Creator's workspace");
  } finally {
    await db.delete(users).where(eq(users.id, result.userId));
  }
});
