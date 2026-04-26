"use server";

import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getDb } from "@/lib/db/client";
import { requireWorkspaceOwner } from "@/lib/db/workspace";
import {
  isValidConnectedAccountLabel,
  parsePositiveInteger,
} from "@/lib/forms/server-action-validation";
import {
  connectedAccounts,
  publications,
  variantPreferredAccounts,
} from "@/lib/db/schema";

type FeedbackKind = "success" | "error";

type ConnectionsRedirectOptions = {
  feedback?: FeedbackKind;
  message?: string;
  focusAccountId?: number;
  form?: "rename" | "remove";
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
  const accountId = parsePositiveInteger(readText(formData, "accountId"));
  const userLabel = readText(formData, "userLabel");

  if (accountId === null) {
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

  if (!isValidConnectedAccountLabel(userLabel)) {
    redirect(
      buildConnectionsPath({
        feedback: "error",
        message: "Use an account label between 1 and 255 characters.",
        focusAccountId: accountId,
        form: "rename",
      }),
    );
  }

  const workspace = await requireWorkspaceOwner();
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

const BLOCKING_REMOVE_PUBLICATION_STATUSES = [
  "scheduled",
  "publishing",
  "reconnect_needed",
] as const;

export async function removeConnectedAccount(formData: FormData) {
  const accountId = parsePositiveInteger(readText(formData, "accountId"));

  if (accountId === null) {
    redirect(
      buildConnectionsPath({
        feedback: "error",
        message: "We could not find the account you tried to remove.",
      }),
    );
  }

  const workspace = await requireWorkspaceOwner();
  const db = getDb();

  const accountRows = await db
    .select({
      id: connectedAccounts.id,
      accountLabel: connectedAccounts.userLabel,
      status: connectedAccounts.status,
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

  if (account.status === "disconnected") {
    redirect(
      buildConnectionsPath({
        feedback: "success",
        message: `${account.accountLabel} is already removed from future use.`,
      }),
    );
  }

  const blockingPublicationRows = await db
    .select({
      id: publications.id,
      status: publications.status,
    })
    .from(publications)
    .where(
      and(
        eq(publications.connectedAccountId, account.id),
        inArray(publications.status, [...BLOCKING_REMOVE_PUBLICATION_STATUSES]),
      ),
    );

  if (blockingPublicationRows.length > 0) {
    const scheduledCount = blockingPublicationRows.filter(
      (row) => row.status === "scheduled",
    ).length;
    const publishingCount = blockingPublicationRows.filter(
      (row) => row.status === "publishing",
    ).length;
    const reconnectCount = blockingPublicationRows.filter(
      (row) => row.status === "reconnect_needed",
    ).length;

    const blockingSummary = [
      scheduledCount > 0 ? `${scheduledCount} scheduled` : null,
      publishingCount > 0 ? `${publishingCount} publishing` : null,
      reconnectCount > 0 ? `${reconnectCount} reconnect-needed` : null,
    ]
      .filter(Boolean)
      .join(", ");

    redirect(
      buildConnectionsPath({
        feedback: "error",
        message: `Remove or reschedule this account's active work first (${blockingSummary}). ${account.accountLabel} stays connected until those posts are cleared.`,
        focusAccountId: account.id,
        form: "remove",
      }),
    );
  }

  await db.delete(variantPreferredAccounts).where(
    eq(variantPreferredAccounts.connectedAccountId, account.id),
  );

  await db
    .update(connectedAccounts)
    .set({
      status: "disconnected",
      updatedAt: new Date(),
    })
    .where(eq(connectedAccounts.id, account.id));

  revalidatePath("/connections");
  revalidatePath("/content");
  revalidatePath("/publishing");

  redirect(
    buildConnectionsPath({
      feedback: "success",
      message: `${account.accountLabel} was removed from future scheduling. Publishing history stays intact.`,
    }),
  );
}
