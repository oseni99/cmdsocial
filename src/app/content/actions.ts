"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, inArray, isNull } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import {
  getVariantReviewState,
  normalizeVariantSettings,
} from "@/lib/content/variant-settings";
import {
  parseContentListStatus,
  parsePositiveInteger,
  type ValidContentListStatus,
} from "@/lib/forms/server-action-validation";
import {
  contentItems,
  publications,
  variantPreferredAccounts,
  variants,
} from "@/lib/db/schema";
import { requireWorkspaceWriteAccess } from "@/lib/db/workspace";
import { appendWorkspaceActivityEvents } from "@/lib/workspaces/activity-events";

type FeedbackKind = "success" | "error";

type ContentListRedirectOptions = {
  feedback?: FeedbackKind;
  message?: string;
  focusContentId?: number;
  form?: "create" | "edit";
};

function readText(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function buildContentListPath(options: ContentListRedirectOptions = {}) {
  const searchParams = new URLSearchParams();

  if (options.feedback) {
    searchParams.set("feedback", options.feedback);
  }

  if (options.message) {
    searchParams.set("message", options.message);
  }

  if (options.focusContentId) {
    searchParams.set("focusContentId", String(options.focusContentId));
  }

  if (options.form) {
    searchParams.set("form", options.form);
  }

  const query = searchParams.toString();

  return query ? `/content?${query}` : "/content";
}

function buildContentEditorPath(contentItemId: number, options?: { message?: string }) {
  const searchParams = new URLSearchParams();

  if (options?.message) {
    searchParams.set("feedback", "success");
    searchParams.set("message", options.message);
  }

  const query = searchParams.toString();

  return query ? `/content/${contentItemId}?${query}` : `/content/${contentItemId}`;
}

export async function createContent(formData: FormData) {
  const db = getDb();
  const workspace = await requireWorkspaceWriteAccess();
  const body = readText(formData, "body");

  if (!body) {
    redirect(
      buildContentListPath({
        feedback: "error",
        message: "Content body is required before it can be saved.",
        form: "create",
      }),
    );
  }

  const createdRows = await db
    .insert(contentItems)
    .values({
      workspaceId: workspace.id,
      title: null,
      body,
      stage: "draft",
    })
    .returning({ id: contentItems.id });

  const createdContent = createdRows[0];

  if (!createdContent) {
    redirect(
      buildContentListPath({
        feedback: "error",
        message: "The content item could not be created. Try again.",
        form: "create",
      }),
    );
  }

  revalidatePath("/content");
  revalidatePath("/");
  redirect(
    buildContentEditorPath(createdContent.id, {
      message: "Content created. Start shaping platform versions inside this content item.",
    }),
  );
}

export async function updateContentListItem(formData: FormData) {
  const db = getDb();
  const workspace = await requireWorkspaceWriteAccess();
  const contentId = parsePositiveInteger(readText(formData, "contentId"));
  const body = readText(formData, "body");

  if (contentId === null) {
    redirect(
      buildContentListPath({
        feedback: "error",
        message: "We could not find the content item you tried to edit.",
      }),
    );
  }

  if (!body) {
    redirect(
      buildContentListPath({
        feedback: "error",
        message: "Content body is required before changes can be saved.",
        focusContentId: contentId,
        form: "edit",
      }),
    );
  }

  const updatedRows = await db
    .update(contentItems)
    .set({
      title: null,
      body,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(contentItems.id, contentId),
        eq(contentItems.workspaceId, workspace.id),
        inArray(contentItems.stage, ["draft", "ready"]),
        isNull(contentItems.archivedAt),
      ),
    )
    .returning({ id: contentItems.id });

  if (!updatedRows[0]) {
    redirect(
      buildContentListPath({
        feedback: "error",
        message: "That content item is no longer available in this workspace.",
      }),
    );
  }

  revalidatePath("/content");
  redirect(
    buildContentListPath({
      feedback: "success",
      message: "Content updated.",
    }),
  );
}

export async function setContentStatus(formData: FormData) {
  const db = getDb();
  const workspace = await requireWorkspaceWriteAccess();
  const contentId = parsePositiveInteger(readText(formData, "contentId"));
  const nextStatus = parseContentListStatus(readText(formData, "status"));

  if (contentId === null || nextStatus === null) {
    redirect(
      buildContentListPath({
        feedback: "error",
        message: "That content status change could not be applied.",
      }),
    );
  }

  const updateValues =
    nextStatus === "archived"
      ? {
          archivedAt: new Date(),
          updatedAt: new Date(),
        }
      : {
          stage: nextStatus as Exclude<ValidContentListStatus, "archived">,
          archivedAt: null,
          updatedAt: new Date(),
        };

  const updatedRows = await db
    .update(contentItems)
    .set(updateValues)
    .where(
      and(
        eq(contentItems.id, contentId),
        eq(contentItems.workspaceId, workspace.id),
        inArray(contentItems.stage, ["draft", "ready"]),
      ),
    )
    .returning({ id: contentItems.id });

  if (!updatedRows[0]) {
    redirect(
      buildContentListPath({
        feedback: "error",
        message: "That content item could not be updated in this workspace.",
      }),
    );
  }

  revalidatePath("/content");
  redirect(
    buildContentListPath({
      feedback: "success",
      message:
        nextStatus === "ready"
          ? "Content marked ready."
          : nextStatus === "archived"
            ? "Content archived. You can restore it to draft later."
            : "Content restored to draft status.",
    }),
  );
}

export async function deleteContent(formData: FormData) {
  const db = getDb();
  const workspace = await requireWorkspaceWriteAccess();
  const contentId = parsePositiveInteger(readText(formData, "contentId"));

  if (contentId === null) {
    redirect(
      buildContentListPath({
        feedback: "error",
        message: "We could not find the content item you tried to delete.",
      }),
    );
  }

  const contentRows = await db
    .select({
      id: contentItems.id,
    })
    .from(contentItems)
    .where(
      and(
        eq(contentItems.id, contentId),
        eq(contentItems.workspaceId, workspace.id),
      ),
    )
    .limit(1);

  if (!contentRows[0]) {
    redirect(
      buildContentListPath({
        feedback: "error",
        message: "That content item is no longer available in this workspace.",
      }),
    );
  }

  const publicationRows = await db
    .select({
      id: publications.id,
    })
    .from(publications)
    .innerJoin(variants, eq(variants.id, publications.variantId))
    .where(eq(variants.contentItemId, contentId))
    .limit(1);

  if (publicationRows[0]) {
    redirect(
      buildContentListPath({
        feedback: "error",
        message:
          "This content item already has publishing history, so it cannot be deleted. Archive it instead if you want to remove it from the active workspace.",
      }),
    );
  }

  await db
    .delete(contentItems)
    .where(
      and(
        eq(contentItems.id, contentId),
        eq(contentItems.workspaceId, workspace.id),
      ),
    );

  revalidatePath("/content");
  revalidatePath("/");
  redirect(
    buildContentListPath({
      feedback: "success",
      message: "Content deleted.",
    }),
  );
}

export async function duplicateContent(formData: FormData) {
  const db = getDb();
  const workspace = await requireWorkspaceWriteAccess();
  const contentId = parsePositiveInteger(readText(formData, "contentId"));

  if (contentId === null) {
    redirect(
      buildContentListPath({
        feedback: "error",
        message: "We could not find the content item you tried to duplicate.",
      }),
    );
  }

  const sourceRows = await db
    .select({
      id: contentItems.id,
      body: contentItems.body,
      notes: contentItems.notes,
      tags: contentItems.tags,
    })
    .from(contentItems)
    .where(
      and(
        eq(contentItems.id, contentId),
        eq(contentItems.workspaceId, workspace.id),
      ),
    )
    .limit(1);

  const sourceContent = sourceRows[0];

  if (!sourceContent) {
    redirect(
      buildContentListPath({
        feedback: "error",
        message: "That content item is no longer available in this workspace.",
      }),
    );
  }

  const sourceVariants = await db
    .select({
      id: variants.id,
      platform: variants.platform,
      title: variants.title,
      body: variants.body,
      status: variants.status,
      validationIssues: variants.validationIssues,
      lastGeneratedAt: variants.lastGeneratedAt,
    })
    .from(variants)
    .where(eq(variants.contentItemId, contentId));

  const sourcePreferredAccounts = sourceVariants.length
    ? await db
        .select({
          variantId: variantPreferredAccounts.variantId,
          connectedAccountId: variantPreferredAccounts.connectedAccountId,
        })
        .from(variantPreferredAccounts)
        .innerJoin(variants, eq(variants.id, variantPreferredAccounts.variantId))
        .where(eq(variants.contentItemId, contentId))
    : [];

  const duplicatedContent = await db.transaction(async (tx) => {
    const createdContentRows = await tx
      .insert(contentItems)
      .values({
        workspaceId: workspace.id,
        title: null,
        body: sourceContent.body,
        stage: "draft",
        tags: sourceContent.tags,
        notes: sourceContent.notes,
        archivedAt: null,
      })
      .returning({ id: contentItems.id });

    const createdContent = createdContentRows[0];
    const variantIdMap = new Map<number, number>();

    for (const sourceVariant of sourceVariants) {
      const createdVariantRows = await tx
        .insert(variants)
        .values({
          contentItemId: createdContent.id,
          platform: sourceVariant.platform,
          title: sourceVariant.title,
          body: sourceVariant.body,
          status: sourceVariant.status,
          validationIssues: sourceVariant.validationIssues,
          lastGeneratedAt: sourceVariant.lastGeneratedAt,
        })
        .returning({ id: variants.id });

      variantIdMap.set(sourceVariant.id, createdVariantRows[0].id);
    }

    const duplicatedPreferredAccounts = sourcePreferredAccounts
      .map((row) => {
        const duplicatedVariantId = variantIdMap.get(row.variantId);

        if (!duplicatedVariantId) {
          return null;
        }

        return {
          variantId: duplicatedVariantId,
          connectedAccountId: row.connectedAccountId,
        };
      })
      .filter(Boolean) as Array<{
      variantId: number;
      connectedAccountId: number;
    }>;

    if (duplicatedPreferredAccounts.length > 0) {
      await tx.insert(variantPreferredAccounts).values(duplicatedPreferredAccounts);
    }

    return createdContent;
  });

  revalidatePath("/content");
  revalidatePath("/");

  redirect(
    buildContentEditorPath(duplicatedContent.id, {
      message:
        "Content duplicated. Variants and remembered accounts were copied, but schedules and publishing history were left behind.",
    }),
  );
}

export async function approveContentReviewItems(formData: FormData) {
  const db = getDb();
  const workspace = await requireWorkspaceWriteAccess();
  const contentId = parsePositiveInteger(readText(formData, "contentId"));

  if (workspace.role !== "owner") {
    redirect(
      buildContentListPath({
        feedback: "error",
        message: "Only workspace admins can approve channel versions.",
      }),
    );
  }

  if (contentId === null) {
    redirect(
      buildContentListPath({
        feedback: "error",
        message: "We could not find the post you tried to approve.",
      }),
    );
  }

  const variantRows = await db
    .select({
      id: variants.id,
      platform: variants.platform,
      status: variants.status,
      validationIssues: variants.validationIssues,
      settings: variants.settings,
    })
    .from(variants)
    .innerJoin(contentItems, eq(contentItems.id, variants.contentItemId))
    .where(
      and(
        eq(contentItems.id, contentId),
        eq(contentItems.workspaceId, workspace.id),
        isNull(contentItems.archivedAt),
      ),
    );

  if (variantRows.length === 0) {
    redirect(
      buildContentListPath({
        feedback: "error",
        message: "That post is no longer available in this workspace.",
      }),
    );
  }

  const approvableVariants = variantRows.filter(
    (row) =>
      row.status === "ready"
      && (row.validationIssues?.length ?? 0) === 0
      && getVariantReviewState(row.settings) === "ready_for_review",
  );

  if (approvableVariants.length === 0) {
    redirect(
      buildContentListPath({
        feedback: "error",
        message: "This post has no review-ready channel versions left to approve.",
      }),
    );
  }

  const now = new Date();

  await db.transaction(async (tx) => {
    for (const variant of approvableVariants) {
      await tx
        .update(variants)
        .set({
          settings: {
            ...normalizeVariantSettings(variant.settings),
            reviewState: "approved",
          },
          updatedAt: now,
        })
        .where(eq(variants.id, variant.id));
    }

    await tx
      .update(contentItems)
      .set({
        updatedAt: now,
      })
      .where(eq(contentItems.id, contentId));

    await appendWorkspaceActivityEvents(
      tx,
      approvableVariants.map((variant) => ({
        workspaceId: workspace.id,
        eventType: "content_review_approved" as const,
        actorUserId: workspace.currentUserId,
        metadata: {
          contentItemId: contentId,
          variantId: variant.id,
          platform: variant.platform,
          fromReviewState: "ready_for_review",
          toReviewState: "approved",
          source: "content_list",
        },
      })),
    );
  });

  revalidatePath("/content");
  revalidatePath(`/content/${contentId}`);
  revalidatePath("/notifications");
  revalidatePath("/dashboard");

  redirect(
    buildContentListPath({
      feedback: "success",
      message:
        approvableVariants.length === 1
          ? "Approved 1 channel version from the review queue."
          : `Approved ${approvableVariants.length} channel versions from the review queue.`,
    }),
  );
}
