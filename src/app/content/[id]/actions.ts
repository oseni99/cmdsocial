"use server";

import { and, asc, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getDb } from "@/lib/db/client";
import { requireWorkspaceWriteAccess } from "@/lib/db/workspace";
import {
  addContentMediaAssetToVariantSelection,
  attachUploadedImageToContent,
  attachUploadedImageToVariant,
  moveContentMediaAttachment,
  moveVariantMediaAttachment,
  removeContentMediaAttachment,
  removeVariantMediaAttachment,
} from "@/lib/media/assets";
import { getActionErrorMessage, rethrowRedirectError } from "@/lib/navigation/action-redirects";
import {
  connectedAccounts,
  contentItems,
  contentMedia,
  mediaAssets,
  publications,
  variantPreferredAccounts,
  variantMedia,
  variants,
} from "@/lib/db/schema";
import {
  getPlatformMediaSelectionLimit,
  getValidatedVariantStatus,
  getVariantValidationIssues,
  type VariantValidationAttachment,
} from "@/lib/content/variant-validation";
import {
  getVariantReviewState,
  type VariantReviewState,
  type VariantSettings,
} from "@/lib/content/variant-settings";
import {
  createNote as createReviewNoteRecord,
  setReviewNoteResolution,
} from "@/lib/content/review-notes";
import {
  approveVariantWithNote,
  requestVariantChangesWithNote,
} from "@/lib/content/review-notes-approval";
import {
  buildScheduleAllPlatformPlan,
  getAutoCreatedPlatformVersionStatus,
} from "@/lib/content/schedule-all";
import {
  acceptSchedulingIntent,
  resolveSchedulingTimePreflight,
} from "@/lib/content/scheduling";
import { getSchedulingPlatformPolicyFailure } from "@/lib/content/scheduling-platform-policies";
import { formatMediaFeedbackFilename } from "@/app/content/feedback-filenames";
import {
  isValidOptionalContentTitle,
  parseArchiveState,
  parseContentStage,
  parsePositiveInteger,
  parseReorderDirection,
  parseTikTokPhotoMusicMode,
  parseYouTubePrivacyStatus,
  parseVariantStatus,
  parseVariantMediaMode,
  type ValidReorderDirection,
  type ValidTikTokPhotoMusicMode,
  type ValidVariantStatus,
  type ValidVariantMediaMode,
  type ValidYouTubePrivacyStatus,
} from "@/lib/forms/server-action-validation";
import { backfillMissingMediaMetadata } from "@/lib/media/media-metadata";
import { appendWorkspaceActivityEvent } from "@/lib/workspaces/activity-events";

type FeedbackKind = "success" | "error";
const EDITABLE_PLATFORMS = ["x", "linkedin", "instagram", "facebook", "threads", "tiktok", "youtube"] as const;

type EditablePlatform = (typeof EDITABLE_PLATFORMS)[number];
type VariantStatus = ValidVariantStatus;
type VariantMediaMode = ValidVariantMediaMode;
type TikTokPhotoMusicMode = ValidTikTokPhotoMusicMode;
type YouTubePrivacyStatus = ValidYouTubePrivacyStatus;
const VARIANT_REVIEW_STATES = ["draft", "ready_for_review", "changes_requested", "approved"] as const;
type SelectableConnectedAccount = {
  id: number;
  platform: string;
  accountLabel: string;
  status: string;
};

type ScheduleAllVariantState = {
  variantId: number;
  platform: EditablePlatform;
  title: string | null;
  body: string;
  status: VariantStatus;
  reviewState: VariantReviewState;
  validationIssues: string[];
  accounts: Array<{ id: number; label: string }>;
};

type ContentRedirectOptions = {
  feedback?: FeedbackKind;
  message?: string;
  form?: "content" | "variant" | "schedule" | "scheduleAll" | "media";
  platform?: EditablePlatform;
};

type AutosaveContentResult =
  | {
      status: "success";
      savedAt: string;
    }
  | {
      status: "error";
      message: string;
    };

type AutosaveVariantResult =
  | {
      status: "success";
      savedAt: string;
      variantId: number;
      validationIssues: string[];
    }
  | {
      status: "error";
      message: string;
    };

function readText(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function readNumberList(formData: FormData, key: string) {
  return Array.from(
    new Set(
      formData
        .getAll(key)
        .map((value) => (typeof value === "string" ? parsePositiveInteger(value) : null))
        .filter((value): value is number => value !== null),
    ),
  );
}

function readTextList(formData: FormData, key: string) {
  return Array.from(
    new Set(
      formData
        .getAll(key)
        .map((value) => (typeof value === "string" ? value.trim() : ""))
        .filter(Boolean),
    ),
  );
}

function getScheduleErrorMessage(params: {
  error: "missing_schedule" | "invalid_date" | "invalid_time" | "invalid_timezone" | "nonexistent_time";
  scope: "schedule" | "scheduleAll";
  platformLabel?: string;
}) {
  const prefix = params.scope === "schedule" && params.platformLabel
    ? `Saved your ${params.platformLabel} version. `
    : "";

  switch (params.error) {
    case "missing_schedule":
      return params.scope === "scheduleAll"
        ? "Choose a publish date and time before scheduling all selected platforms."
        : `${prefix}Choose a publish date and time before scheduling.`;
    case "invalid_date":
    case "invalid_time":
      return params.scope === "scheduleAll"
        ? "Enter a valid publish date and time before scheduling all selected platforms."
        : `${prefix}Enter a valid publish date and time.`;
    case "invalid_timezone":
      return "The workspace timezone is invalid. Update the workspace timezone before scheduling.";
    case "nonexistent_time":
      return params.scope === "scheduleAll"
        ? "That publish time does not exist in the workspace timezone because of daylight saving. Choose another time."
        : `${prefix}That publish time does not exist in the workspace timezone because of daylight saving. Choose another time.`;
  }
}

function parseTags(raw: string) {
  return raw
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
}

function buildContentPath(contentItemId: number, options: ContentRedirectOptions = {}) {
  const searchParams = new URLSearchParams();

  if (options.feedback) {
    searchParams.set("feedback", options.feedback);
  }

  if (options.message) {
    searchParams.set("message", options.message);
  }

  if (options.form) {
    searchParams.set("form", options.form);
  }

  if (options.platform) {
    searchParams.set("platform", options.platform);
  }

  const query = searchParams.toString();
  return query ? `/content/${contentItemId}?${query}` : `/content/${contentItemId}`;
}

function buildContentListPath(options?: { feedback?: FeedbackKind; message?: string }) {
  const searchParams = new URLSearchParams();

  if (options?.feedback) {
    searchParams.set("feedback", options.feedback);
  }

  if (options?.message) {
    searchParams.set("message", options.message);
  }

  const query = searchParams.toString();

  return query ? `/content?${query}` : "/content";
}

function getVariantSettings(params: {
  platform: EditablePlatform;
  reviewState?: string | null;
  tiktokPhotoMusicMode?: TikTokPhotoMusicMode | null;
  tiktokPrivacyLevel?: string | null;
  tiktokCommentsEnabled?: boolean | null;
  youtubePrivacyStatus?: YouTubePrivacyStatus | null;
  youtubePlaylistId?: string | null;
  youtubePlaylistConnectedAccountId?: number | null;
}): VariantSettings {
  const reviewState = VARIANT_REVIEW_STATES.includes(
    (params.reviewState ?? "") as VariantReviewState,
  )
    ? (params.reviewState as VariantReviewState)
    : "draft";

  if (params.platform === "tiktok") {
    return {
      reviewState,
      tiktokPhotoAutoAddMusic: params.tiktokPhotoMusicMode !== "none",
      ...(params.tiktokPrivacyLevel ? { tiktokPrivacyLevel: params.tiktokPrivacyLevel } : {}),
      ...(typeof params.tiktokCommentsEnabled === "boolean"
        ? { tiktokCommentsEnabled: params.tiktokCommentsEnabled }
        : {}),
    };
  }

  if (params.platform === "youtube") {
    return {
      reviewState,
      youtubePrivacyStatus: parseYouTubePrivacyStatus(params.youtubePrivacyStatus ?? ""),
      ...(params.youtubePlaylistId?.trim()
        && Number.isInteger(params.youtubePlaylistConnectedAccountId)
        && (params.youtubePlaylistConnectedAccountId ?? 0) > 0
        ? {
            youtubePlaylistSelection: {
              connectedAccountId: params.youtubePlaylistConnectedAccountId!,
              playlistId: params.youtubePlaylistId.trim(),
            },
          }
        : {}),
    };
  }

  return { reviewState };
}

function getRequestedVariantReviewState(value: string) {
  return VARIANT_REVIEW_STATES.includes(value as VariantReviewState)
    ? (value as VariantReviewState)
    : "draft";
}

function getVariantReviewActivityEvent(params: {
  previousReviewState: VariantReviewState;
  nextReviewState: VariantReviewState;
  contentItemId: number;
  variantId: number;
  platform: EditablePlatform;
  source: "editor" | "content_list";
}) {
  if (
    params.previousReviewState !== "ready_for_review"
    && params.nextReviewState === "ready_for_review"
  ) {
    return {
      eventType: "content_review_requested" as const,
      metadata: {
        contentItemId: params.contentItemId,
        variantId: params.variantId,
        platform: params.platform,
        fromReviewState: params.previousReviewState,
        toReviewState: params.nextReviewState,
        source: params.source,
      },
    };
  }

  if (params.previousReviewState !== "approved" && params.nextReviewState === "approved") {
    return {
      eventType: "content_review_approved" as const,
      metadata: {
        contentItemId: params.contentItemId,
        variantId: params.variantId,
        platform: params.platform,
        fromReviewState: params.previousReviewState,
        toReviewState: params.nextReviewState,
        source: params.source,
      },
    };
  }

  return null;
}

async function ensureContentItemInWorkspace(contentItemId: number) {
  const workspace = await requireWorkspaceWriteAccess();
  const db = getDb();

  const rows = await db
    .select({
      id: contentItems.id,
      workspaceId: contentItems.workspaceId,
      title: contentItems.title,
      body: contentItems.body,
      stage: contentItems.stage,
      archivedAt: contentItems.archivedAt,
    })
    .from(contentItems)
    .where(
      and(
        eq(contentItems.id, contentItemId),
        eq(contentItems.workspaceId, workspace.id),
      ),
    )
    .limit(1);

  return {
    workspace,
    contentItem: rows[0] ?? null,
  };
}

async function getVariantAttachments(variantId: number): Promise<VariantValidationAttachment[]> {
  const db = getDb();
  const attachmentRows = await db
    .select({
      mediaAssetId: mediaAssets.id,
      kind: mediaAssets.kind,
      storageKey: mediaAssets.storageKey,
      originalFilename: mediaAssets.originalFilename,
      mimeType: mediaAssets.mimeType,
      byteSize: mediaAssets.byteSize,
      width: mediaAssets.width,
      height: mediaAssets.height,
      durationSeconds: mediaAssets.durationSeconds,
      metadata: mediaAssets.metadata,
    })
    .from(variantMedia)
    .innerJoin(mediaAssets, eq(mediaAssets.id, variantMedia.mediaAssetId))
    .where(eq(variantMedia.variantId, variantId))
    .orderBy(asc(variantMedia.sortOrder));

  const rows = await backfillMissingMediaMetadata(attachmentRows);

  return rows.map((row) => ({
    kind: row.kind,
    mimeType: row.mimeType,
    byteSize: row.byteSize,
    width: row.width,
    height: row.height,
    durationSeconds: row.durationSeconds,
    frameRate:
      typeof row.metadata?.frameRate === "number" && Number.isFinite(row.metadata.frameRate)
        ? row.metadata.frameRate
        : null,
  }));
}

async function getContentAttachments(contentItemId: number): Promise<VariantValidationAttachment[]> {
  const db = getDb();
  const attachmentRows = await db
    .select({
      mediaAssetId: mediaAssets.id,
      kind: mediaAssets.kind,
      storageKey: mediaAssets.storageKey,
      originalFilename: mediaAssets.originalFilename,
      mimeType: mediaAssets.mimeType,
      byteSize: mediaAssets.byteSize,
      width: mediaAssets.width,
      height: mediaAssets.height,
      durationSeconds: mediaAssets.durationSeconds,
      metadata: mediaAssets.metadata,
    })
    .from(contentMedia)
    .innerJoin(mediaAssets, eq(mediaAssets.id, contentMedia.mediaAssetId))
    .where(eq(contentMedia.contentItemId, contentItemId))
    .orderBy(asc(contentMedia.sortOrder));

  const rows = await backfillMissingMediaMetadata(attachmentRows);

  return rows.map((row) => ({
    kind: row.kind,
    mimeType: row.mimeType,
    byteSize: row.byteSize,
    width: row.width,
    height: row.height,
    durationSeconds: row.durationSeconds,
    frameRate:
      typeof row.metadata?.frameRate === "number" && Number.isFinite(row.metadata.frameRate)
        ? row.metadata.frameRate
        : null,
  }));
}

async function getEffectiveVariantAttachments(params: {
  variantId: number;
  contentItemId: number;
  mediaMode?: VariantMediaMode;
}) {
  const mediaMode =
    params.mediaMode ??
    (
      await getDb()
        .select({
          mediaMode: variants.mediaMode,
        })
        .from(variants)
        .where(eq(variants.id, params.variantId))
        .limit(1)
    )[0]?.mediaMode ??
    "inherit";

  if (mediaMode === "none") {
    return [] as VariantValidationAttachment[];
  }

  if (mediaMode === "custom") {
    return getVariantAttachments(params.variantId);
  }

  return getContentAttachments(params.contentItemId);
}

async function refreshVariantValidationForExistingVariant(params: {
  variantId: number;
  contentItemId: number;
  platform: EditablePlatform;
  body: string;
}) {
  const attachments = await getEffectiveVariantAttachments({
    variantId: params.variantId,
    contentItemId: params.contentItemId,
  });
  const db = getDb();
  const variantRows = await db
    .select({
      status: variants.status,
    })
    .from(variants)
    .where(eq(variants.id, params.variantId))
    .limit(1);
  const currentStatus = variantRows[0]?.status ?? "draft";
  const validationIssues = getVariantValidationIssues({
    platform: params.platform,
    body: params.body,
    attachmentCount: attachments.length,
    attachmentKinds: attachments.map((attachment) => attachment.kind),
    attachmentMetadata: attachments,
  });
  const persistedStatus = getValidatedVariantStatus({
    requestedStatus: currentStatus === "draft" ? "draft" : "ready",
    validationIssues,
  });

  await db
    .update(variants)
    .set({
      status: persistedStatus,
      validationIssues,
      updatedAt: new Date(),
    })
    .where(eq(variants.id, params.variantId));

  return validationIssues;
}

async function refreshContentItemVariantValidations(contentItemId: number) {
  const db = getDb();
  const variantRows = await db
    .select({
      id: variants.id,
      platform: variants.platform,
      body: variants.body,
      status: variants.status,
    })
    .from(variants)
    .where(eq(variants.contentItemId, contentItemId))
    .orderBy(asc(variants.id));

  for (const variant of variantRows) {
    if (!EDITABLE_PLATFORMS.includes(variant.platform as EditablePlatform)) {
      continue;
    }

    await refreshVariantValidationForExistingVariant({
      variantId: variant.id,
      contentItemId,
      platform: variant.platform as EditablePlatform,
      body: variant.body,
    });
  }
}

export async function getEffectiveAttachmentCountForMediaMode(params: {
  mediaMode: VariantMediaMode;
  variantAttachmentCount: number;
  contentAttachmentCount: number;
}) {
  if (params.mediaMode === "none") {
    return 0;
  }

  if (params.mediaMode === "custom") {
    return params.variantAttachmentCount;
  }

  return params.contentAttachmentCount;
}

async function getVariantBody(variantId: number) {
  const db = getDb();
  const variantRows = await db
    .select({
      body: variants.body,
    })
    .from(variants)
    .where(eq(variants.id, variantId))
    .limit(1);

  return variantRows[0]?.body ?? null;
}

function revalidateContentPaths(contentItemId: number) {
  revalidatePath(`/content/${contentItemId}`);
  revalidatePath("/content");
  revalidatePath("/queue");
}

function getPlatformLabel(platform: EditablePlatform) {
  switch (platform) {
    case "x":
      return "X";
    case "linkedin":
      return "LinkedIn";
    case "instagram":
      return "Instagram";
    case "facebook":
      return "Facebook";
    case "threads":
      return "Threads";
    case "tiktok":
      return "TikTok";
    case "youtube":
      return "YouTube";
  }
}

function isEditablePlatform(platform: string): platform is EditablePlatform {
  return EDITABLE_PLATFORMS.includes(platform as EditablePlatform);
}

async function assertSchedulingPlatformPolicy(params: {
  workspaceId: number;
  platform: EditablePlatform;
  body: string;
  connectedAccountIds: number[];
  contentItemId: number;
  form: "schedule" | "scheduleAll";
}) {
  const failure = await getSchedulingPlatformPolicyFailure({
    workspaceId: params.workspaceId,
    platform: params.platform,
    body: params.body,
    connectedAccountIds: params.connectedAccountIds,
  });

  if (!failure) {
    return;
  }

  if (failure.code === "x_single_account_required") {
    redirect(
      buildContentPath(params.contentItemId, {
        feedback: "error",
        message:
          params.form === "schedule"
            ? "This app blocks sending the same X version to multiple X accounts because X may reject identical cross-account posts under its automation and spam rules. Choose one X account or make distinct X versions."
            : "This app blocks Schedule all from sending the same X version to multiple X accounts because X may reject identical cross-account posts under its automation and spam rules. Keep one X account selected or make distinct X versions.",
        form: params.form,
        platform: failure.platform,
      }),
    );
  }

  redirect(
    buildContentPath(params.contentItemId, {
      feedback: "error",
      message: `This exact X post is already queued through ${failure.conflictLabels.join(", ")}. Wait for that run to finish or make a distinct X version before sending it through another X account.`,
      form: params.form,
      platform: failure.platform,
    }),
  );
}

async function validateSelectableConnectedAccounts(params: {
  connectedAccountIds: number[];
  workspaceId: number;
  platform: EditablePlatform;
}): Promise<SelectableConnectedAccount[]> {
  const uniqueConnectedAccountIds = Array.from(new Set(params.connectedAccountIds));

  if (uniqueConnectedAccountIds.length === 0) {
    return [];
  }

  const db = getDb();
  const accountRows = await db
    .select({
      id: connectedAccounts.id,
      platform: connectedAccounts.platform,
      accountLabel: connectedAccounts.userLabel,
      status: connectedAccounts.status,
    })
    .from(connectedAccounts)
    .where(
      and(
        inArray(connectedAccounts.id, uniqueConnectedAccountIds),
        eq(connectedAccounts.workspaceId, params.workspaceId),
        eq(connectedAccounts.platform, params.platform),
        eq(connectedAccounts.status, "active"),
      ),
    );

  if (accountRows.length !== uniqueConnectedAccountIds.length) {
    throw new Error("preferred_accounts_invalid");
  }

  const rowsById = new Map(accountRows.map((row) => [row.id, row]));
  const orderedAccountRows: SelectableConnectedAccount[] = [];

  for (const id of uniqueConnectedAccountIds) {
    const account = rowsById.get(id);

    if (!account) {
      throw new Error("preferred_accounts_invalid");
    }

    orderedAccountRows.push(account);
  }

  return orderedAccountRows;
}

async function savePlatformVariant(params: {
  contentItemId: number;
  platform: EditablePlatform;
  requestedStatus: VariantStatus;
  requestedReviewState: VariantReviewState;
  title?: string | null;
  body: string;
  variantId: number | null;
  workspaceId: number;
  actorRole: "owner" | "member" | "viewer";
  actorUserId: number;
  preferredConnectedAccountIds?: number[];
  settings?: VariantSettings;
}) {
  const db = getDb();
  const existingVariantRows = await db
    .select({
      id: variants.id,
      platform: variants.platform,
      settings: variants.settings,
    })
    .from(variants)
    .innerJoin(contentItems, eq(contentItems.id, variants.contentItemId))
    .where(
      and(
        eq(contentItems.workspaceId, params.workspaceId),
        eq(contentItems.id, params.contentItemId),
        eq(variants.platform, params.platform),
      ),
    )
    .orderBy(asc(variants.id))
    .limit(1);

  const existingVariant = existingVariantRows[0] ?? null;
  const existingReviewState = getVariantReviewState(existingVariant?.settings);

  const attachmentCount = existingVariant
    ? (
        await getEffectiveVariantAttachments({
          variantId: existingVariant.id,
          contentItemId: params.contentItemId,
        })
      ).length
    : (await getContentAttachments(params.contentItemId)).length;
  const attachmentMetadata = existingVariant
    ? await getEffectiveVariantAttachments({
        variantId: existingVariant.id,
        contentItemId: params.contentItemId,
      })
    : await getContentAttachments(params.contentItemId);
  const validationIssues = getVariantValidationIssues({
    platform: params.platform,
    body: params.body,
    attachmentCount,
    attachmentKinds: attachmentMetadata.map((attachment) => attachment.kind),
    attachmentMetadata,
  });
  const persistedStatus = getValidatedVariantStatus({
    requestedStatus: params.requestedStatus,
    validationIssues,
  });
  const requestedReviewState = params.requestedReviewState;

  if (requestedReviewState === "approved" && params.actorRole !== "owner") {
    throw new Error("review_approval_requires_admin");
  }

  if (
    (requestedReviewState === "ready_for_review" || requestedReviewState === "approved")
    && (validationIssues.length > 0 || persistedStatus !== "ready")
  ) {
    throw new Error("review_state_requires_ready_variant");
  }

  if (params.variantId && existingVariant && existingVariant.id !== params.variantId) {
    throw new Error("variant_platform_mismatch");
  }

  if (!isValidOptionalContentTitle(params.title ?? "")) {
    throw new Error("variant_title_invalid");
  }

  const persistedTitle = params.platform === "youtube" ? params.title?.trim() || null : null;

  const preferredConnectedAccounts =
    params.preferredConnectedAccountIds === undefined
      ? undefined
      : await validateSelectableConnectedAccounts({
          connectedAccountIds: params.preferredConnectedAccountIds,
          workspaceId: params.workspaceId,
          platform: params.platform,
        });
  const sanitizedSettings =
    params.platform === "youtube"
    && params.settings?.youtubePlaylistSelection
    && preferredConnectedAccounts !== undefined
    && !preferredConnectedAccounts.some(
      (account) => account.id === params.settings?.youtubePlaylistSelection?.connectedAccountId,
    )
      ? (({
          youtubePlaylistSelection: _ignoredPlaylistSelection,
          ...remainingSettings
        }) => remainingSettings)(params.settings)
      : params.settings;
  const finalSettings: VariantSettings = {
    ...(sanitizedSettings ?? {}),
    reviewState:
      requestedReviewState === "changes_requested"
      || (requestedReviewState === "approved" && params.actorRole !== "owner")
        ? existingReviewState
        : requestedReviewState,
  };
  const nextReviewState = getVariantReviewState(finalSettings);

  if (existingVariant) {
    await db.transaction(async (tx) => {
      await tx
        .update(variants)
        .set({
          title: persistedTitle,
          body: params.body,
          status: persistedStatus,
          settings: finalSettings,
          validationIssues,
          updatedAt: new Date(),
        })
        .where(eq(variants.id, existingVariant.id));

      if (preferredConnectedAccounts !== undefined) {
        await tx
          .delete(variantPreferredAccounts)
          .where(eq(variantPreferredAccounts.variantId, existingVariant.id));

        if (preferredConnectedAccounts.length > 0) {
          await tx.insert(variantPreferredAccounts).values(
            preferredConnectedAccounts.map((account) => ({
              variantId: existingVariant.id,
              connectedAccountId: account.id,
            })),
          );
        }
      }

      const reviewActivityEvent = getVariantReviewActivityEvent({
        previousReviewState: existingReviewState,
        nextReviewState,
        contentItemId: params.contentItemId,
        variantId: existingVariant.id,
        platform: params.platform,
        source: "editor",
      });

      if (reviewActivityEvent) {
        await appendWorkspaceActivityEvent({
          db: tx,
          workspaceId: params.workspaceId,
          eventType: reviewActivityEvent.eventType,
          actorUserId: params.actorUserId,
          metadata: reviewActivityEvent.metadata,
        });
      }
    });

    return {
      id: existingVariant.id,
      platform: params.platform,
      preferredConnectedAccountIds:
        preferredConnectedAccounts?.map((account) => account.id) ?? [],
      status: persistedStatus,
      settings: finalSettings,
      validationIssues,
    };
  }

  const createdVariantRows = await db.transaction(async (tx) => {
    const insertedRows = await tx
      .insert(variants)
      .values({
        contentItemId: params.contentItemId,
        platform: params.platform,
        title: persistedTitle,
        body: params.body,
        status: persistedStatus,
        settings: finalSettings,
        validationIssues,
      })
      .returning({
        id: variants.id,
        platform: variants.platform,
        status: variants.status,
        settings: variants.settings,
        validationIssues: variants.validationIssues,
      });

    const createdVariant = insertedRows[0];

    if (preferredConnectedAccounts && preferredConnectedAccounts.length > 0) {
      await tx.insert(variantPreferredAccounts).values(
        preferredConnectedAccounts.map((account) => ({
          variantId: createdVariant.id,
          connectedAccountId: account.id,
        })),
      );
    }

    const reviewActivityEvent = getVariantReviewActivityEvent({
      previousReviewState: "draft",
      nextReviewState,
      contentItemId: params.contentItemId,
      variantId: createdVariant.id,
      platform: params.platform,
      source: "editor",
    });

    if (reviewActivityEvent) {
      await appendWorkspaceActivityEvent({
        db: tx,
        workspaceId: params.workspaceId,
        eventType: reviewActivityEvent.eventType,
        actorUserId: params.actorUserId,
        metadata: reviewActivityEvent.metadata,
      });
    }

    return insertedRows;
  });

  return createdVariantRows[0];
}

export async function updateContentItem(formData: FormData) {
  const contentItemId = parsePositiveInteger(readText(formData, "contentItemId"));
  const body = readText(formData, "body");
  const tags = parseTags(readText(formData, "tags"));
  const notes = readText(formData, "notes");
  const requestedStage = parseContentStage(readText(formData, "stage"));
  const intent = readText(formData, "intent");
  const stage = intent === "draft" ? "draft" : requestedStage;

  if (contentItemId === null) {
    redirect("/content?feedback=error&message=We%20could%20not%20find%20that%20content%20item.");
  }

  if (!body) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "Base content needs a body before it can be saved.",
        form: "content",
      }),
    );
  }

  if (!stage) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "Choose a valid content stage before saving.",
        form: "content",
      }),
    );
  }

  const { contentItem } = await ensureContentItemInWorkspace(contentItemId);

  if (!contentItem) {
    redirect("/content?feedback=error&message=That%20content%20item%20is%20no%20longer%20available.");
  }

  const db = getDb();

  await db
    .update(contentItems)
    .set({
      title: null,
      body,
      tags,
      notes: notes || null,
      stage,
      updatedAt: new Date(),
    })
    .where(eq(contentItems.id, contentItemId));

  revalidatePath(`/content/${contentItemId}`);
  revalidatePath("/content");
  revalidateContentPaths(contentItemId);

  redirect(
    buildContentPath(contentItemId, {
      feedback: "success",
      message: "Content item updated.",
    }),
  );
}

export async function autosaveContentItem(input: {
  contentItemId: number;
  body: string;
  notes: string;
  stage: string;
}): Promise<AutosaveContentResult> {
  const contentItemId = input.contentItemId;
  const body = input.body.trim();
  const notes = input.notes.trim();
  const stage = parseContentStage(input.stage);

  if (!Number.isInteger(contentItemId) || contentItemId <= 0) {
    return {
      status: "error",
      message: "That content item could not be found for autosave.",
    };
  }

  if (!body) {
    return {
      status: "error",
      message: "Base content needs a body before it can be saved.",
    };
  }

  if (!stage) {
    return {
      status: "error",
      message: "Choose a valid content stage before saving.",
    };
  }

  const { contentItem } = await ensureContentItemInWorkspace(contentItemId);

  if (!contentItem) {
    return {
      status: "error",
      message: "That content item is no longer available.",
    };
  }

  const db = getDb();
  const savedAt = new Date();

  await db
    .update(contentItems)
    .set({
      title: null,
      body,
      notes: notes || null,
      stage,
      updatedAt: savedAt,
    })
    .where(eq(contentItems.id, contentItemId));

  revalidatePath(`/content/${contentItemId}`);
  revalidatePath("/content");
  revalidateContentPaths(contentItemId);

  return {
    status: "success",
    savedAt: savedAt.toISOString(),
  };
}

export async function autosaveVariant(input: {
  contentItemId: number;
  variantId: number | null;
  platform: EditablePlatform;
  title?: string;
  body: string;
  reviewState?: VariantReviewState;
  preferredConnectedAccountIds: number[];
  tiktokPhotoMusicMode?: TikTokPhotoMusicMode;
  tiktokPrivacyLevel?: string;
  tiktokCommentsEnabled?: boolean;
  youtubePrivacyStatus?: YouTubePrivacyStatus;
  youtubePlaylistId?: string;
  youtubePlaylistConnectedAccountId?: number | null;
}): Promise<AutosaveVariantResult> {
  const contentItemId = input.contentItemId;
  const variantId = input.variantId;
  const platform = input.platform;
  const body = input.body.trim();
  const preferredConnectedAccountIds = Array.from(
    new Set(
      input.preferredConnectedAccountIds.filter(
        (value) => Number.isInteger(value) && value > 0,
      ),
    ),
  );

  if (!Number.isInteger(contentItemId) || contentItemId <= 0) {
    return {
      status: "error",
      message: "That content item could not be found for autosave.",
    };
  }

  if (!isEditablePlatform(platform)) {
    return {
      status: "error",
      message: "Choose a valid platform before saving a variant.",
    };
  }

  if (!body) {
    return {
      status: "error",
      message: "Variant body is required before it can be saved.",
    };
  }

  const { workspace, contentItem } = await ensureContentItemInWorkspace(contentItemId);

  if (!contentItem) {
    return {
      status: "error",
      message: "That content item is no longer available.",
    };
  }

  try {
    const savedVariant = await savePlatformVariant({
      contentItemId,
      platform,
      requestedStatus: "ready",
      requestedReviewState: input.reviewState ?? "draft",
      title: input.title,
      body,
      variantId,
      workspaceId: workspace.id,
      actorRole: workspace.role,
      actorUserId: workspace.currentUserId,
      preferredConnectedAccountIds,
      settings: getVariantSettings({
        platform,
        reviewState: input.reviewState,
        tiktokPhotoMusicMode: input.tiktokPhotoMusicMode,
        tiktokPrivacyLevel: input.tiktokPrivacyLevel,
        tiktokCommentsEnabled: input.tiktokCommentsEnabled,
        youtubePrivacyStatus: input.youtubePrivacyStatus,
        youtubePlaylistId: input.youtubePlaylistId,
        youtubePlaylistConnectedAccountId: input.youtubePlaylistConnectedAccountId,
      }),
    });
    const savedAt = new Date().toISOString();

    revalidateContentPaths(contentItemId);

    return {
      status: "success",
      savedAt,
      variantId: savedVariant.id,
      validationIssues: savedVariant.validationIssues,
    };
  } catch (error) {
    if (error instanceof Error && error.message === "variant_platform_mismatch") {
      return {
        status: "error",
        message: "That variant no longer matches the selected platform.",
      };
    }

    if (error instanceof Error && error.message === "variant_title_invalid") {
      return {
        status: "error",
        message: "Variant titles must stay within 255 characters.",
      };
    }

    if (error instanceof Error && error.message === "review_approval_requires_admin") {
      return {
        status: "error",
        message: "Only workspace admins can approve a channel version.",
      };
    }

    if (error instanceof Error && error.message === "review_state_requires_ready_variant") {
      return {
        status: "error",
        message: "Fix validation issues before sending this version for review or approval.",
      };
    }

    return {
      status: "error",
      message: "That variant could not be autosaved.",
    };
  }
}

type ReviewNoteActionResult =
  | {
      status: "success";
      note: {
        id: number;
        variantId: number;
        authorUserId: number | null;
        authorDisplayName: string | null;
        body: string;
        createdAt: string;
        updatedAt: string;
      };
    }
  | { status: "error"; message: string };

const REVIEW_NOTE_ERROR_MESSAGES = {
  empty_body: "Write a review note before saving.",
  body_too_long: "Review notes are capped at 4000 characters.",
  variant_not_in_workspace: "That channel version is no longer available.",
  variant_not_in_content_item: "That channel version does not belong to this content item.",
} satisfies Record<string, string>;

export async function addReviewNote(input: {
  contentItemId: number;
  variantId: number;
  body: string;
}): Promise<ReviewNoteActionResult> {
  if (!Number.isInteger(input.contentItemId) || input.contentItemId <= 0) {
    return { status: "error", message: "That content item could not be found." };
  }
  if (!Number.isInteger(input.variantId) || input.variantId <= 0) {
    return { status: "error", message: "Choose a channel version before leaving a note." };
  }

  const { workspace, contentItem } = await ensureContentItemInWorkspace(input.contentItemId);
  if (!contentItem) {
    return { status: "error", message: "That content item is no longer available." };
  }

  const db = getDb();
  const result = await db.transaction(async (tx) => {
    const created = await createReviewNoteRecord(
      {
        workspaceId: workspace.id,
        contentItemId: contentItem.id,
        variantId: input.variantId,
        authorUserId: workspace.currentUserId,
        body: input.body,
      },
      tx,
    );

    if (!created.ok) {
      return created;
    }

    await appendWorkspaceActivityEvent({
      db: tx,
      workspaceId: workspace.id,
      eventType: "review_note_added",
      actorUserId: workspace.currentUserId,
      metadata: {
        contentItemId: created.note.contentItemId,
        variantId: created.note.variantId,
        reviewNoteId: created.note.id,
      },
    });

    return created;
  });

  if (!result.ok) {
    return {
      status: "error",
      message: REVIEW_NOTE_ERROR_MESSAGES[result.code],
    };
  }

  revalidateContentPaths(input.contentItemId);

  return {
    status: "success",
    note: {
      id: result.note.id,
      variantId: result.note.variantId,
      authorUserId: result.note.authorUserId,
      authorDisplayName: result.note.authorDisplayName,
      body: result.note.body,
      createdAt: result.note.createdAt.toISOString(),
      updatedAt: result.note.updatedAt.toISOString(),
    },
  };
}

export type ReviewNoteResolutionActionResult =
  | { status: "success" }
  | { status: "error"; message: string };

type ReviewNoteResolutionActionInput = {
  contentItemId: number;
  variantId: number;
  noteId: number;
};

async function changeReviewNoteResolution(
  input: ReviewNoteResolutionActionInput,
  resolved: boolean,
): Promise<ReviewNoteResolutionActionResult> {
  if (!Number.isInteger(input.contentItemId) || input.contentItemId <= 0) {
    return { status: "error", message: "That content item could not be found." };
  }
  if (!Number.isInteger(input.variantId) || input.variantId <= 0) {
    return { status: "error", message: "That channel version could not be found." };
  }
  if (!Number.isInteger(input.noteId) || input.noteId <= 0) {
    return { status: "error", message: "That review note could not be found." };
  }

  const { workspace, contentItem } = await ensureContentItemInWorkspace(input.contentItemId);
  if (!contentItem) {
    return { status: "error", message: "That content item is no longer available." };
  }

  const result = await setReviewNoteResolution({
    workspaceId: workspace.id,
    contentItemId: contentItem.id,
    variantId: input.variantId,
    noteId: input.noteId,
    actorUserId: workspace.currentUserId,
    resolved,
  });

  if (!result.ok) {
    return { status: "error", message: "That review note is no longer available." };
  }

  revalidateContentPaths(input.contentItemId);
  return { status: "success" };
}

export async function resolveReviewNote(
  input: ReviewNoteResolutionActionInput,
): Promise<ReviewNoteResolutionActionResult> {
  return changeReviewNoteResolution(input, true);
}

export async function reopenReviewNote(
  input: ReviewNoteResolutionActionInput,
): Promise<ReviewNoteResolutionActionResult> {
  return changeReviewNoteResolution(input, false);
}

export async function approveWithNote(input: {
  contentItemId: number;
  variantId: number;
  body: string;
}): Promise<ReviewNoteActionResult> {
  if (!Number.isInteger(input.contentItemId) || input.contentItemId <= 0) {
    return { status: "error", message: "That content item could not be found." };
  }
  if (!Number.isInteger(input.variantId) || input.variantId <= 0) {
    return {
      status: "error",
      message: "Choose a channel version before approving.",
    };
  }

  const { workspace, contentItem } = await ensureContentItemInWorkspace(input.contentItemId);
  if (!contentItem) {
    return { status: "error", message: "That content item is no longer available." };
  }

  if (workspace.role !== "owner") {
    return {
      status: "error",
      message: "Only workspace admins can approve a channel version.",
    };
  }

  const result = await approveVariantWithNote({
    workspaceId: workspace.id,
    contentItemId: contentItem.id,
    variantId: input.variantId,
    authorUserId: workspace.currentUserId,
    body: input.body,
  });

  if (!result.ok) {
    const messageByCode = {
      empty_body: REVIEW_NOTE_ERROR_MESSAGES.empty_body,
      body_too_long: REVIEW_NOTE_ERROR_MESSAGES.body_too_long,
      variant_not_found: REVIEW_NOTE_ERROR_MESSAGES.variant_not_in_workspace,
      review_not_ready:
        "Send this channel version for review before approving it with a note.",
      validation_failed:
        "Resolve validation issues before approving this channel version.",
    } satisfies Record<typeof result.code, string>;

    return { status: "error", message: messageByCode[result.code] };
  }

  revalidateContentPaths(input.contentItemId);

  return {
    status: "success",
    note: {
      id: result.note.id,
      variantId: input.variantId,
      authorUserId: workspace.currentUserId,
      authorDisplayName: null,
      body: result.note.body,
      createdAt: result.note.createdAt.toISOString(),
      updatedAt: result.note.updatedAt.toISOString(),
    },
  };
}

export async function requestChangesWithNote(input: {
  contentItemId: number;
  variantId: number;
  body: string;
}): Promise<ReviewNoteActionResult> {
  if (!Number.isInteger(input.contentItemId) || input.contentItemId <= 0) return { status: "error", message: "That content item could not be found." };
  if (!Number.isInteger(input.variantId) || input.variantId <= 0) return { status: "error", message: "Choose a channel version before requesting changes." };
  const { workspace, contentItem } = await ensureContentItemInWorkspace(input.contentItemId);
  if (!contentItem) return { status: "error", message: "That content item is no longer available." };
  if (workspace.role !== "owner") return { status: "error", message: "Only workspace admins can request changes." };
  const result = await requestVariantChangesWithNote({ workspaceId: workspace.id, contentItemId: contentItem.id, variantId: input.variantId, authorUserId: workspace.currentUserId, body: input.body });
  if (!result.ok) {
    const messages = { empty_body: REVIEW_NOTE_ERROR_MESSAGES.empty_body, body_too_long: REVIEW_NOTE_ERROR_MESSAGES.body_too_long, variant_not_found: REVIEW_NOTE_ERROR_MESSAGES.variant_not_in_workspace, review_not_ready: "Send this channel version for review before requesting changes.", validation_failed: "That channel version could not be reviewed." } satisfies Record<typeof result.code, string>;
    return { status: "error", message: messages[result.code] };
  }
  revalidateContentPaths(input.contentItemId);
  return { status: "success", note: { id: result.note.id, variantId: input.variantId, authorUserId: workspace.currentUserId, authorDisplayName: null, body: result.note.body, createdAt: result.note.createdAt.toISOString(), updatedAt: result.note.updatedAt.toISOString() } };
}

export async function uploadContentImage(formData: FormData) {
  const contentItemId = parsePositiveInteger(readText(formData, "contentItemId"));
  const uploadedFile = formData.get("image");

  if (contentItemId === null) {
    redirect("/content?feedback=error&message=We%20could%20not%20find%20that%20content%20item.");
  }

  if (!(uploadedFile instanceof File)) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "Choose an image file before uploading.",
        form: "media",
      }),
    );
  }

  const { workspace, contentItem } = await ensureContentItemInWorkspace(contentItemId);

  if (!contentItem) {
    redirect("/content?feedback=error&message=That%20content%20item%20is%20no%20longer%20available.");
  }

  try {
    const uploadResult = await attachUploadedImageToContent({
      workspaceId: workspace.id,
      contentItemId,
      file: uploadedFile,
    });

    await refreshContentItemVariantValidations(contentItemId);
    revalidateContentPaths(contentItemId);

    redirect(
      buildContentPath(contentItemId, {
        feedback: "success",
        message: `${formatMediaFeedbackFilename(uploadResult.originalFilename, "Media")} added to source media. Platforms without their own override will use it by default.`,
        form: "media",
      }),
    );
  } catch (error) {
    rethrowRedirectError(error);

    const message =
      error instanceof Error && error.message
        ? error.message
        : "That image could not be uploaded right now. Try again.";

    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message,
        form: "media",
      }),
    );
  }
}

export async function removeContentImage(formData: FormData) {
  const contentItemId = parsePositiveInteger(readText(formData, "contentItemId"));
  const mediaAssetId = parsePositiveInteger(readText(formData, "mediaAssetId"));

  if (contentItemId === null) {
    redirect("/content?feedback=error&message=We%20could%20not%20find%20that%20content%20item.");
  }

  if (mediaAssetId === null) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "Choose a valid attachment before removing media.",
        form: "media",
      }),
    );
  }

  const { workspace, contentItem } = await ensureContentItemInWorkspace(contentItemId);

  if (!contentItem) {
    redirect("/content?feedback=error&message=That%20content%20item%20is%20no%20longer%20available.");
  }

  try {
    const removal = await removeContentMediaAttachment({
      workspaceId: workspace.id,
      contentItemId,
      mediaAssetId,
    });

    await refreshContentItemVariantValidations(contentItemId);
    revalidateContentPaths(contentItemId);

    redirect(
      buildContentPath(contentItemId, {
        feedback: "success",
        message: removal.assetDeleted
          ? "Source media removed and its stored file cleaned up."
          : "Source media removed. The asset is still used by a platform override.",
        form: "media",
      }),
    );
  } catch (error) {
    rethrowRedirectError(error);

    const message =
      error instanceof Error && error.message
        ? error.message
        : "That attachment could not be removed right now. Try again.";

    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message,
        form: "media",
      }),
    );
  }
}

export async function moveContentImage(formData: FormData) {
  const contentItemId = parsePositiveInteger(readText(formData, "contentItemId"));
  const mediaAssetId = parsePositiveInteger(readText(formData, "mediaAssetId"));
  const direction = parseReorderDirection(readText(formData, "direction"));

  if (contentItemId === null) {
    redirect("/content?feedback=error&message=We%20could%20not%20find%20that%20content%20item.");
  }

  if (mediaAssetId === null) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "Choose a valid attachment before reordering media.",
        form: "media",
      }),
    );
  }

  if (direction === null) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "Choose a valid direction before reordering media.",
        form: "media",
      }),
    );
  }

  const moveDirection: ValidReorderDirection = direction;

  const { workspace, contentItem } = await ensureContentItemInWorkspace(contentItemId);

  if (!contentItem) {
    redirect("/content?feedback=error&message=That%20content%20item%20is%20no%20longer%20available.");
  }

  try {
    const moveResult = await moveContentMediaAttachment({
      workspaceId: workspace.id,
      contentItemId,
      mediaAssetId,
      direction: moveDirection,
    });

    revalidateContentPaths(contentItemId);

    redirect(
      buildContentPath(contentItemId, {
        feedback: "success",
        message: moveResult.moved
          ? `Source media moved ${moveDirection}.`
          : "Source media is already at that edge.",
        form: "media",
      }),
    );
  } catch (error) {
    rethrowRedirectError(error);

    const message =
      error instanceof Error && error.message
        ? error.message
        : "That attachment could not be reordered right now. Try again.";

    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message,
        form: "media",
      }),
    );
  }
}

export async function setVariantMediaMode(formData: FormData) {
  const contentItemId = parsePositiveInteger(readText(formData, "contentItemId"));
  const platform = readText(formData, "platform");
  const mediaMode = parseVariantMediaMode(readText(formData, "mediaMode"));

  if (contentItemId === null) {
    redirect("/content?feedback=error&message=We%20could%20not%20find%20that%20content%20item.");
  }

  if (!isEditablePlatform(platform)) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "Choose a valid platform before changing media behavior.",
        form: "media",
      }),
    );
  }

  if (mediaMode === null) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "Choose a valid media mode before updating this platform.",
        form: "media",
        platform,
      }),
    );
  }

  const { contentItem } = await ensureContentItemInWorkspace(contentItemId);

  if (!contentItem) {
    redirect("/content?feedback=error&message=That%20content%20item%20is%20no%20longer%20available.");
  }

  const db = getDb();
  const existingVariantRows = await db
    .select({
      id: variants.id,
      body: variants.body,
      status: variants.status,
    })
    .from(variants)
    .where(
      and(
        eq(variants.contentItemId, contentItemId),
        eq(variants.platform, platform),
      ),
    )
    .orderBy(asc(variants.id))
    .limit(1);

  const existingVariant = existingVariantRows[0] ?? null;
  const attachmentCount =
    mediaMode === "none"
      ? 0
      : existingVariant
        ? (
            await getEffectiveVariantAttachments({
              variantId: existingVariant.id,
              contentItemId,
              mediaMode,
            })
          ).length
        : mediaMode === "custom"
          ? 0
          : (await getContentAttachments(contentItemId)).length;
  const attachmentMetadata =
    mediaMode === "none"
      ? []
      : existingVariant
        ? await getEffectiveVariantAttachments({
            variantId: existingVariant.id,
            contentItemId,
            mediaMode,
          })
        : mediaMode === "custom"
          ? []
          : await getContentAttachments(contentItemId);
  const body = existingVariant?.body ?? contentItem.body;
  const validationIssues = getVariantValidationIssues({
    platform,
    body,
    attachmentCount,
    attachmentKinds: attachmentMetadata.map((attachment) => attachment.kind),
    attachmentMetadata,
  });

  if (existingVariant) {
    const persistedStatus = getValidatedVariantStatus({
      requestedStatus: existingVariant.status === "draft" ? "draft" : "ready",
      validationIssues,
    });

    await db
      .update(variants)
      .set({
        mediaMode,
        status: persistedStatus,
        validationIssues,
        updatedAt: new Date(),
      })
      .where(eq(variants.id, existingVariant.id));
  } else if (mediaMode === "none" || mediaMode === "custom") {
    await db.insert(variants).values({
      contentItemId,
      platform,
      title: null,
      body,
      status: "draft",
      mediaMode,
      validationIssues,
    });
  }

  revalidateContentPaths(contentItemId);

  redirect(
    buildContentPath(contentItemId, {
      feedback: "success",
      message:
        mediaMode === "none"
          ? `${getPlatformLabel(platform)} will now skip source media until you switch it back or choose custom media.`
          : mediaMode === "custom"
            ? `${getPlatformLabel(platform)} will now use only its custom media selection. Until you choose specific images for this platform, it will publish without media.`
            : `${getPlatformLabel(platform)} will now use source media by default unless you switch to custom media or skip it.`,
      form: "media",
      platform,
    }),
  );
}

export async function addSourceImageToVariantSelection(formData: FormData) {
  const contentItemId = parsePositiveInteger(readText(formData, "contentItemId"));
  const platform = readText(formData, "platform");
  const mediaAssetId = parsePositiveInteger(readText(formData, "mediaAssetId"));

  if (contentItemId === null) {
    redirect("/content?feedback=error&message=We%20could%20not%20find%20that%20content%20item.");
  }

  if (!isEditablePlatform(platform)) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "Choose a valid platform before selecting custom media.",
        form: "media",
      }),
    );
  }

  if (mediaAssetId === null) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "Choose a valid source image before adding it to this platform.",
        form: "media",
        platform,
      }),
    );
  }

  const { workspace, contentItem } = await ensureContentItemInWorkspace(contentItemId);

  if (!contentItem) {
    redirect("/content?feedback=error&message=That%20content%20item%20is%20no%20longer%20available.");
  }

  try {
    const db = getDb();
    const existingVariantRows = await db
      .select({
        id: variants.id,
      })
      .from(variants)
      .where(
        and(
          eq(variants.contentItemId, contentItemId),
          eq(variants.platform, platform),
        ),
      )
      .orderBy(asc(variants.id))
      .limit(1);

    const existingVariant = existingVariantRows[0] ?? null;
    const mediaSelectionLimit = getPlatformMediaSelectionLimit(platform);

    if (existingVariant && mediaSelectionLimit !== null && mediaSelectionLimit > 0) {
      const selectionRows = await db
        .select({
          mediaAssetId: variantMedia.mediaAssetId,
        })
        .from(variantMedia)
        .where(eq(variantMedia.variantId, existingVariant.id))
        .orderBy(asc(variantMedia.sortOrder));

      const alreadySelected = selectionRows.some((row) => row.mediaAssetId === mediaAssetId);

      if (!alreadySelected && selectionRows.length >= mediaSelectionLimit) {
        redirect(
          buildContentPath(contentItemId, {
            feedback: "error",
            message: `${getPlatformLabel(platform)} can only keep ${mediaSelectionLimit} selected images right now. Remove one before adding another.`,
            form: "media",
            platform,
          }),
        );
      }
    }

    const selectionResult = await addContentMediaAssetToVariantSelection({
      workspaceId: workspace.id,
      contentItemId,
      platform,
      mediaAssetId,
    });

    await getDb()
      .update(variants)
      .set({
        mediaMode: "custom",
        updatedAt: new Date(),
      })
      .where(eq(variants.id, selectionResult.variantId));

    const variantBody = await getVariantBody(selectionResult.variantId);

    if (variantBody) {
      await refreshVariantValidationForExistingVariant({
        variantId: selectionResult.variantId,
        contentItemId,
        platform,
        body: variantBody,
      });
    }

    revalidateContentPaths(contentItemId);

    redirect(
      buildContentPath(contentItemId, {
        feedback: "success",
        message: selectionResult.alreadySelected
          ? `${formatMediaFeedbackFilename(
              selectionResult.originalFilename,
              "That media item",
            )} is already in the ${getPlatformLabel(platform)} custom selection.`
          : `${formatMediaFeedbackFilename(
              selectionResult.originalFilename,
              "Media",
            )} added to the ${getPlatformLabel(platform)} custom selection.`,
        form: "media",
        platform,
      }),
    );
  } catch (error) {
    rethrowRedirectError(error);

    const message =
      error instanceof Error && error.message
        ? error.message
        : "That source image could not be added to this platform right now. Try again.";

    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message,
        form: "media",
        platform,
      }),
    );
  }
}

export async function uploadVariantImage(formData: FormData) {
  const contentItemId = parsePositiveInteger(readText(formData, "contentItemId"));
  const platform = readText(formData, "platform");
  const uploadedFile = formData.get("image");

  if (contentItemId === null) {
    redirect("/content?feedback=error&message=We%20could%20not%20find%20that%20content%20item.");
  }

  if (!isEditablePlatform(platform)) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "Choose a valid platform before uploading media.",
        form: "media",
      }),
    );
  }

  if (!(uploadedFile instanceof File)) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "Choose an image file before uploading.",
        form: "media",
        platform,
      }),
    );
  }

  const { workspace, contentItem } = await ensureContentItemInWorkspace(contentItemId);

  if (!contentItem) {
    redirect("/content?feedback=error&message=That%20content%20item%20is%20no%20longer%20available.");
  }

  try {
    const uploadResult = await attachUploadedImageToVariant({
      workspaceId: workspace.id,
      contentItemId,
      platform,
      file: uploadedFile,
    });
    const variantBody = await getVariantBody(uploadResult.variantId);

    if (variantBody) {
      await refreshVariantValidationForExistingVariant({
        variantId: uploadResult.variantId,
        contentItemId,
        platform,
        body: variantBody,
      });
    }

    revalidateContentPaths(contentItemId);

    redirect(
      buildContentPath(contentItemId, {
        feedback: "success",
        message: `${formatMediaFeedbackFilename(
          uploadResult.originalFilename,
          "Media",
        )} stored on ${getPlatformLabel(platform)} for this variant.`,
        form: "media",
        platform,
      }),
    );
  } catch (error) {
    const message = getActionErrorMessage(
      error,
      "That image could not be uploaded right now. Try again.",
    );

    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message,
        form: "media",
        platform,
      }),
    );
  }
}

export async function removeVariantImage(formData: FormData) {
  const contentItemId = parsePositiveInteger(readText(formData, "contentItemId"));
  const platform = readText(formData, "platform");
  const mediaAssetId = parsePositiveInteger(readText(formData, "mediaAssetId"));

  if (contentItemId === null) {
    redirect("/content?feedback=error&message=We%20could%20not%20find%20that%20content%20item.");
  }

  if (!isEditablePlatform(platform)) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "Choose a valid platform before removing media.",
        form: "media",
      }),
    );
  }

  if (mediaAssetId === null) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "Choose a valid attachment before removing media.",
        form: "media",
        platform,
      }),
    );
  }

  const { workspace, contentItem } = await ensureContentItemInWorkspace(contentItemId);

  if (!contentItem) {
    redirect("/content?feedback=error&message=That%20content%20item%20is%20no%20longer%20available.");
  }

  try {
    const removal = await removeVariantMediaAttachment({
      workspaceId: workspace.id,
      contentItemId,
      platform,
      mediaAssetId,
    });
    const variantBody = await getVariantBody(removal.variantId);

    if (variantBody) {
      await refreshVariantValidationForExistingVariant({
        variantId: removal.variantId,
        contentItemId,
        platform,
        body: variantBody,
      });
    }

    revalidateContentPaths(contentItemId);

    redirect(
      buildContentPath(contentItemId, {
        feedback: "success",
        message: removal.assetDeleted
          ? `${getPlatformLabel(platform)} attachment removed and its stored file cleaned up.`
          : `${getPlatformLabel(platform)} attachment removed. The asset is still used elsewhere.`,
        form: "media",
        platform,
      }),
    );
  } catch (error) {
    const message = getActionErrorMessage(
      error,
      "That attachment could not be removed right now. Try again.",
    );

    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message,
        form: "media",
        platform,
      }),
    );
  }
}

export async function moveVariantImage(formData: FormData) {
  const contentItemId = parsePositiveInteger(readText(formData, "contentItemId"));
  const platform = readText(formData, "platform");
  const mediaAssetId = parsePositiveInteger(readText(formData, "mediaAssetId"));
  const direction = parseReorderDirection(readText(formData, "direction"));

  if (contentItemId === null) {
    redirect("/content?feedback=error&message=We%20could%20not%20find%20that%20content%20item.");
  }

  if (!isEditablePlatform(platform)) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "Choose a valid platform before reordering media.",
        form: "media",
      }),
    );
  }

  if (mediaAssetId === null) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "Choose a valid attachment before reordering media.",
        form: "media",
        platform,
      }),
    );
  }

  if (direction === null) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "Choose a valid direction before reordering media.",
        form: "media",
        platform,
      }),
    );
  }

  const moveDirection: ValidReorderDirection = direction;

  const { workspace, contentItem } = await ensureContentItemInWorkspace(contentItemId);

  if (!contentItem) {
    redirect("/content?feedback=error&message=That%20content%20item%20is%20no%20longer%20available.");
  }

  try {
    const moveResult = await moveVariantMediaAttachment({
      workspaceId: workspace.id,
      contentItemId,
      platform,
      mediaAssetId,
      direction: moveDirection,
    });
    const variantBody = await getVariantBody(moveResult.variantId);

    if (variantBody) {
      await refreshVariantValidationForExistingVariant({
        variantId: moveResult.variantId,
        contentItemId,
        platform,
        body: variantBody,
      });
    }

    revalidateContentPaths(contentItemId);

    redirect(
      buildContentPath(contentItemId, {
        feedback: "success",
        message: moveResult.moved
          ? `${getPlatformLabel(platform)} attachment moved ${moveDirection}.`
          : `${getPlatformLabel(platform)} attachment is already at that edge.`,
        form: "media",
        platform,
      }),
    );
  } catch (error) {
    const message = getActionErrorMessage(
      error,
      "That attachment could not be reordered right now. Try again.",
    );

    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message,
        form: "media",
        platform,
      }),
    );
  }
}

export async function setContentItemArchiveState(formData: FormData) {
  const contentItemId = parsePositiveInteger(readText(formData, "contentItemId"));
  const nextState = parseArchiveState(readText(formData, "archiveState"));

  if (contentItemId === null || nextState === null) {
    redirect("/content?feedback=error&message=That%20archive%20change%20could%20not%20be%20applied.");
  }

  const { contentItem } = await ensureContentItemInWorkspace(contentItemId);

  if (!contentItem) {
    redirect("/content?feedback=error&message=That%20content%20item%20is%20no%20longer%20available.");
  }

  const db = getDb();

  await db
    .update(contentItems)
    .set({
      archivedAt: nextState === "archive" ? new Date() : null,
      updatedAt: new Date(),
    })
    .where(eq(contentItems.id, contentItemId));

  revalidatePath(`/content/${contentItemId}`);
  revalidatePath("/content");
  revalidatePath("/content");

  redirect(
    buildContentPath(contentItemId, {
      feedback: "success",
      message:
        nextState === "archive"
          ? "Content item archived."
          : "Content item restored.",
    }),
  );
}

export async function deleteContentItem(formData: FormData) {
  const contentItemId = parsePositiveInteger(readText(formData, "contentItemId"));

  if (contentItemId === null) {
    redirect("/content?feedback=error&message=We%20could%20not%20find%20that%20content%20item.");
  }

  const { workspace, contentItem } = await ensureContentItemInWorkspace(contentItemId);

  if (!contentItem) {
    redirect("/content?feedback=error&message=That%20content%20item%20is%20no%20longer%20available.");
  }

  const db = getDb();
  const publicationRows = await db
    .select({
      id: publications.id,
    })
    .from(publications)
    .innerJoin(variants, eq(variants.id, publications.variantId))
    .where(
      and(
        eq(variants.contentItemId, contentItemId),
      ),
    )
    .limit(1);

  if (publicationRows[0]) {
    redirect(
      buildContentPath(contentItemId, {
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
        eq(contentItems.id, contentItemId),
        eq(contentItems.workspaceId, workspace.id),
      ),
    );

  revalidatePath(`/content/${contentItemId}`);
  revalidatePath("/content");
  revalidatePath("/");

  redirect(
    buildContentListPath({
      feedback: "success",
      message: "Content deleted.",
    }),
  );
}

export async function cloneVariantIntoPlatform(formData: FormData) {
  const contentItemId = parsePositiveInteger(readText(formData, "contentItemId"));
  const rawVariantId = readText(formData, "variantId");
  const variantId = parsePositiveInteger(rawVariantId);
  const platform = readText(formData, "platform") as EditablePlatform;
  const sourcePlatform = readText(formData, "sourcePlatform") as EditablePlatform;

  if (contentItemId === null) {
    redirect("/content?feedback=error&message=We%20could%20not%20find%20that%20content%20item.");
  }

  if (!isEditablePlatform(platform) || !isEditablePlatform(sourcePlatform)) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "Choose valid platforms before cloning a version.",
        form: "variant",
        platform: isEditablePlatform(platform) ? platform : undefined,
      }),
    );
  }

  if (platform === sourcePlatform) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "Choose a different saved platform version to clone from.",
        form: "variant",
        platform,
      }),
    );
  }

  const { workspace, contentItem } = await ensureContentItemInWorkspace(contentItemId);

  if (!contentItem) {
    redirect("/content?feedback=error&message=That%20content%20item%20is%20no%20longer%20available.");
  }

  const db = getDb();
  const sourceRows = await db
    .select({
      id: variants.id,
      body: variants.body,
    })
    .from(variants)
    .innerJoin(contentItems, eq(contentItems.id, variants.contentItemId))
    .where(
      and(
        eq(contentItems.workspaceId, workspace.id),
        eq(contentItems.id, contentItemId),
        eq(variants.platform, sourcePlatform),
      ),
    )
    .orderBy(asc(variants.id))
    .limit(1);

  const sourceVariant = sourceRows[0] ?? null;

  if (!sourceVariant) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: `Save a ${getPlatformLabel(sourcePlatform)} version first before cloning from it.`,
        form: "variant",
        platform,
      }),
    );
  }

  try {
    await savePlatformVariant({
      contentItemId,
      platform,
      requestedStatus: "draft",
      requestedReviewState: "draft",
      body: sourceVariant.body,
      variantId,
      workspaceId: workspace.id,
      actorRole: workspace.role,
      actorUserId: workspace.currentUserId,
    });
  } catch (error) {
    if (error instanceof Error && error.message === "variant_platform_mismatch") {
      redirect(
        buildContentPath(contentItemId, {
          feedback: "error",
          message: "That platform version changed while you were cloning it. Reload and try again.",
          form: "variant",
          platform,
        }),
      );
    }

    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "That saved platform version could not be cloned right now.",
        form: "variant",
        platform,
      }),
    );
  }

  revalidateContentPaths(contentItemId);

  redirect(
    buildContentPath(contentItemId, {
      feedback: "success",
      message: `Copied the ${getPlatformLabel(sourcePlatform)} version into ${getPlatformLabel(platform)} as a draft. Review it before scheduling.`,
      platform,
    }),
  );
}

export async function upsertVariant(formData: FormData) {
  const contentItemId = parsePositiveInteger(readText(formData, "contentItemId"));
  const rawVariantId = readText(formData, "variantId");
  const variantId = parsePositiveInteger(rawVariantId);
  const platform = readText(formData, "platform") as EditablePlatform;
  const title = readText(formData, "title");
  const body = readText(formData, "body");
  const status = parseVariantStatus(readText(formData, "status"));
  const reviewState = getRequestedVariantReviewState(readText(formData, "reviewState"));
  const tiktokPhotoMusicMode = parseTikTokPhotoMusicMode(readText(formData, "tiktokPhotoMusic"));
  const tiktokPrivacyLevel = readText(formData, "tiktokPrivacyLevel") || null;
  const tiktokCommentsEnabledRaw = readText(formData, "tiktokCommentsEnabled");
  const tiktokCommentsEnabled = tiktokCommentsEnabledRaw ? tiktokCommentsEnabledRaw === "on" : null;
  const youtubePrivacyStatus = parseYouTubePrivacyStatus(readText(formData, "youtubePrivacyStatus"));
  const youtubePlaylistId = readText(formData, "youtubePlaylistId");
  const youtubePlaylistConnectedAccountId = parsePositiveInteger(
    readText(formData, "youtubePlaylistConnectedAccountId"),
  );
  const preferredConnectedAccountIds = readNumberList(formData, "connectedAccountIds");

  if (contentItemId === null) {
    redirect("/content?feedback=error&message=We%20could%20not%20find%20that%20content%20item.");
  }

  if (!isEditablePlatform(platform)) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "Choose a valid platform before saving a variant.",
        form: "variant",
      }),
    );
  }

  if (!body) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "Variant body is required before it can be saved.",
        form: "variant",
        platform,
      }),
    );
  }

  if (!status) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "Choose a valid variant status before saving.",
        form: "variant",
        platform,
      }),
    );
  }

  const { workspace, contentItem } = await ensureContentItemInWorkspace(contentItemId);

  if (!contentItem) {
    redirect("/content?feedback=error&message=That%20content%20item%20is%20no%20longer%20available.");
  }

  let savedVariant;

  try {
    savedVariant = await savePlatformVariant({
      contentItemId,
      platform,
      requestedStatus: status,
      requestedReviewState: reviewState,
      title,
      body,
      variantId,
      workspaceId: workspace.id,
      actorRole: workspace.role,
      actorUserId: workspace.currentUserId,
      preferredConnectedAccountIds,
      settings: getVariantSettings({
        platform,
        reviewState,
        tiktokPhotoMusicMode,
        tiktokPrivacyLevel,
        tiktokCommentsEnabled,
        youtubePrivacyStatus,
        youtubePlaylistId,
        youtubePlaylistConnectedAccountId,
      }),
    });
  } catch (error) {
    if (error instanceof Error && error.message === "variant_platform_mismatch") {
      redirect(
        buildContentPath(contentItemId, {
          feedback: "error",
          message: "That variant no longer matches the selected platform.",
          form: "variant",
          platform,
        }),
      );
    }

    if (error instanceof Error && error.message === "preferred_accounts_invalid") {
      redirect(
        buildContentPath(contentItemId, {
          feedback: "error",
          message: "Choose valid connected accounts for this platform.",
          form: "variant",
          platform,
        }),
      );
    }

    if (error instanceof Error && error.message === "variant_title_invalid") {
      redirect(
        buildContentPath(contentItemId, {
          feedback: "error",
          message: "Variant titles must stay within 255 characters.",
          form: "variant",
          platform,
        }),
      );
    }

    if (error instanceof Error && error.message === "review_approval_requires_admin") {
      redirect(
        buildContentPath(contentItemId, {
          feedback: "error",
          message: "Only workspace admins can approve a channel version.",
          form: "variant",
          platform,
        }),
      );
    }

    if (error instanceof Error && error.message === "review_state_requires_ready_variant") {
      redirect(
        buildContentPath(contentItemId, {
          feedback: "error",
          message: "Fix validation issues before sending this version for review or approval.",
          form: "variant",
          platform,
        }),
      );
    }

    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "That variant no longer matches the selected platform.",
        form: "variant",
        platform,
      }),
    );
  }

  revalidateContentPaths(contentItemId);
  const platformLabel = getPlatformLabel(platform);

  redirect(
    buildContentPath(contentItemId, {
      feedback: "success",
      message:
        status === "ready" && savedVariant.status === "invalid"
          ? `${platformLabel} variant saved, but it still has validation issues. Fix them before marking it ready.`
          : savedVariant.validationIssues.length > 0
            ? `${platformLabel} variant saved with validation guidance.`
            : `${platformLabel} variant saved.`,
      platform,
    }),
  );
}

export async function scheduleVariantPublication(formData: FormData) {
  const contentItemId = parsePositiveInteger(readText(formData, "contentItemId"));
  const rawVariantId = readText(formData, "variantId");
  const variantId = parsePositiveInteger(rawVariantId);
  const connectedAccountIds = readNumberList(formData, "connectedAccountIds");
  const platform = readText(formData, "platform") as EditablePlatform;
  const title = readText(formData, "title");
  const body = readText(formData, "body");
  const status = parseVariantStatus(readText(formData, "status"));
  const reviewState = getRequestedVariantReviewState(readText(formData, "reviewState"));
  const tiktokPhotoMusicMode = parseTikTokPhotoMusicMode(readText(formData, "tiktokPhotoMusic"));
  const tiktokPrivacyLevel = readText(formData, "tiktokPrivacyLevel") || null;
  const tiktokCommentsEnabledRaw = readText(formData, "tiktokCommentsEnabled");
  const tiktokCommentsEnabled = tiktokCommentsEnabledRaw ? tiktokCommentsEnabledRaw === "on" : null;
  const youtubePrivacyStatus = parseYouTubePrivacyStatus(readText(formData, "youtubePrivacyStatus"));
  const youtubePlaylistId = readText(formData, "youtubePlaylistId");
  const youtubePlaylistConnectedAccountId = parsePositiveInteger(
    readText(formData, "youtubePlaylistConnectedAccountId"),
  );

  if (contentItemId === null) {
    redirect("/queue?feedback=error&message=We%20could%20not%20find%20that%20content%20item.");
  }

  if (!isEditablePlatform(platform)) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "Choose a valid platform before scheduling a post.",
        form: "schedule",
      }),
    );
  }

  if (!body) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "Variant body is required before a post can be scheduled.",
        form: "schedule",
        platform,
      }),
    );
  }

  if (!status) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "Choose a valid version state before scheduling.",
        form: "schedule",
        platform,
      }),
    );
  }

  const { workspace, contentItem } = await ensureContentItemInWorkspace(contentItemId);
  const requiresReviewApproval = workspace.requireReviewApproval;

  if (!contentItem) {
    redirect("/content?feedback=error&message=That%20content%20item%20is%20no%20longer%20available.");
  }

  let savedVariant;

  try {
    savedVariant = await savePlatformVariant({
      contentItemId,
      platform,
      requestedStatus: status,
      requestedReviewState: reviewState,
      title,
      body,
      variantId,
      workspaceId: workspace.id,
      actorRole: workspace.role,
      actorUserId: workspace.currentUserId,
      preferredConnectedAccountIds: connectedAccountIds,
      settings: getVariantSettings({
        platform,
        reviewState,
        tiktokPhotoMusicMode,
        tiktokPrivacyLevel,
        tiktokCommentsEnabled,
        youtubePrivacyStatus,
        youtubePlaylistId,
        youtubePlaylistConnectedAccountId,
      }),
    });
  } catch (error) {
    if (error instanceof Error && error.message === "variant_platform_mismatch") {
      redirect(
        buildContentPath(contentItemId, {
          feedback: "error",
          message: "That version no longer matches the selected platform.",
          form: "schedule",
          platform,
        }),
      );
    }

    if (error instanceof Error && error.message === "preferred_accounts_invalid") {
      redirect(
        buildContentPath(contentItemId, {
          feedback: "error",
          message: "Choose valid connected accounts for this platform.",
          form: "schedule",
          platform,
        }),
      );
    }

    if (error instanceof Error && error.message === "variant_title_invalid") {
      redirect(
        buildContentPath(contentItemId, {
          feedback: "error",
          message: "Variant titles must stay within 255 characters.",
          form: "schedule",
          platform,
        }),
      );
    }

    if (error instanceof Error && error.message === "review_approval_requires_admin") {
      redirect(
        buildContentPath(contentItemId, {
          feedback: "error",
          message: "Only workspace admins can approve a channel version.",
          form: "schedule",
          platform,
        }),
      );
    }

    if (error instanceof Error && error.message === "review_state_requires_ready_variant") {
      redirect(
        buildContentPath(contentItemId, {
          feedback: "error",
          message: "Fix validation issues before sending this version for review or approval.",
          form: "schedule",
          platform,
        }),
      );
    }

    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "That version could not be scheduled from this content item.",
        form: "schedule",
        platform,
      }),
    );
  }

  if (requiresReviewApproval && getVariantReviewState(savedVariant.settings) !== "approved") {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message:
          workspace.role === "owner"
            ? "Approve this version before scheduling it."
            : "This workspace requires admin approval before scheduling.",
        form: "schedule",
        platform,
      }),
    );
  }

  revalidateContentPaths(contentItemId);
  const platformLabel = getPlatformLabel(platform);

  if (connectedAccountIds.length === 0) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: `Saved your ${platformLabel} version. Choose at least one connected account for this post.`,
        form: "schedule",
        platform,
      }),
    );
  }

  const scheduleResult = resolveSchedulingTimePreflight({
    publishDate: readText(formData, "variantPublishDate"),
    publishTime: readText(formData, "variantPublishTime"),
    timezone: readText(formData, "variantPublishTimezone") || workspace.timezone,
  });

  if (!scheduleResult.ok) {
    const message =
      scheduleResult.code === "too_close"
        ? `Saved your ${platformLabel} version. Choose a publish time at least ${scheduleResult.minimumLeadMinutes} minute${scheduleResult.minimumLeadMinutes === 1 ? "" : "s"} in the future.`
        : getScheduleErrorMessage({
            error: scheduleResult.code,
            scope: "schedule",
            platformLabel,
          });

    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message,
        form: "schedule",
        platform,
      }),
    );
  }

  const scheduledFor = scheduleResult.scheduledFor;

  const db = getDb();

  const accountRows = await db
    .select({
      id: connectedAccounts.id,
      platform: connectedAccounts.platform,
      accountLabel: connectedAccounts.userLabel,
      status: connectedAccounts.status,
    })
    .from(connectedAccounts)
    .where(
      and(
        inArray(connectedAccounts.id, connectedAccountIds),
        eq(connectedAccounts.workspaceId, workspace.id),
        eq(connectedAccounts.platform, platform),
        eq(connectedAccounts.status, "active"),
      ),
    );

  if ((savedVariant.validationIssues?.length ?? 0) > 0 || savedVariant.status !== "ready") {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message:
          savedVariant.validationIssues[0] ??
          "This version still has validation issues. Fix them before scheduling.",
        form: "schedule",
        platform,
      }),
    );
  }

  if (accountRows.length !== connectedAccountIds.length) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: `Saved your ${platformLabel} version. One or more selected accounts are no longer available for this platform.`,
        form: "schedule",
        platform,
      }),
    );
  }

  await assertSchedulingPlatformPolicy({
    workspaceId: workspace.id,
    platform,
    body,
    connectedAccountIds,
    contentItemId,
    form: "schedule",
  });

  let schedulingResult: Awaited<ReturnType<typeof acceptSchedulingIntent>>;
  try {
    schedulingResult = await acceptSchedulingIntent({
      contentItemId,
      scheduledFor,
      scheduledTimezone: scheduleResult.timezone,
      targets: connectedAccountIds.map((connectedAccountId) => ({
        variantId: savedVariant.id,
        connectedAccountId,
        titleSnapshot: null,
        bodySnapshot: body,
      })),
    });
  } catch {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: `Saved your ${platformLabel} version, but its media snapshot could not be prepared for scheduling.`,
        form: "schedule",
        platform,
      }),
    );
  }

  if (!schedulingResult.ok) {
    if (schedulingResult.code === "scheduling_conflict") {
      redirect(
        buildContentPath(contentItemId, {
          feedback: "error",
          message: `Saved your ${platformLabel} version. That post is already scheduled for one of the selected accounts at that exact time, possibly from another tab or request. Refresh the page to see the latest schedule.`,
          form: "schedule",
          platform,
        }),
      );
    }

    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message:
          schedulingResult.code === "all_targets_duplicate"
            ? `This ${platformLabel} version is already scheduled for every selected account at that exact time.`
            : `Saved your ${platformLabel} version. Choose at least one connected account for this post.`,
        form: "schedule",
        platform,
      }),
    );
  }

  revalidateContentPaths(contentItemId);
  revalidatePath("/");

  const newConnectedAccountIds = schedulingResult.createdPublications.map(
    (publication) => publication.connectedAccountId,
  );
  const accountLabels = newConnectedAccountIds
    .map((id) => accountRows.find((account) => account.id === id)?.accountLabel)
    .filter(Boolean) as string[];
  const scheduleSummary =
    accountLabels.length === 1
      ? `through ${accountLabels[0]}`
      : `to ${accountLabels.length} accounts`;

  redirect(
    buildContentPath(contentItemId, {
      feedback: "success",
      message: `Saved and scheduled your ${savedVariant.platform} post ${scheduleSummary}.${
        schedulingResult.duplicateTargetCount > 0
          ? ` Duplicate schedules ignored: ${schedulingResult.duplicateTargetCount}.`
          : ""
      }`,
      platform,
    }),
  );
}

export async function scheduleAllPublications(formData: FormData) {
  const contentItemId = parsePositiveInteger(readText(formData, "contentItemId"));
  const rawActivePlatform = readText(formData, "platform");
  const activePlatform = isEditablePlatform(rawActivePlatform)
    ? (rawActivePlatform as EditablePlatform)
    : undefined;
  const tiktokPhotoMusicMode = parseTikTokPhotoMusicMode(readText(formData, "tiktokPhotoMusic"));
  const tiktokPrivacyLevel = readText(formData, "tiktokPrivacyLevel") || null;
  const tiktokCommentsEnabledRaw = readText(formData, "tiktokCommentsEnabled");
  const tiktokCommentsEnabled = tiktokCommentsEnabledRaw ? tiktokCommentsEnabledRaw === "on" : null;
  const youtubePrivacyStatus = parseYouTubePrivacyStatus(readText(formData, "youtubePrivacyStatus"));
  const youtubePlaylistId = readText(formData, "youtubePlaylistId");
  const youtubePlaylistConnectedAccountId = parsePositiveInteger(
    readText(formData, "youtubePlaylistConnectedAccountId"),
  );
  const includedPlatforms = readTextList(formData, "includedPlatforms").filter((platform) =>
    isEditablePlatform(platform),
  ) as EditablePlatform[];
  const rawVariantId = readText(formData, "variantId");
  const variantId = parsePositiveInteger(rawVariantId);
  const title = readText(formData, "title");
  const body = readText(formData, "body");
  const status = readText(formData, "status") as VariantStatus;
  const reviewState = getRequestedVariantReviewState(readText(formData, "reviewState"));
  const connectedAccountIds = readNumberList(formData, "connectedAccountIds");

  if (contentItemId === null) {
    redirect("/content?feedback=error&message=We%20could%20not%20find%20that%20content%20item.");
  }

  if (includedPlatforms.length === 0) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "Choose at least one platform before scheduling all.",
        form: "scheduleAll",
        platform: activePlatform,
      }),
    );
  }

  const { workspace, contentItem } = await ensureContentItemInWorkspace(contentItemId);

  if (!contentItem) {
    redirect("/content?feedback=error&message=That%20content%20item%20is%20no%20longer%20available.");
  }

  const scheduleResult = resolveSchedulingTimePreflight({
    publishDate: readText(formData, "scheduleAllPublishDate"),
    publishTime: readText(formData, "scheduleAllPublishTime"),
    timezone: readText(formData, "scheduleAllPublishTimezone") || workspace.timezone,
  });

  if (!scheduleResult.ok) {
    const message =
      scheduleResult.code === "too_close"
        ? `Choose a publish time at least ${scheduleResult.minimumLeadMinutes} minute${scheduleResult.minimumLeadMinutes === 1 ? "" : "s"} in the future before scheduling all selected platforms.`
        : getScheduleErrorMessage({
            error: scheduleResult.code,
            scope: "scheduleAll",
          });

    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message,
        form: "scheduleAll",
        platform: activePlatform,
      }),
    );
  }

  const scheduledFor = scheduleResult.scheduledFor;

  const db = getDb();
  const contentAttachments = await getContentAttachments(contentItemId);
  const contentAttachmentCount = contentAttachments.length;
  const contentAttachmentKinds = contentAttachments.map((attachment) => attachment.kind);
  const availableConnectedAccountRows = await db
    .select({
      id: connectedAccounts.id,
      platform: connectedAccounts.platform,
      accountLabel: connectedAccounts.userLabel,
    })
    .from(connectedAccounts)
    .where(
      and(
        eq(connectedAccounts.workspaceId, workspace.id),
        eq(connectedAccounts.status, "active"),
      ),
    )
    .orderBy(asc(connectedAccounts.platform), asc(connectedAccounts.userLabel));
  const availableConnectedAccountIdsByPlatform = new Map<EditablePlatform, number[]>();
  const availableAccountLabelById = new Map<number, string>();

  for (const row of availableConnectedAccountRows) {
    if (!isEditablePlatform(row.platform)) {
      continue;
    }

    const existing = availableConnectedAccountIdsByPlatform.get(row.platform) ?? [];
    existing.push(row.id);
    availableConnectedAccountIdsByPlatform.set(row.platform, existing);
    availableAccountLabelById.set(row.id, row.accountLabel);
  }

  if (activePlatform && includedPlatforms.includes(activePlatform)) {
    try {
      await savePlatformVariant({
        contentItemId,
        platform: activePlatform,
        requestedStatus: status,
        requestedReviewState: reviewState,
        title,
        body,
        variantId,
        workspaceId: workspace.id,
        actorRole: workspace.role,
        actorUserId: workspace.currentUserId,
        preferredConnectedAccountIds: connectedAccountIds,
        settings: getVariantSettings({
          platform: activePlatform,
          reviewState,
          tiktokPhotoMusicMode,
          tiktokPrivacyLevel,
          tiktokCommentsEnabled,
          youtubePrivacyStatus,
          youtubePlaylistId,
          youtubePlaylistConnectedAccountId,
        }),
      });
    } catch (error) {
      if (error instanceof Error && error.message === "variant_platform_mismatch") {
        redirect(
          buildContentPath(contentItemId, {
            feedback: "error",
            message: "The active platform version changed before Schedule all could save it.",
            form: "scheduleAll",
            platform: activePlatform,
          }),
        );
      }

      if (error instanceof Error && error.message === "preferred_accounts_invalid") {
        redirect(
          buildContentPath(contentItemId, {
            feedback: "error",
            message: "Choose valid connected accounts for the active platform before scheduling all.",
            form: "scheduleAll",
            platform: activePlatform,
          }),
        );
      }

      if (error instanceof Error && error.message === "variant_title_invalid") {
        redirect(
          buildContentPath(contentItemId, {
            feedback: "error",
            message: "Variant titles must stay within 255 characters.",
            form: "scheduleAll",
            platform: activePlatform,
          }),
        );
      }

      if (error instanceof Error && error.message === "review_approval_requires_admin") {
        redirect(
          buildContentPath(contentItemId, {
            feedback: "error",
            message: "Only workspace admins can approve the active channel version.",
            form: "scheduleAll",
            platform: activePlatform,
          }),
        );
      }

      if (error instanceof Error && error.message === "review_state_requires_ready_variant") {
        redirect(
          buildContentPath(contentItemId, {
            feedback: "error",
            message: "Fix validation issues before sending the active channel version for review or approval.",
            form: "scheduleAll",
            platform: activePlatform,
          }),
        );
      }

      redirect(
        buildContentPath(contentItemId, {
          feedback: "error",
          message: "The active platform version could not be saved before Schedule all ran.",
          form: "scheduleAll",
          platform: activePlatform,
        }),
      );
    }
  }

  const bulkRows = await db
    .select({
      variantId: variants.id,
      platform: variants.platform,
      title: variants.title,
      body: variants.body,
      status: variants.status,
      settings: variants.settings,
      validationIssues: variants.validationIssues,
      connectedAccountId: connectedAccounts.id,
      accountLabel: connectedAccounts.userLabel,
    })
    .from(variants)
    .leftJoin(
      variantPreferredAccounts,
      eq(variantPreferredAccounts.variantId, variants.id),
    )
    .leftJoin(
      connectedAccounts,
      and(
        eq(connectedAccounts.id, variantPreferredAccounts.connectedAccountId),
        eq(connectedAccounts.workspaceId, workspace.id),
        eq(connectedAccounts.status, "active"),
      ),
    )
    .where(eq(variants.contentItemId, contentItemId))
    .orderBy(asc(variants.platform), asc(connectedAccounts.userLabel));

  const variantStateByPlatform = new Map<EditablePlatform, ScheduleAllVariantState>();
  const skippedPlatforms: string[] = [];

  for (const row of bulkRows) {
    const platform = row.platform as EditablePlatform;
    const existing =
      variantStateByPlatform.get(platform) ??
      {
        variantId: row.variantId,
        platform,
        title: row.title,
        body: row.body,
        status: row.status as VariantStatus,
        reviewState: getVariantReviewState(row.settings),
        validationIssues: row.validationIssues ?? [],
        accounts: [] as Array<{ id: number; label: string }>,
      };

    if (
      row.connectedAccountId != null &&
      row.accountLabel != null &&
      !existing.accounts.some((account) => account.id === row.connectedAccountId)
    ) {
      existing.accounts.push({
        id: row.connectedAccountId,
        label: row.accountLabel,
      });
    }

    variantStateByPlatform.set(platform, existing);
  }

  for (const platform of includedPlatforms) {
    if (platform === activePlatform || variantStateByPlatform.has(platform)) {
      continue;
    }

    const plan = buildScheduleAllPlatformPlan({
      platform,
      isActive: false,
      contentBody: contentItem.body,
      contentAttachmentCount,
      contentAttachmentKinds,
      contentAttachments,
      availableConnectedAccountIds:
        availableConnectedAccountIdsByPlatform.get(platform) ?? [],
      existingVariant: null,
    });

    if (!plan.usesBaseContentFallback) {
      continue;
    }

    const autoCreatedStatus = getAutoCreatedPlatformVersionStatus(plan.validationIssues);
    const createdVariant = await db.transaction(async (tx) => {
      const createdRows = await tx
        .insert(variants)
        .values({
          contentItemId,
          platform,
          title: null,
          body: plan.bodyToUse,
          status: autoCreatedStatus,
          settings: { reviewState: "draft" },
          validationIssues: plan.validationIssues,
          lastGeneratedAt: new Date(),
        })
        .returning({ id: variants.id });
      const insertedVariant = createdRows[0] ?? null;

      if (!insertedVariant) {
        return null;
      }

      if (plan.effectiveConnectedAccountIds.length > 0) {
        await tx.insert(variantPreferredAccounts).values(
          plan.effectiveConnectedAccountIds.map((connectedAccountId) => ({
            variantId: insertedVariant.id,
            connectedAccountId,
          })),
        );
      }

      return insertedVariant;
    });

    if (!createdVariant) {
      skippedPlatforms.push(`${getPlatformLabel(platform)}: version could not be prepared`);
      continue;
    }

    variantStateByPlatform.set(platform, {
      variantId: createdVariant.id,
      platform,
      title: null,
      body: plan.bodyToUse,
      status: autoCreatedStatus,
      reviewState: "draft",
      validationIssues: plan.validationIssues,
      accounts: plan.effectiveConnectedAccountIds.map((accountId) => ({
        id: accountId,
        label: availableAccountLabelById.get(accountId) ?? `Account ${accountId}`,
      })),
    });
  }

  const eligibleVariants: Array<{
    variantId: number;
    platform: EditablePlatform;
    title: string | null;
    body: string;
    accounts: Array<{ id: number; label: string }>;
  }> = [];

  for (const platform of includedPlatforms) {
    const variantState = variantStateByPlatform.get(platform);
    const label = getPlatformLabel(platform);
    const plan = buildScheduleAllPlatformPlan({
      platform,
      isActive: false,
      contentBody: contentItem.body,
      contentAttachmentCount,
      contentAttachmentKinds,
      contentAttachments,
      availableConnectedAccountIds:
        availableConnectedAccountIdsByPlatform.get(platform) ?? [],
      existingVariant: variantState
        ? {
            body: variantState.body,
            status: variantState.status,
            validationIssues: variantState.validationIssues,
            preferredConnectedAccountIds: variantState.accounts.map((account) => account.id),
          }
        : null,
    });
    const effectiveAccounts = plan.effectiveConnectedAccountIds.map((accountId) => ({
      id: accountId,
      label: availableAccountLabelById.get(accountId) ?? `Account ${accountId}`,
    }));

    if (!variantState) {
      skippedPlatforms.push(
        !plan.ready
          ? `${label}: base content needs fixes`
          : `${label}: choose accounts first`,
      );
      continue;
    }

    if (!plan.ready) {
      skippedPlatforms.push(`${label}: not ready yet`);
      continue;
    }

    if (workspace.requireReviewApproval && variantState.reviewState !== "approved") {
      skippedPlatforms.push(
        workspace.role === "owner"
          ? `${label}: approve this version first`
          : `${label}: waiting for admin approval`,
      );
      continue;
    }

    if (effectiveAccounts.length === 0) {
      skippedPlatforms.push(`${label}: choose accounts first`);
      continue;
    }

    eligibleVariants.push({
      variantId: variantState.variantId,
      platform,
      title: variantState.title,
      body: plan.bodyToUse,
      accounts: effectiveAccounts,
    });
  }

  for (const variantState of eligibleVariants) {
    await assertSchedulingPlatformPolicy({
      workspaceId: workspace.id,
      platform: variantState.platform,
      body: variantState.body,
      connectedAccountIds: variantState.accounts.map((account) => account.id),
      contentItemId,
      form: "scheduleAll",
    });
  }

  const publicationValues = eligibleVariants.flatMap((variantState) =>
    variantState.accounts.map((account) => ({
      variantId: variantState.variantId,
      connectedAccountId: account.id,
      titleSnapshot: variantState.title,
      bodySnapshot: variantState.body,
      scheduledFor,
      scheduledTimezone: scheduleResult.timezone,
      status: "scheduled" as const,
    })),
  );

  if (publicationValues.length === 0) {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message:
          "Schedule all needs at least one included platform with ready content and selected accounts.",
        form: "scheduleAll",
        platform: activePlatform,
      }),
    );
  }

  let schedulingResult: Awaited<ReturnType<typeof acceptSchedulingIntent>>;
  try {
    schedulingResult = await acceptSchedulingIntent({
      contentItemId,
      scheduledFor,
      scheduledTimezone: scheduleResult.timezone,
      targets: publicationValues.map((value) => ({
        variantId: value.variantId,
        connectedAccountId: value.connectedAccountId,
        titleSnapshot: value.titleSnapshot,
        bodySnapshot: value.bodySnapshot,
      })),
    });
  } catch {
    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message: "The media snapshot for one or more selected publications could not be prepared.",
        form: "scheduleAll",
        platform: activePlatform,
      }),
    );
  }

  if (!schedulingResult.ok) {
    if (schedulingResult.code === "scheduling_conflict") {
      redirect(
        buildContentPath(contentItemId, {
          feedback: "error",
          message:
            "One or more publications conflicted with another schedule at the same moment (for example, a double submit or another tab). Refresh the page to see what was scheduled, then try again if anything is missing.",
          form: "scheduleAll",
          platform: activePlatform,
        }),
      );
    }

    redirect(
      buildContentPath(contentItemId, {
        feedback: "error",
        message:
          schedulingResult.code === "all_targets_duplicate"
            ? "Every selected publication is already scheduled for that exact time."
            : "Schedule all needs at least one included platform with ready content and selected accounts.",
        form: "scheduleAll",
        platform: activePlatform,
      }),
    );
  }

  revalidateContentPaths(contentItemId);
  revalidatePath("/");

  const scheduledPlatformCount = eligibleVariants.length;
  const successMessage =
    skippedPlatforms.length > 0
      ? `Scheduled ${schedulingResult.createdPublicationCount} publications across ${scheduledPlatformCount} platform versions.${
          skippedPlatforms.length > 0 ? ` Skipped ${skippedPlatforms.join("; ")}.` : ""
        }${
          schedulingResult.duplicateTargetCount > 0 ? ` Duplicate schedules ignored: ${schedulingResult.duplicateTargetCount}.` : ""
        }`
      : `Scheduled ${schedulingResult.createdPublicationCount} publications across ${scheduledPlatformCount} platform versions.${
          schedulingResult.duplicateTargetCount > 0 ? ` Duplicate schedules ignored: ${schedulingResult.duplicateTargetCount}.` : ""
        }`;

  redirect(
    buildContentPath(contentItemId, {
      feedback: "success",
      message: successMessage,
      platform: activePlatform,
    }),
  );
}
