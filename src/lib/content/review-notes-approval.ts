import { eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import {
  contentItems,
  contentReviewNotes,
  variants,
} from "@/lib/db/schema";
import { appendWorkspaceActivityEvent } from "@/lib/workspaces/activity-events";
import {
  getVariantReviewState,
  type VariantSettings,
} from "./variant-settings";
import { MAX_REVIEW_NOTE_BODY_LENGTH } from "./review-notes";

export type ApproveVariantWithNoteInput = {
  workspaceId: number;
  contentItemId: number;
  variantId: number;
  authorUserId: number;
  body: string;
};

export type ApproveVariantWithNoteResult =
  | {
      ok: true;
      note: {
        id: number;
        body: string;
        createdAt: Date;
        updatedAt: Date;
      };
    }
  | {
      ok: false;
      code:
        | "empty_body"
        | "body_too_long"
        | "variant_not_found"
        | "review_not_ready"
        | "validation_failed";
    };

export async function approveVariantWithNote(
  input: ApproveVariantWithNoteInput,
): Promise<ApproveVariantWithNoteResult> {
  const body = input.body.trim();
  if (body.length === 0) {
    return { ok: false, code: "empty_body" };
  }
  if (body.length > MAX_REVIEW_NOTE_BODY_LENGTH) {
    return { ok: false, code: "body_too_long" };
  }

  const db = getDb();
  return db.transaction(async (tx) => {
    const variantRows = await tx
      .select({
        id: variants.id,
        contentItemId: variants.contentItemId,
        workspaceId: contentItems.workspaceId,
        platform: variants.platform,
        status: variants.status,
        settings: variants.settings,
        validationIssues: variants.validationIssues,
      })
      .from(variants)
      .innerJoin(contentItems, eq(contentItems.id, variants.contentItemId))
      .where(eq(variants.id, input.variantId))
      .limit(1)
      .for("update", { of: variants });

    const variant = variantRows[0];
    if (
      !variant
      || variant.workspaceId !== input.workspaceId
      || variant.contentItemId !== input.contentItemId
    ) {
      return { ok: false, code: "variant_not_found" } as const;
    }

    const currentReviewState = getVariantReviewState(variant.settings);
    if (currentReviewState !== "ready_for_review") {
      return { ok: false, code: "review_not_ready" } as const;
    }
    if (variant.status !== "ready" || variant.validationIssues.length > 0) {
      return { ok: false, code: "validation_failed" } as const;
    }

    const nextSettings: VariantSettings = {
      ...(variant.settings as VariantSettings),
      reviewState: "approved",
    };
    await tx
      .update(variants)
      .set({ settings: nextSettings, updatedAt: new Date() })
      .where(eq(variants.id, variant.id));

    const insertedRows = await tx
      .insert(contentReviewNotes)
      .values({
        workspaceId: input.workspaceId,
        contentItemId: input.contentItemId,
        variantId: variant.id,
        authorUserId: input.authorUserId,
        body,
      })
      .returning({
        id: contentReviewNotes.id,
        body: contentReviewNotes.body,
        createdAt: contentReviewNotes.createdAt,
        updatedAt: contentReviewNotes.updatedAt,
      });
    const note = insertedRows[0];

    await appendWorkspaceActivityEvent({
      db: tx,
      workspaceId: input.workspaceId,
      eventType: "content_review_approved",
      actorUserId: input.authorUserId,
      metadata: {
        contentItemId: input.contentItemId,
        variantId: variant.id,
        platform: variant.platform,
        fromReviewState: currentReviewState,
        toReviewState: "approved",
        source: "editor",
        reviewNoteId: note.id,
      },
    });

    return { ok: true, note };
  });
}

export async function requestVariantChangesWithNote(
  input: ApproveVariantWithNoteInput,
): Promise<ApproveVariantWithNoteResult> {
  const body = input.body.trim();
  if (body.length === 0) return { ok: false, code: "empty_body" };
  if (body.length > MAX_REVIEW_NOTE_BODY_LENGTH) return { ok: false, code: "body_too_long" };

  const db = getDb();
  return db.transaction(async (tx) => {
    const rows = await tx
      .select({
        id: variants.id,
        contentItemId: variants.contentItemId,
        workspaceId: contentItems.workspaceId,
        platform: variants.platform,
        settings: variants.settings,
      })
      .from(variants)
      .innerJoin(contentItems, eq(contentItems.id, variants.contentItemId))
      .where(eq(variants.id, input.variantId))
      .limit(1)
      .for("update", { of: variants });
    const variant = rows[0];
    if (!variant || variant.workspaceId !== input.workspaceId || variant.contentItemId !== input.contentItemId) {
      return { ok: false, code: "variant_not_found" } as const;
    }
    const currentReviewState = getVariantReviewState(variant.settings);
    if (currentReviewState !== "ready_for_review") {
      return { ok: false, code: "review_not_ready" } as const;
    }

    await tx.update(variants).set({
      settings: { ...(variant.settings as VariantSettings), reviewState: "changes_requested" },
      updatedAt: new Date(),
    }).where(eq(variants.id, variant.id));
    const [note] = await tx.insert(contentReviewNotes).values({
      workspaceId: input.workspaceId,
      contentItemId: input.contentItemId,
      variantId: variant.id,
      authorUserId: input.authorUserId,
      body,
    }).returning({
      id: contentReviewNotes.id,
      body: contentReviewNotes.body,
      createdAt: contentReviewNotes.createdAt,
      updatedAt: contentReviewNotes.updatedAt,
    });
    await appendWorkspaceActivityEvent({
      db: tx,
      workspaceId: input.workspaceId,
      eventType: "content_review_changes_requested",
      actorUserId: input.authorUserId,
      metadata: {
        contentItemId: input.contentItemId,
        variantId: variant.id,
        platform: variant.platform,
        fromReviewState: currentReviewState,
        toReviewState: "changes_requested",
        source: "editor",
        reviewNoteId: note.id,
      },
    });
    return { ok: true, note } as const;
  });
}
