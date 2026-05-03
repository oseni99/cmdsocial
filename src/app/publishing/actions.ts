"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getDb } from "@/lib/db/client";
import { requireWorkspaceWriteAccess } from "@/lib/db/workspace";
import { connectedAccounts, contentItems, publicationMedia, publications, variants } from "@/lib/db/schema";
import {
  findExistingExactDuplicatePublicationKeys,
  getExactDuplicatePublicationKey,
} from "@/lib/publishing/exact-duplicate-guards";
import { getInitialPublicationAttemptAt } from "@/lib/publishing/lead-time";
import { appendPublicationEvent } from "@/lib/publishing/publication-events";

function buildPublishingPath(
  feedback: "success" | "error",
  message: string,
  status?: string | null,
) {
  const searchParams = new URLSearchParams();
  searchParams.set("feedback", feedback);
  searchParams.set("message", message);

  if (status && status !== "all") {
    searchParams.set("status", status);
  }

  return `/publishing?${searchParams.toString()}`;
}

function isPublicationExactDuplicateConstraintError(error: unknown) {
  if (!error || typeof error !== "object") {
    return false;
  }

  const candidate = error as { code?: string; constraint?: string };
  return (
    candidate.code === "23505"
    && candidate.constraint === "publications_variant_connected_account_scheduled_for_unique"
  );
}

export async function retryPublicationNow(formData: FormData) {
  const publicationId = Number(formData.get("publicationId"));
  const returnStatus = String(formData.get("returnStatus") ?? "all").trim();

  if (!Number.isInteger(publicationId) || publicationId <= 0) {
    redirect(
      buildPublishingPath(
        "error",
        "Choose a valid failed publication before retrying it.",
        returnStatus,
      ),
    );
  }

  const workspace = await requireWorkspaceWriteAccess();
  const db = getDb();

  const rows = await db
    .select({
      publicationId: publications.id,
      publicationStatus: publications.status,
      contentItemId: contentItems.id,
      variantId: publications.variantId,
      connectedAccountId: publications.connectedAccountId,
    })
    .from(publications)
    .innerJoin(variants, eq(variants.id, publications.variantId))
    .innerJoin(contentItems, eq(contentItems.id, variants.contentItemId))
    .innerJoin(connectedAccounts, eq(connectedAccounts.id, publications.connectedAccountId))
    .where(
      and(
        eq(publications.id, publicationId),
        eq(connectedAccounts.workspaceId, workspace.id),
      ),
    )
    .limit(1);

  const publication = rows[0];

  if (!publication) {
    redirect(
      buildPublishingPath(
        "error",
        "That publication could not be found in this workspace.",
        returnStatus,
      ),
    );
  }

  if (publication.publicationStatus !== "failed") {
    redirect(
      buildPublishingPath(
        "error",
        "Only failed publications can be retried from Publishing right now.",
        returnStatus,
      ),
    );
  }

  const now = new Date();

  await db
    .update(publications)
    .set({
      status: "scheduled",
      nextRetryAt: now,
      processingStartedAt: null,
      processingWorkerId: null,
      lastErrorCode: null,
      lastErrorMessage: null,
      updatedAt: now,
    })
    .where(eq(publications.id, publicationId));

  await appendPublicationEvent({
    publicationId,
    fromStatus: "failed",
    toStatus: "scheduled",
    reasonCode: "manual_retry_requested",
    reasonMessage: "A user requested an immediate retry from Publishing.",
    actorType: "user",
  });

  revalidatePath("/publishing");
  revalidatePath(`/content/${publication.contentItemId}`);
  revalidatePath("/content");

  redirect(
    buildPublishingPath(
      "success",
      "Retry queued. The worker will pick it up on its next pass.",
      returnStatus,
    ),
  );
}

export async function cancelPublication(formData: FormData) {
  const publicationId = Number(formData.get("publicationId"));
  const returnStatus = String(formData.get("returnStatus") ?? "all").trim();

  if (!Number.isInteger(publicationId) || publicationId <= 0) {
    redirect(
      buildPublishingPath(
        "error",
        "Choose a valid publication before canceling it.",
        returnStatus,
      ),
    );
  }

  const workspace = await requireWorkspaceWriteAccess();
  const db = getDb();

  const rows = await db
    .select({
      publicationId: publications.id,
      publicationStatus: publications.status,
      contentItemId: contentItems.id,
      variantId: publications.variantId,
      connectedAccountId: publications.connectedAccountId,
    })
    .from(publications)
    .innerJoin(variants, eq(variants.id, publications.variantId))
    .innerJoin(contentItems, eq(contentItems.id, variants.contentItemId))
    .innerJoin(connectedAccounts, eq(connectedAccounts.id, publications.connectedAccountId))
    .where(
      and(
        eq(publications.id, publicationId),
        eq(connectedAccounts.workspaceId, workspace.id),
      ),
    )
    .limit(1);

  const publication = rows[0];

  if (!publication) {
    redirect(
      buildPublishingPath(
        "error",
        "That publication could not be found in this workspace.",
        returnStatus,
      ),
    );
  }

  const cancelableStatuses = new Set(["scheduled", "failed", "reconnect_needed"]);

  if (!cancelableStatuses.has(publication.publicationStatus)) {
    redirect(
      buildPublishingPath(
        "error",
        "Only scheduled, failed, or reconnect-needed publications can be canceled right now.",
        returnStatus,
      ),
    );
  }

  await db
    .update(publications)
    .set({
      status: "canceled",
      nextRetryAt: null,
      processingStartedAt: null,
      processingWorkerId: null,
      updatedAt: new Date(),
    })
    .where(eq(publications.id, publicationId));

  await appendPublicationEvent({
    publicationId,
    fromStatus: publication.publicationStatus as
      | "scheduled"
      | "publishing"
      | "published"
      | "failed"
      | "reconnect_needed"
      | "canceled",
    toStatus: "canceled",
    reasonCode: "publication_canceled",
    reasonMessage: "A user canceled the publication from Publishing.",
    actorType: "user",
  });

  revalidatePath("/publishing");
  revalidatePath(`/content/${publication.contentItemId}`);
  revalidatePath("/content");

  redirect(
    buildPublishingPath(
      "success",
      "Publication canceled. You can reschedule it later from Publishing if you need to.",
      returnStatus,
    ),
  );
}

export async function reschedulePublication(formData: FormData) {
  const publicationId = Number(formData.get("publicationId"));
  const returnStatus = String(formData.get("returnStatus") ?? "all").trim();
  const scheduledForInput = String(formData.get("scheduledFor") ?? "").trim();

  if (!Number.isInteger(publicationId) || publicationId <= 0) {
    redirect(
      buildPublishingPath(
        "error",
        "Choose a valid publication before rescheduling it.",
        returnStatus,
      ),
    );
  }

  if (!scheduledForInput) {
    redirect(
      buildPublishingPath(
        "error",
        "Choose a publish time before rescheduling this post.",
        returnStatus,
      ),
    );
  }

  const scheduledFor = new Date(scheduledForInput);

  if (Number.isNaN(scheduledFor.getTime())) {
    redirect(
      buildPublishingPath(
        "error",
        "Enter a valid publish time before rescheduling this post.",
        returnStatus,
      ),
    );
  }

  const workspace = await requireWorkspaceWriteAccess();
  const db = getDb();

  const rows = await db
    .select({
      publicationId: publications.id,
      publicationStatus: publications.status,
      contentItemId: contentItems.id,
      variantId: publications.variantId,
      connectedAccountId: publications.connectedAccountId,
    })
    .from(publications)
    .innerJoin(variants, eq(variants.id, publications.variantId))
    .innerJoin(contentItems, eq(contentItems.id, variants.contentItemId))
    .innerJoin(connectedAccounts, eq(connectedAccounts.id, publications.connectedAccountId))
    .where(
      and(
        eq(publications.id, publicationId),
        eq(connectedAccounts.workspaceId, workspace.id),
      ),
    )
    .limit(1);

  const publication = rows[0];

  if (!publication) {
    redirect(
      buildPublishingPath(
        "error",
        "That publication could not be found in this workspace.",
        returnStatus,
      ),
    );
  }

  const reschedulableStatuses = new Set(["scheduled", "failed", "reconnect_needed", "canceled"]);

  const mediaRows = await db
    .select({
      kind: publicationMedia.kind,
    })
    .from(publicationMedia)
    .where(eq(publicationMedia.publicationId, publicationId));

  if (!reschedulableStatuses.has(publication.publicationStatus)) {
    redirect(
      buildPublishingPath(
        "error",
        "Only scheduled, failed, reconnect-needed, or canceled publications can be rescheduled right now.",
        returnStatus,
      ),
    );
  }

  const duplicateScheduleKeys = await findExistingExactDuplicatePublicationKeys({
    candidates: [
      {
        variantId: publication.variantId,
        connectedAccountId: publication.connectedAccountId,
      },
    ],
    excludePublicationIds: [publicationId],
    scheduledFor,
  });

  if (
    duplicateScheduleKeys.has(
      getExactDuplicatePublicationKey({
        variantId: publication.variantId,
        connectedAccountId: publication.connectedAccountId,
      }),
    )
  ) {
    redirect(
      buildPublishingPath(
        "error",
        "This post is already scheduled for that exact account and time.",
        returnStatus,
      ),
    );
  }

  try {
    await db
      .update(publications)
      .set({
        status: "scheduled",
        scheduledFor,
        nextRetryAt: getInitialPublicationAttemptAt({
          scheduledFor,
          mediaKinds: mediaRows.map((media) => media.kind),
        }),
        processingStartedAt: null,
        processingWorkerId: null,
        lastErrorCode: null,
        lastErrorMessage: null,
        updatedAt: new Date(),
      })
      .where(eq(publications.id, publicationId));

    await appendPublicationEvent({
      publicationId,
      fromStatus: publication.publicationStatus as
        | "scheduled"
        | "publishing"
        | "published"
        | "failed"
        | "reconnect_needed"
        | "canceled",
      toStatus: "scheduled",
      reasonCode: "publication_rescheduled",
      reasonMessage: "A user changed the publish time from Publishing.",
      actorType: "user",
      metadata: {
        scheduledFor: scheduledFor.toISOString(),
      },
    });
  } catch (error) {
    if (isPublicationExactDuplicateConstraintError(error)) {
      redirect(
        buildPublishingPath(
          "error",
          "This post is already scheduled for that exact account and time.",
          returnStatus,
        ),
      );
    }

    throw error;
  }

  revalidatePath("/publishing");
  revalidatePath(`/content/${publication.contentItemId}`);
  revalidatePath("/content");

  redirect(
    buildPublishingPath(
      "success",
      "Publication rescheduled. The worker will wait for the new publish time.",
      returnStatus,
    ),
  );
}
