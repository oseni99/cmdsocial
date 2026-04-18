"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getDb } from "@/lib/db/client";
import { requireDefaultWorkspace } from "@/lib/db/workspace";
import {
  connectedAccounts,
  contentItems,
  publications,
  variants,
} from "@/lib/db/schema";
import { getVariantValidationIssues } from "@/lib/content/variant-validation";
import { isSupportedPublishingPlatform } from "@/lib/publishing/platforms/types";
import { processDuePublications } from "@/lib/publishing/queue";

function buildQueuePath(
  feedback: "success" | "error",
  message: string,
  extras?: Record<string, string>,
) {
  const searchParams = new URLSearchParams();
  searchParams.set("feedback", feedback);
  searchParams.set("message", message);

  if (extras) {
    for (const [key, value] of Object.entries(extras)) {
      searchParams.set(key, value);
    }
  }

  return `/queue?${searchParams.toString()}`;
}

export async function processQueueNow() {
  let summary: Awaited<ReturnType<typeof processDuePublications>>;

  try {
    summary = await processDuePublications({ limit: 10 });
  } catch {
    redirect(
      buildQueuePath(
        "error",
        "The queue processor hit an unexpected error. Check the local logs and try again.",
      ),
    );
  }

  revalidatePath("/queue");
  revalidatePath("/");

  if (summary.claimed === 0) {
    redirect(buildQueuePath("success", "No due publications were waiting in the queue."));
  }

  redirect(
    buildQueuePath(
      "success",
      `Processed ${summary.claimed} publication(s): ${summary.published} published, ${summary.retryScheduled} retry scheduled, ${summary.failed} failed, ${summary.reconnectNeeded} need reconnect.`,
    ),
  );
}

export async function schedulePublication(formData: FormData) {
  const variantId = Number(formData.get("variantId"));
  const connectedAccountId = Number(formData.get("connectedAccountId"));
  const scheduledForInput = String(formData.get("scheduledFor") ?? "").trim();

  if (!Number.isInteger(variantId) || variantId <= 0) {
    redirect(
      buildQueuePath("error", "Choose a ready variant before scheduling.", {
        form: "schedule",
      }),
    );
  }

  if (!Number.isInteger(connectedAccountId) || connectedAccountId <= 0) {
    redirect(
      buildQueuePath("error", "Choose the exact connected account to publish through.", {
        form: "schedule",
      }),
    );
  }

  if (!scheduledForInput) {
    redirect(
      buildQueuePath("error", "Choose a publish time before scheduling.", {
        form: "schedule",
      }),
    );
  }

  const scheduledFor = new Date(scheduledForInput);

  if (Number.isNaN(scheduledFor.getTime())) {
    redirect(
      buildQueuePath("error", "Enter a valid publish time.", {
        form: "schedule",
      }),
    );
  }

  const workspace = await requireDefaultWorkspace();
  const db = getDb();

  const variantRows = await db
    .select({
      id: variants.id,
      title: variants.title,
      platform: variants.platform,
      body: variants.body,
      validationIssues: variants.validationIssues,
    })
    .from(variants)
    .innerJoin(contentItems, eq(contentItems.id, variants.contentItemId))
    .where(
      and(
        eq(variants.id, variantId),
        eq(variants.status, "ready"),
        eq(contentItems.workspaceId, workspace.id),
      ),
    )
    .limit(1);

  const connectedAccountRows = await db
    .select({
      id: connectedAccounts.id,
      platform: connectedAccounts.platform,
      accountLabel: connectedAccounts.userLabel,
      status: connectedAccounts.status,
    })
    .from(connectedAccounts)
    .where(
      and(
        eq(connectedAccounts.id, connectedAccountId),
        eq(connectedAccounts.workspaceId, workspace.id),
      ),
    )
    .limit(1);

  const variant = variantRows[0];
  const connectedAccount = connectedAccountRows[0];

  if (!variant) {
    redirect(
      buildQueuePath(
        "error",
        "That variant is missing or not ready yet.",
        {
          form: "schedule",
        },
      ),
    );
  }

  if (!connectedAccount) {
    redirect(
      buildQueuePath("error", "That connected account could not be found in this workspace.", {
        form: "schedule",
      }),
    );
  }

  if (connectedAccount.status === "disconnected") {
    redirect(
      buildQueuePath("error", "Reconnect or replace that account before scheduling to it.", {
        form: "schedule",
      }),
    );
  }

  if (variant.platform !== connectedAccount.platform) {
    redirect(
      buildQueuePath(
        "error",
        `That account is for ${connectedAccount.platform}, but the variant is for ${variant.platform}.`,
        {
          form: "schedule",
        },
      ),
    );
  }

  if (!isSupportedPublishingPlatform(variant.platform)) {
    redirect(
      buildQueuePath(
        "error",
        `${variant.platform} scheduling is not supported in this build yet. Connect the account now, then wait for the publish slice.`,
        {
          form: "schedule",
        },
      ),
    );
  }

  const validationIssues =
    variant.validationIssues.length > 0
      ? variant.validationIssues
      : getVariantValidationIssues({
          platform: variant.platform,
          body: variant.body,
        });

  if (validationIssues.length > 0) {
    redirect(
      buildQueuePath("error", validationIssues[0], {
        form: "schedule",
      }),
    );
  }

  if (variant.platform === "x") {
    const conflictingRows = await db
      .select({
        connectedAccountId: connectedAccounts.id,
        accountLabel: connectedAccounts.userLabel,
      })
      .from(publications)
      .innerJoin(connectedAccounts, eq(connectedAccounts.id, publications.connectedAccountId))
      .where(
        and(
          eq(connectedAccounts.workspaceId, workspace.id),
          eq(connectedAccounts.platform, "x"),
          eq(publications.bodySnapshot, variant.body),
        ),
      );

    const conflicts = conflictingRows.filter(
      (row) => row.connectedAccountId !== connectedAccount.id,
    );

    if (conflicts.length > 0) {
      const conflictLabels = Array.from(new Set(conflicts.map((row) => row.accountLabel)));

      redirect(
        buildQueuePath(
          "error",
          `This exact X post is already scheduled or published through ${conflictLabels.join(", ")}. Create a distinct X version before sending it through another X account.`,
          {
            form: "schedule",
          },
        ),
      );
    }
  }

  try {
    await db.insert(publications).values({
      variantId: variant.id,
      connectedAccountId: connectedAccount.id,
      titleSnapshot: variant.title,
      bodySnapshot: variant.body,
      scheduledFor,
      status: "scheduled",
    });
  } catch {
    redirect(
      buildQueuePath(
        "error",
        "The publication could not be scheduled. Check the local setup and try again.",
        {
          form: "schedule",
        },
      ),
    );
  }

  revalidatePath("/queue");
  redirect(
    buildQueuePath(
      "success",
      `Scheduled the ${variant.platform} variant to publish through ${connectedAccount.accountLabel}.`,
    ),
  );
}
