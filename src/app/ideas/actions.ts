"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, isNull } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { contentItems } from "@/lib/db/schema";
import { requireWorkspaceWriteAccess } from "@/lib/db/workspace";
import {
  isValidOptionalContentTitle,
  parseIdeaListStatus,
  parsePositiveInteger,
} from "@/lib/forms/server-action-validation";

type FeedbackKind = "success" | "error";

type IdeasRedirectOptions = {
  feedback?: FeedbackKind;
  message?: string;
  focusIdeaId?: number;
  form?: "create" | "edit";
};

function readText(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function parseTags(raw: string) {
  return raw
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
}

function buildIdeasPath(options: IdeasRedirectOptions = {}) {
  const searchParams = new URLSearchParams();

  if (options.feedback) {
    searchParams.set("feedback", options.feedback);
  }

  if (options.message) {
    searchParams.set("message", options.message);
  }

  if (options.focusIdeaId) {
    searchParams.set("focusIdeaId", String(options.focusIdeaId));
  }

  if (options.form) {
    searchParams.set("form", options.form);
  }

  const query = searchParams.toString();

  return query ? `/ideas?${query}` : "/ideas";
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

export async function createIdea(formData: FormData) {
  const db = getDb();
  const workspace = await requireWorkspaceWriteAccess();
  const title = readText(formData, "title");
  const body = readText(formData, "body");
  const tags = parseTags(readText(formData, "tags"));

  if (!body) {
    redirect(
      buildIdeasPath({
        feedback: "error",
        message: "Idea body is required before it can be saved.",
        form: "create",
      }),
    );
  }

  if (!isValidOptionalContentTitle(title)) {
    redirect(
      buildIdeasPath({
        feedback: "error",
        message: "Idea titles must stay within 255 characters.",
        form: "create",
      }),
    );
  }

  await db.insert(contentItems).values({
    workspaceId: workspace.id,
    title: title || null,
    body,
    stage: "idea",
    tags,
  });

  revalidatePath("/ideas");
  revalidatePath("/");
  redirect(
    buildIdeasPath({
      feedback: "success",
      message: "Idea saved to the inbox.",
    }),
  );
}

export async function updateIdea(formData: FormData) {
  const db = getDb();
  const workspace = await requireWorkspaceWriteAccess();
  const ideaId = parsePositiveInteger(readText(formData, "ideaId"));
  const title = readText(formData, "title");
  const body = readText(formData, "body");
  const tags = parseTags(readText(formData, "tags"));

  if (ideaId === null) {
    redirect(
      buildIdeasPath({
        feedback: "error",
        message: "We could not find the idea you tried to edit.",
      }),
    );
  }

  if (!body) {
    redirect(
      buildIdeasPath({
        feedback: "error",
        message: "Idea body is required before changes can be saved.",
        focusIdeaId: ideaId,
        form: "edit",
      }),
    );
  }

  if (!isValidOptionalContentTitle(title)) {
    redirect(
      buildIdeasPath({
        feedback: "error",
        message: "Idea titles must stay within 255 characters.",
        focusIdeaId: ideaId,
        form: "edit",
      }),
    );
  }

  const updatedRows = await db
    .update(contentItems)
    .set({
      title: title || null,
      body,
      tags,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(contentItems.id, ideaId),
        eq(contentItems.workspaceId, workspace.id),
        eq(contentItems.stage, "idea"),
      ),
    )
    .returning({ id: contentItems.id });

  if (!updatedRows[0]) {
    redirect(
      buildIdeasPath({
        feedback: "error",
        message: "That idea is no longer available in this workspace.",
      }),
    );
  }

  revalidatePath("/ideas");
  redirect(
    buildIdeasPath({
      feedback: "success",
      message: "Idea updated.",
    }),
  );
}

export async function setIdeaStatus(formData: FormData) {
  const db = getDb();
  const workspace = await requireWorkspaceWriteAccess();
  const ideaId = parsePositiveInteger(readText(formData, "ideaId"));
  const nextStatus = parseIdeaListStatus(readText(formData, "status"));

  if (ideaId === null || nextStatus === null) {
    redirect(
      buildIdeasPath({
        feedback: "error",
        message: "That idea status change could not be applied.",
      }),
    );
  }

  const updatedRows = await db
    .update(contentItems)
    .set({
      archivedAt: nextStatus === "archived" ? new Date() : null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(contentItems.id, ideaId),
        eq(contentItems.workspaceId, workspace.id),
        eq(contentItems.stage, "idea"),
      ),
    )
    .returning({ id: contentItems.id });

  if (!updatedRows[0]) {
    redirect(
      buildIdeasPath({
        feedback: "error",
        message: "That idea could not be updated in this workspace.",
      }),
    );
  }

  revalidatePath("/ideas");
  redirect(
    buildIdeasPath({
      feedback: "success",
      message:
        nextStatus === "archived"
          ? "Idea archived. You can restore it any time."
          : "Idea restored to the active inbox.",
    }),
  );
}

export async function convertIdeaToDraft(formData: FormData) {
  const db = getDb();
  const workspace = await requireWorkspaceWriteAccess();
  const ideaId = parsePositiveInteger(readText(formData, "ideaId"));

  if (ideaId === null) {
    redirect(
      buildIdeasPath({
        feedback: "error",
        message: "We could not find the idea you tried to turn into content.",
      }),
    );
  }

  const updatedRows = await db
    .update(contentItems)
    .set({
      stage: "draft",
      archivedAt: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(contentItems.id, ideaId),
        eq(contentItems.workspaceId, workspace.id),
        eq(contentItems.stage, "idea"),
        isNull(contentItems.archivedAt),
      ),
    )
    .returning({ id: contentItems.id });

  if (!updatedRows[0]) {
    redirect(
      buildIdeasPath({
        feedback: "error",
        message: "Only active ideas can be turned into content.",
      }),
    );
  }

  revalidatePath("/ideas");
  revalidatePath("/content");
  redirect(
    buildContentEditorPath(updatedRows[0].id, {
      message: "Idea turned into content. Keep refining it inside the content detail view.",
    }),
  );
}
