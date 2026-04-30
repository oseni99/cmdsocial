"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getDb } from "@/lib/db/client";
import { requireCurrentUserWorkspaceAccess } from "@/lib/db/workspace";
import { workspaceNotificationStates } from "@/lib/db/schema";

function getTrimmedFormValue(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function buildNotificationsPath(filter: string) {
  if (filter === "accounts" || filter === "publishing" || filter === "invites") {
    return `/notifications?filter=${filter}`;
  }

  return "/notifications";
}

async function upsertNotificationState(params: {
  notificationKey: string;
  notificationKind: string;
  readAt: Date | null;
  resolvedAt: Date | null;
}) {
  const db = getDb();
  const workspace = await requireCurrentUserWorkspaceAccess();

  await db
    .insert(workspaceNotificationStates)
    .values({
      workspaceId: workspace.id,
      notificationKey: params.notificationKey,
      notificationKind: params.notificationKind,
      readAt: params.readAt,
      resolvedAt: params.resolvedAt,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [
        workspaceNotificationStates.workspaceId,
        workspaceNotificationStates.notificationKey,
      ],
      set: {
        notificationKind: params.notificationKind,
        readAt: params.readAt,
        resolvedAt: params.resolvedAt,
        updatedAt: new Date(),
      },
    });
}

async function upsertManyNotificationStates(params: {
  items: Array<{
    notificationKey: string;
    notificationKind: string;
    readAt: Date | null;
    resolvedAt: Date | null;
  }>;
}) {
  for (const item of params.items) {
    await upsertNotificationState(item);
  }
}

export async function markNotificationRead(formData: FormData) {
  const notificationKey = getTrimmedFormValue(formData, "notificationKey");
  const notificationKind = getTrimmedFormValue(formData, "notificationKind");
  const filter = getTrimmedFormValue(formData, "filter");

  if (!notificationKey || !notificationKind) {
    redirect(buildNotificationsPath(filter));
  }

  await upsertNotificationState({
    notificationKey,
    notificationKind,
    readAt: new Date(),
    resolvedAt: null,
  });

  revalidatePath("/dashboard");
  revalidatePath("/notifications");
  redirect(buildNotificationsPath(filter));
}

export async function markNotificationUnread(formData: FormData) {
  const db = getDb();
  const workspace = await requireCurrentUserWorkspaceAccess();
  const notificationKey = getTrimmedFormValue(formData, "notificationKey");
  const filter = getTrimmedFormValue(formData, "filter");

  if (!notificationKey) {
    redirect(buildNotificationsPath(filter));
  }

  await db
    .update(workspaceNotificationStates)
    .set({
      readAt: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(workspaceNotificationStates.workspaceId, workspace.id),
        eq(workspaceNotificationStates.notificationKey, notificationKey),
      ),
    );

  revalidatePath("/dashboard");
  revalidatePath("/notifications");
  redirect(buildNotificationsPath(filter));
}

export async function resolveNotification(formData: FormData) {
  const notificationKey = getTrimmedFormValue(formData, "notificationKey");
  const notificationKind = getTrimmedFormValue(formData, "notificationKind");
  const filter = getTrimmedFormValue(formData, "filter");
  const now = new Date();

  if (!notificationKey || !notificationKind) {
    redirect(buildNotificationsPath(filter));
  }

  await upsertNotificationState({
    notificationKey,
    notificationKind,
    readAt: now,
    resolvedAt: now,
  });

  revalidatePath("/dashboard");
  revalidatePath("/notifications");
  redirect(buildNotificationsPath(filter));
}

export async function reopenNotification(formData: FormData) {
  const notificationKey = getTrimmedFormValue(formData, "notificationKey");
  const notificationKind = getTrimmedFormValue(formData, "notificationKind");
  const filter = getTrimmedFormValue(formData, "filter");

  if (!notificationKey || !notificationKind) {
    redirect(buildNotificationsPath(filter));
  }

  await upsertNotificationState({
    notificationKey,
    notificationKind,
    readAt: new Date(),
    resolvedAt: null,
  });

  revalidatePath("/dashboard");
  revalidatePath("/notifications");
  redirect(buildNotificationsPath(filter));
}

export async function markAllNotificationsRead(formData: FormData) {
  const filter = getTrimmedFormValue(formData, "filter");
  const notificationKeys = formData
    .getAll("notificationKey")
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0);
  const notificationKinds = formData
    .getAll("notificationKind")
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0);

  if (notificationKeys.length === 0 || notificationKeys.length !== notificationKinds.length) {
    redirect(buildNotificationsPath(filter));
  }

  const now = new Date();

  await upsertManyNotificationStates({
    items: notificationKeys.map((notificationKey, index) => ({
      notificationKey,
      notificationKind: notificationKinds[index] ?? "notification",
      readAt: now,
      resolvedAt: null,
    })),
  });

  revalidatePath("/dashboard");
  revalidatePath("/notifications");
  redirect(buildNotificationsPath(filter));
}

export async function resolveAllNotifications(formData: FormData) {
  const filter = getTrimmedFormValue(formData, "filter");
  const notificationKeys = formData
    .getAll("notificationKey")
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0);
  const notificationKinds = formData
    .getAll("notificationKind")
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0);

  if (notificationKeys.length === 0 || notificationKeys.length !== notificationKinds.length) {
    redirect(buildNotificationsPath(filter));
  }

  const now = new Date();

  await upsertManyNotificationStates({
    items: notificationKeys.map((notificationKey, index) => ({
      notificationKey,
      notificationKind: notificationKinds[index] ?? "notification",
      readAt: now,
      resolvedAt: now,
    })),
  });

  revalidatePath("/dashboard");
  revalidatePath("/notifications");
  redirect(buildNotificationsPath(filter));
}
