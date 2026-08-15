import assert from "node:assert/strict";
import test from "node:test";

import { eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import {
  contentItems,
  users,
  variants,
  workspaces,
} from "@/lib/db/schema";
import {
  createNote,
  listNotesForVariant,
  MAX_REVIEW_NOTE_BODY_LENGTH,
} from "./review-notes";

test.after(async () => {
  await globalThis.__cmdSocialSql?.end({ timeout: 0 });
  globalThis.__cmdSocialSql = undefined;
  globalThis.__cmdSocialDb = undefined;
});

function uniquePrefix(label: string): string {
  return `${label}-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
}

async function createFixture(rawPrefix: string) {
  const prefix = rawPrefix;
  const db = getDb();
  const [author] = await db
    .insert(users)
    .values({
      email: `${prefix}-author@example.com`,
      displayName: `${prefix} author`,
    })
    .returning({ id: users.id, displayName: users.displayName });
  const [other] = await db
    .insert(users)
    .values({
      email: `${prefix}-other@example.com`,
      displayName: `${prefix} other`,
    })
    .returning({ id: users.id });

  const [workspaceA] = await db
    .insert(workspaces)
    .values({ userId: author.id, name: `${prefix} A`, isDefault: false })
    .returning({ id: workspaces.id });
  const [workspaceB] = await db
    .insert(workspaces)
    .values({ userId: author.id, name: `${prefix} B`, isDefault: false })
    .returning({ id: workspaces.id });

  const [contentA] = await db
    .insert(contentItems)
    .values({
      workspaceId: workspaceA.id,
      title: null,
      body: `${prefix} A body`,
      stage: "ready",
    })
    .returning({ id: contentItems.id });
  const [contentB] = await db
    .insert(contentItems)
    .values({
      workspaceId: workspaceB.id,
      title: null,
      body: `${prefix} B body`,
      stage: "ready",
    })
    .returning({ id: contentItems.id });

  const [variantA] = await db
    .insert(variants)
    .values({
      contentItemId: contentA.id,
      platform: "x",
      title: null,
      body: `${prefix} variant A`,
      status: "ready",
      validationIssues: [],
    })
    .returning({ id: variants.id });
  const [variantB] = await db
    .insert(variants)
    .values({
      contentItemId: contentB.id,
      platform: "x",
      title: null,
      body: `${prefix} variant B`,
      status: "ready",
      validationIssues: [],
    })
    .returning({ id: variants.id });

  return {
    authorId: author.id,
    authorName: author.displayName,
    contentAId: contentA.id,
    contentBId: contentB.id,
    otherId: other.id,
    workspaceAId: workspaceA.id,
    workspaceBId: workspaceB.id,
    variantAId: variantA.id,
    variantBId: variantB.id,
  };
}

test("createNote rejects empty or whitespace-only bodies", async () => {
  const fx = await createFixture(uniquePrefix("rn-empty"));

  const empty = await createNote({
    workspaceId: fx.workspaceAId,
    contentItemId: fx.contentAId,
    variantId: fx.variantAId,
    authorUserId: fx.authorId,
    body: "   \n  ",
  });
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.equal(empty.code, "empty_body");
});

test("createNote rejects bodies past the max length", async () => {
  const fx = await createFixture(uniquePrefix("rn-long"));
  const tooLong = "x".repeat(MAX_REVIEW_NOTE_BODY_LENGTH + 1);
  const result = await createNote({
    workspaceId: fx.workspaceAId,
    contentItemId: fx.contentAId,
    variantId: fx.variantAId,
    authorUserId: fx.authorId,
    body: tooLong,
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, "body_too_long");
});

test("createNote rejects variants that belong to a different workspace", async () => {
  const fx = await createFixture(uniquePrefix("rn-scope"));
  const result = await createNote({
    workspaceId: fx.workspaceAId,
    contentItemId: fx.contentAId,
    variantId: fx.variantBId,
    authorUserId: fx.authorId,
    body: "trying to write into another workspace",
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, "variant_not_in_workspace");
});

test("listNotesForVariant only returns notes for the given workspace+variant", async () => {
  const fx = await createFixture(uniquePrefix("rn-list"));

  const a = await createNote({
    workspaceId: fx.workspaceAId,
    contentItemId: fx.contentAId,
    variantId: fx.variantAId,
    authorUserId: fx.authorId,
    body: "first note on A",
  });
  assert.equal(a.ok, true);

  const b = await createNote({
    workspaceId: fx.workspaceBId,
    contentItemId: fx.contentBId,
    variantId: fx.variantBId,
    authorUserId: fx.authorId,
    body: "note on B should not leak",
  });
  assert.equal(b.ok, true);

  const second = await createNote({
    workspaceId: fx.workspaceAId,
    contentItemId: fx.contentAId,
    variantId: fx.variantAId,
    authorUserId: fx.authorId,
    body: "second note on A",
  });
  assert.equal(second.ok, true);

  const notes = await listNotesForVariant({
    workspaceId: fx.workspaceAId,
    variantId: fx.variantAId,
  });
  assert.equal(notes.length, 2);
  assert.deepEqual(
    notes.map((n) => n.body),
    ["first note on A", "second note on A"],
  );
  assert.equal(notes[0].authorDisplayName, fx.authorName);

  const wrongWorkspace = await listNotesForVariant({
    workspaceId: fx.workspaceBId,
    variantId: fx.variantAId,
  });
  assert.equal(wrongWorkspace.length, 0);
});

test("note creation binds the variant to the supplied content item", async () => {
  const fx = await createFixture(uniquePrefix("rn-content-binding"));

  const mismatchedCreate = await createNote({
    workspaceId: fx.workspaceAId,
    contentItemId: fx.contentBId,
    variantId: fx.variantAId,
    authorUserId: fx.authorId,
    body: "wrong content item",
  });
  assert.equal(mismatchedCreate.ok, false);
  if (!mismatchedCreate.ok) {
    assert.equal(mismatchedCreate.code, "variant_not_in_content_item");
  }

});

test("deactivated note authors are presented as removed teammates", async () => {
  const fx = await createFixture(uniquePrefix("rn-deactivated"));
  const created = await createNote({
    workspaceId: fx.workspaceAId,
    contentItemId: fx.contentAId,
    variantId: fx.variantAId,
    authorUserId: fx.authorId,
    body: "historical feedback",
  });
  assert.equal(created.ok, true);

  await getDb()
    .update(users)
    .set({ deactivatedAt: new Date() })
    .where(eq(users.id, fx.authorId));

  const notes = await listNotesForVariant({
    workspaceId: fx.workspaceAId,
    variantId: fx.variantAId,
  });
  assert.equal(notes[0].authorDisplayName, null);
});
