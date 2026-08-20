import assert from "node:assert/strict";
import test from "node:test";

import { and, eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import {
  contentItems,
  contentReviewNotes,
  users,
  variants,
  workspaceActivityEvents,
  workspaces,
} from "@/lib/db/schema";
import { getVariantReviewState } from "./variant-settings";
import {
  approveVariantWithNote,
  requestVariantChangesWithNote,
} from "./review-notes-approval";

test.after(async () => {
  await globalThis.__cmdSocialSql?.end({ timeout: 0 });
  globalThis.__cmdSocialSql = undefined;
  globalThis.__cmdSocialDb = undefined;
});

async function createFixture(label: string, validationIssues: string[] = []) {
  const prefix = `${label}-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
  const db = getDb();
  const [user] = await db
    .insert(users)
    .values({ email: `${prefix}@example.com`, displayName: `${prefix} reviewer` })
    .returning({ id: users.id });
  const [workspace] = await db
    .insert(workspaces)
    .values({ userId: user.id, name: `${prefix} workspace`, isDefault: false })
    .returning({ id: workspaces.id });
  const [contentItem] = await db
    .insert(contentItems)
    .values({
      workspaceId: workspace.id,
      body: `${prefix} body`,
      stage: "ready",
    })
    .returning({ id: contentItems.id });
  const [variant] = await db
    .insert(variants)
    .values({
      contentItemId: contentItem.id,
      platform: "x",
      body: `${prefix} channel body`,
      status: "ready",
      settings: { reviewState: "ready_for_review" },
      validationIssues,
    })
    .returning({ id: variants.id });

  return {
    authorUserId: user.id,
    workspaceId: workspace.id,
    contentItemId: contentItem.id,
    variantId: variant.id,
  };
}

test("approveVariantWithNote atomically approves, records the note, and emits activity", async () => {
  const fx = await createFixture("approve-note");
  const result = await approveVariantWithNote({ ...fx, body: "Looks ready to ship." });
  assert.equal(result.ok, true);
  if (!result.ok) return;

  const db = getDb();
  const [variant] = await db
    .select({ settings: variants.settings })
    .from(variants)
    .where(eq(variants.id, fx.variantId));
  assert.equal(getVariantReviewState(variant.settings), "approved");

  const notes = await db
    .select({ id: contentReviewNotes.id, body: contentReviewNotes.body })
    .from(contentReviewNotes)
    .where(eq(contentReviewNotes.variantId, fx.variantId));
  assert.deepEqual(notes, [{ id: result.note.id, body: "Looks ready to ship." }]);

  const events = await db
    .select({ metadata: workspaceActivityEvents.metadata })
    .from(workspaceActivityEvents)
    .where(
      and(
        eq(workspaceActivityEvents.workspaceId, fx.workspaceId),
        eq(workspaceActivityEvents.eventType, "content_review_approved"),
      ),
    );
  assert.equal(events.length, 1);
  assert.equal(events[0].metadata.reviewNoteId, result.note.id);
});

test("requestVariantChangesWithNote atomically requests changes, records the note, and emits activity", async () => {
  const fx = await createFixture("request-changes-note");
  const result = await requestVariantChangesWithNote({ ...fx, body: "Please tighten the opening." });
  assert.equal(result.ok, true);
  if (!result.ok) return;

  const db = getDb();
  const [variant] = await db
    .select({ settings: variants.settings })
    .from(variants)
    .where(eq(variants.id, fx.variantId));
  assert.equal(getVariantReviewState(variant.settings), "changes_requested");

  const notes = await db
    .select({ id: contentReviewNotes.id, body: contentReviewNotes.body })
    .from(contentReviewNotes)
    .where(eq(contentReviewNotes.variantId, fx.variantId));
  assert.deepEqual(notes, [{ id: result.note.id, body: "Please tighten the opening." }]);

  const events = await db
    .select({ metadata: workspaceActivityEvents.metadata })
    .from(workspaceActivityEvents)
    .where(and(
      eq(workspaceActivityEvents.workspaceId, fx.workspaceId),
      eq(workspaceActivityEvents.eventType, "content_review_changes_requested"),
    ));
  assert.equal(events.length, 1);
  assert.equal(events[0].metadata.reviewNoteId, result.note.id);
});

test("concurrent approvals create only one approval note and event", async () => {
  const fx = await createFixture("approve-note-concurrent");
  const results = await Promise.all([
    approveVariantWithNote({ ...fx, body: "First approval" }),
    approveVariantWithNote({ ...fx, body: "Second approval" }),
  ]);

  assert.equal(results.filter((result) => result.ok).length, 1);
  assert.equal(
    results.filter((result) => !result.ok && result.code === "review_not_ready").length,
    1,
  );

  const db = getDb();
  const notes = await db
    .select({ id: contentReviewNotes.id })
    .from(contentReviewNotes)
    .where(eq(contentReviewNotes.variantId, fx.variantId));
  const events = await db
    .select({ id: workspaceActivityEvents.id })
    .from(workspaceActivityEvents)
    .where(
      and(
        eq(workspaceActivityEvents.workspaceId, fx.workspaceId),
        eq(workspaceActivityEvents.eventType, "content_review_approved"),
      ),
    );
  assert.equal(notes.length, 1);
  assert.equal(events.length, 1);
});

test("validation failures leave approval state, notes, and activity unchanged", async () => {
  const fx = await createFixture("approve-note-invalid", ["X body is too long."]);
  const result = await approveVariantWithNote({ ...fx, body: "Approve anyway" });
  assert.deepEqual(result, { ok: false, code: "validation_failed" });

  const db = getDb();
  const [variant] = await db
    .select({ settings: variants.settings })
    .from(variants)
    .where(eq(variants.id, fx.variantId));
  assert.equal(getVariantReviewState(variant.settings), "ready_for_review");

  const notes = await db
    .select({ id: contentReviewNotes.id })
    .from(contentReviewNotes)
    .where(eq(contentReviewNotes.variantId, fx.variantId));
  assert.equal(notes.length, 0);
});
