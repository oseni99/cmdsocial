"use server";

import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";

import { requireCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { users } from "@/lib/db/schema";
import { isValidOptionalDisplayName } from "@/lib/forms/server-action-validation";

function encodeSettingsFeedbackPath(params: {
  feedback: "error" | "success";
  message: string;
}) {
  const searchParams = new URLSearchParams({
    feedback: params.feedback,
    message: params.message,
  });

  return `/settings?${searchParams.toString()}`;
}

function getTrimmedFormValue(formData: FormData, key: string) {
  const value = formData.get(key);

  return typeof value === "string" ? value.trim() : "";
}

export async function updateAccountDisplayName(formData: FormData) {
  const db = getDb();
  const currentUser = await requireCurrentUser();
  const displayName = getTrimmedFormValue(formData, "displayName");
  const storedDisplayName = displayName || null;

  if (!isValidOptionalDisplayName(storedDisplayName ?? "")) {
    redirect(encodeSettingsFeedbackPath({
      feedback: "error",
      message: "Display names must stay within 255 characters.",
    }));
  }

  await db
    .update(users)
    .set({
      displayName: storedDisplayName,
      updatedAt: new Date(),
    })
    .where(eq(users.id, currentUser.userId));

  redirect(encodeSettingsFeedbackPath({
    feedback: "success",
    message: storedDisplayName
      ? "Your account name was updated."
      : "Your account name was cleared.",
  }));
}
