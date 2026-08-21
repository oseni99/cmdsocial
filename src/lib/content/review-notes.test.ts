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
  setReviewNoteResolution,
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
    .returning({ id: users.id, displayName: users.displayName });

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
    otherName: other.displayName,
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

test("a teammate can resolve a scoped Review Note without changing its text", async () => {
  const fx = await createFixture(uniquePrefix("rn-resolve"));
  const created = await createNote({
    workspaceId: fx.workspaceAId,
    contentItemId: fx.contentAId,
    variantId: fx.variantAId,
    authorUserId: fx.authorId,
    body: "Keep this feedback intact.",
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  const result = await setReviewNoteResolution({
    workspaceId: fx.workspaceAId,
    contentItemId: fx.contentAId,
    variantId: fx.variantAId,
    noteId: created.note.id,
    actorUserId: fx.otherId,
    resolved: true,
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.note.body, "Keep this feedback intact.");
  assert.equal(result.note.resolvedByUserId, fx.otherId);
  assert.ok(result.note.resolvedAt instanceof Date);

  const notes = await listNotesForVariant({
    workspaceId: fx.workspaceAId,
    variantId: fx.variantAId,
  });
  assert.equal(notes[0].body, "Keep this feedback intact.");
  assert.equal(notes[0].resolvedByUserId, fx.otherId);
  assert.equal(notes[0].resolvedByDisplayName, fx.otherName);
  assert.ok(notes[0].resolvedAt instanceof Date);
});

test("resolving an already resolved Review Note keeps the first resolution", async () => {
  const fx = await createFixture(uniquePrefix("rn-resolve-idempotent"));
  const created = await createNote({
    workspaceId: fx.workspaceAId,
    contentItemId: fx.contentAId,
    variantId: fx.variantAId,
    authorUserId: fx.authorId,
    body: "Resolve this once.",
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  const first = await setReviewNoteResolution({
    workspaceId: fx.workspaceAId,
    contentItemId: fx.contentAId,
    variantId: fx.variantAId,
    noteId: created.note.id,
    actorUserId: fx.otherId,
    resolved: true,
  });
  assert.equal(first.ok, true);
  if (!first.ok) return;

  const repeated = await setReviewNoteResolution({
    workspaceId: fx.workspaceAId,
    contentItemId: fx.contentAId,
    variantId: fx.variantAId,
    noteId: created.note.id,
    actorUserId: fx.authorId,
    resolved: true,
  });
  assert.equal(repeated.ok, true);
  if (!repeated.ok) return;
  assert.equal(repeated.note.resolvedByUserId, fx.otherId);
  assert.equal(repeated.note.resolvedAt?.getTime(), first.note.resolvedAt?.getTime());
});

test("concurrent resolve requests keep one resolver and resolution time", async () => {
  const fx = await createFixture(uniquePrefix("rn-resolve-race"));
  const created = await createNote({
    workspaceId: fx.workspaceAId,
    contentItemId: fx.contentAId,
    variantId: fx.variantAId,
    authorUserId: fx.authorId,
    body: "Resolve this once when requests race.",
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  const results = await Promise.all(
    Array.from({ length: 20 }, (_, index) =>
      setReviewNoteResolution({
        workspaceId: fx.workspaceAId,
        contentItemId: fx.contentAId,
        variantId: fx.variantAId,
        noteId: created.note.id,
        actorUserId: index % 2 === 0 ? fx.authorId : fx.otherId,
        resolved: true,
      }),
    ),
  );

  const accepted = results.filter((result) => result.ok);
  assert.equal(accepted.length, 20);
  const resolverIds = new Set(accepted.map((result) => result.note.resolvedByUserId));
  const resolutionTimes = new Set(
    accepted.map((result) => result.note.resolvedAt?.getTime()),
  );
  assert.equal(resolverIds.size, 1);
  assert.equal(resolutionTimes.size, 1);
});

test("a teammate can reopen a resolved Review Note without changing its text", async () => {
  const fx = await createFixture(uniquePrefix("rn-reopen"));
  const created = await createNote({
    workspaceId: fx.workspaceAId,
    contentItemId: fx.contentAId,
    variantId: fx.variantAId,
    authorUserId: fx.authorId,
    body: "Keep this note after reopening.",
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  const resolved = await setReviewNoteResolution({
    workspaceId: fx.workspaceAId,
    contentItemId: fx.contentAId,
    variantId: fx.variantAId,
    noteId: created.note.id,
    actorUserId: fx.otherId,
    resolved: true,
  });
  assert.equal(resolved.ok, true);

  const reopened = await setReviewNoteResolution({
    workspaceId: fx.workspaceAId,
    contentItemId: fx.contentAId,
    variantId: fx.variantAId,
    noteId: created.note.id,
    actorUserId: fx.authorId,
    resolved: false,
  });
  assert.equal(reopened.ok, true);
  if (!reopened.ok) return;
  assert.equal(reopened.note.body, "Keep this note after reopening.");
  assert.equal(reopened.note.resolvedAt, null);
  assert.equal(reopened.note.resolvedByUserId, null);

  const repeated = await setReviewNoteResolution({
    workspaceId: fx.workspaceAId,
    contentItemId: fx.contentAId,
    variantId: fx.variantAId,
    noteId: created.note.id,
    actorUserId: fx.otherId,
    resolved: false,
  });
  assert.equal(repeated.ok, true);
  if (!repeated.ok) return;
  assert.equal(repeated.note.updatedAt.getTime(), reopened.note.updatedAt.getTime());
});

test("concurrent reopen requests change the note once", async () => {
  const fx = await createFixture(uniquePrefix("rn-reopen-race"));
  const created = await createNote({
    workspaceId: fx.workspaceAId,
    contentItemId: fx.contentAId,
    variantId: fx.variantAId,
    authorUserId: fx.authorId,
    body: "Reopen this once when requests race.",
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  const resolved = await setReviewNoteResolution({
    workspaceId: fx.workspaceAId,
    contentItemId: fx.contentAId,
    variantId: fx.variantAId,
    noteId: created.note.id,
    actorUserId: fx.otherId,
    resolved: true,
  });
  assert.equal(resolved.ok, true);

  const results = await Promise.all(
    Array.from({ length: 20 }, () =>
      setReviewNoteResolution({
        workspaceId: fx.workspaceAId,
        contentItemId: fx.contentAId,
        variantId: fx.variantAId,
        noteId: created.note.id,
        actorUserId: fx.authorId,
        resolved: false,
      }),
    ),
  );

  const accepted = results.filter((result) => result.ok);
  assert.equal(accepted.length, 20);
  assert.ok(accepted.every((result) => result.note.resolvedAt === null));
  const updateTimes = new Set(accepted.map((result) => result.note.updatedAt.getTime()));
  assert.equal(updateTimes.size, 1);
});

test("resolution changes require the matching Workspace, Content Item, and Platform Version", async () => {
  const fx = await createFixture(uniquePrefix("rn-resolution-scope"));
  const created = await createNote({
    workspaceId: fx.workspaceAId,
    contentItemId: fx.contentAId,
    variantId: fx.variantAId,
    authorUserId: fx.authorId,
    body: "Do not resolve this through another scope.",
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  const mismatchedInputs = [
    {
      workspaceId: fx.workspaceBId,
      contentItemId: fx.contentAId,
      variantId: fx.variantAId,
    },
    {
      workspaceId: fx.workspaceAId,
      contentItemId: fx.contentBId,
      variantId: fx.variantAId,
    },
    {
      workspaceId: fx.workspaceAId,
      contentItemId: fx.contentAId,
      variantId: fx.variantBId,
    },
  ];

  for (const scope of mismatchedInputs) {
    const result = await setReviewNoteResolution({
      ...scope,
      noteId: created.note.id,
      actorUserId: fx.otherId,
      resolved: true,
    });
    assert.deepEqual(result, { ok: false, code: "note_not_found" });
  }

  const notes = await listNotesForVariant({
    workspaceId: fx.workspaceAId,
    variantId: fx.variantAId,
  });
  assert.equal(notes[0].resolvedAt, null);
  assert.equal(notes[0].resolvedByUserId, null);
});
