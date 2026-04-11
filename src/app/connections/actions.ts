"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getDb } from "@/lib/db/client";
import { requireDefaultWorkspace } from "@/lib/db/workspace";
import { connectedAccounts } from "@/lib/db/schema";

type FeedbackKind = "success" | "error";

type ConnectionsRedirectOptions = {
  feedback?: FeedbackKind;
  message?: string;
  focusAccountId?: number;
  form?: "rename";
};

function readText(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function buildConnectionsPath(options: ConnectionsRedirectOptions = {}) {
  const searchParams = new URLSearchParams();

  if (options.feedback) {
    searchParams.set("feedback", options.feedback);
  }

  if (options.message) {
    searchParams.set("message", options.message);
  }

  if (options.focusAccountId) {
    searchParams.set("focusAccountId", String(options.focusAccountId));
  }

  if (options.form) {
    searchParams.set("form", options.form);
  }

  const query = searchParams.toString();

  return query ? `/connections?${query}` : "/connections";
}

export async function renameConnectedAccount(formData: FormData) {
  const accountId = Number(readText(formData, "accountId"));
  const userLabel = readText(formData, "userLabel");

  if (!accountId) {
    redirect(
      buildConnectionsPath({
        feedback: "error",
        message: "We could not find the account you tried to rename.",
      }),
    );
  }

  if (!userLabel) {
    redirect(
      buildConnectionsPath({
        feedback: "error",
        message: "Enter a label like myrand4acct so this account stays easy to identify.",
        focusAccountId: accountId,
        form: "rename",
      }),
    );
  }

  const workspace = await requireDefaultWorkspace();
  const db = getDb();

  const accountRows = await db
    .select({
      id: connectedAccounts.id,
      currentLabel: connectedAccounts.userLabel,
    })
    .from(connectedAccounts)
    .where(
      and(
        eq(connectedAccounts.id, accountId),
        eq(connectedAccounts.workspaceId, workspace.id),
      ),
    )
    .limit(1);

  const account = accountRows[0];

  if (!account) {
    redirect(
      buildConnectionsPath({
        feedback: "error",
        message: "That account is no longer available in this workspace.",
      }),
    );
  }

  const duplicateRows = await db
    .select({
      id: connectedAccounts.id,
      userLabel: connectedAccounts.userLabel,
    })
    .from(connectedAccounts)
    .where(eq(connectedAccounts.workspaceId, workspace.id));

  const normalizedLabel = userLabel.toLowerCase();
  const duplicate = duplicateRows.find(
    (row) => row.id !== account.id && row.userLabel.toLowerCase() === normalizedLabel,
  );

  if (duplicate) {
    redirect(
      buildConnectionsPath({
        feedback: "error",
        message: `The label "${userLabel}" is already in use. Choose a unique name for this workspace.`,
        focusAccountId: accountId,
        form: "rename",
      }),
    );
  }

  if (account.currentLabel === userLabel) {
    redirect(
      buildConnectionsPath({
        feedback: "success",
        message: `That account is already labeled ${userLabel}.`,
      }),
    );
  }

  await db
    .update(connectedAccounts)
    .set({
      userLabel,
      updatedAt: new Date(),
    })
    .where(eq(connectedAccounts.id, account.id));

  revalidatePath("/connections");
  revalidatePath("/queue");

  redirect(
    buildConnectionsPath({
      feedback: "success",
      message: `Account label updated to ${userLabel}.`,
      focusAccountId: account.id,
    }),
  );
}
