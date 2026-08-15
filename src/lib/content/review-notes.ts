import { and, asc, eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import {
  contentItems,
  contentReviewNotes,
  users,
  variants,
} from "@/lib/db/schema";

export type ReviewNote = {
  id: number;
  workspaceId: number;
  contentItemId: number;
  variantId: number;
  authorUserId: number | null;
  authorDisplayName: string | null;
  body: string;
  createdAt: Date;
  updatedAt: Date;
};

export type CreateReviewNoteInput = {
  workspaceId: number;
  contentItemId: number;
  variantId: number;
  authorUserId: number;
  body: string;
};

export const MAX_REVIEW_NOTE_BODY_LENGTH = 4000;

export type CreateReviewNoteResult =
  | { ok: true; note: ReviewNote }
  | {
      ok: false;
      code:
        | "empty_body"
        | "body_too_long"
        | "variant_not_in_workspace"
        | "variant_not_in_content_item";
    };

function normalizeBody(body: string): string {
  return body.trim();
}

type ReviewNotesDbLike = Pick<
  ReturnType<typeof getDb>,
  "select" | "insert"
>;

function getAuthorDisplayName(row: {
  authorDisplayName: string | null;
  authorEmail: string | null;
  authorDeactivatedAt: Date | null;
}): string | null {
  if (row.authorDeactivatedAt) {
    return null;
  }

  return row.authorDisplayName?.trim() || row.authorEmail;
}

export async function listNotesForVariant({
  workspaceId,
  variantId,
}: {
  workspaceId: number;
  variantId: number;
}): Promise<ReviewNote[]> {
  const db = getDb();
  const rows = await db
    .select({
      id: contentReviewNotes.id,
      workspaceId: contentReviewNotes.workspaceId,
      contentItemId: contentReviewNotes.contentItemId,
      variantId: contentReviewNotes.variantId,
      authorUserId: contentReviewNotes.authorUserId,
      authorDisplayName: users.displayName,
      authorEmail: users.email,
      authorDeactivatedAt: users.deactivatedAt,
      body: contentReviewNotes.body,
      createdAt: contentReviewNotes.createdAt,
      updatedAt: contentReviewNotes.updatedAt,
    })
    .from(contentReviewNotes)
    .leftJoin(users, eq(users.id, contentReviewNotes.authorUserId))
    .where(
      and(
        eq(contentReviewNotes.workspaceId, workspaceId),
        eq(contentReviewNotes.variantId, variantId),
      ),
    )
    .orderBy(asc(contentReviewNotes.createdAt), asc(contentReviewNotes.id));

  return rows.map((row) => ({
    id: row.id,
    workspaceId: row.workspaceId,
    contentItemId: row.contentItemId,
    variantId: row.variantId,
    authorUserId: row.authorUserId,
    authorDisplayName: getAuthorDisplayName(row),
    body: row.body,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}

export async function createNote(
  input: CreateReviewNoteInput,
  db: ReviewNotesDbLike = getDb(),
): Promise<CreateReviewNoteResult> {
  const body = normalizeBody(input.body);
  if (body.length === 0) {
    return { ok: false, code: "empty_body" };
  }
  if (body.length > MAX_REVIEW_NOTE_BODY_LENGTH) {
    return { ok: false, code: "body_too_long" };
  }

  const variantRows = await db
    .select({
      id: variants.id,
      contentItemId: variants.contentItemId,
      workspaceId: contentItems.workspaceId,
    })
    .from(variants)
    .innerJoin(contentItems, eq(contentItems.id, variants.contentItemId))
    .where(eq(variants.id, input.variantId))
    .limit(1);

  const variant = variantRows[0];
  if (!variant || variant.workspaceId !== input.workspaceId) {
    return { ok: false, code: "variant_not_in_workspace" };
  }
  if (variant.contentItemId !== input.contentItemId) {
    return { ok: false, code: "variant_not_in_content_item" };
  }

  const insertedRows = await db
    .insert(contentReviewNotes)
    .values({
      workspaceId: input.workspaceId,
      contentItemId: variant.contentItemId,
      variantId: variant.id,
      authorUserId: input.authorUserId,
      body,
    })
    .returning();

  const inserted = insertedRows[0];

  const note = await loadNoteById(inserted.id, db);
  if (!note) {
    return { ok: false, code: "variant_not_in_workspace" };
  }

  return { ok: true, note };
}

async function loadNoteById(
  noteId: number,
  db: ReviewNotesDbLike = getDb(),
): Promise<ReviewNote | null> {
  const rows = await db
    .select({
      id: contentReviewNotes.id,
      workspaceId: contentReviewNotes.workspaceId,
      contentItemId: contentReviewNotes.contentItemId,
      variantId: contentReviewNotes.variantId,
      authorUserId: contentReviewNotes.authorUserId,
      authorDisplayName: users.displayName,
      authorEmail: users.email,
      authorDeactivatedAt: users.deactivatedAt,
      body: contentReviewNotes.body,
      createdAt: contentReviewNotes.createdAt,
      updatedAt: contentReviewNotes.updatedAt,
    })
    .from(contentReviewNotes)
    .leftJoin(users, eq(users.id, contentReviewNotes.authorUserId))
    .where(eq(contentReviewNotes.id, noteId))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return null;
  }
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    contentItemId: row.contentItemId,
    variantId: row.variantId,
    authorUserId: row.authorUserId,
    authorDisplayName: getAuthorDisplayName(row),
    body: row.body,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
