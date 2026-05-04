import Image from "next/image";
import Link from "next/link";
import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import { aliasedTable } from "drizzle-orm/alias";
import { notFound } from "next/navigation";

import { formatMediaFeedbackFilename } from "@/app/content/feedback-filenames";
import { BaseContentAutosaveForm } from "./base-content-autosave-form";
import { ContentMediaDropzone } from "./content-media-dropzone";
import { MediaLightboxTrigger } from "./media-lightbox-trigger";
import { PlatformEditorAutosaveForm } from "./platform-editor-autosave-form";
import {
  addSourceImageToVariantSelection,
  moveVariantImage,
  removeContentImage,
  removeVariantImage,
  scheduleAllPublications,
  setContentItemArchiveState,
  setVariantMediaMode,
} from "./actions";
import {
  getVariantValidationIssues,
  type VariantValidationAttachment,
} from "@/lib/content/variant-validation";
import {
  getVariantReviewState,
  getYouTubePrivacyStatus,
  getYouTubePlaylistSelection,
  isTikTokPhotoAutoAddMusicEnabled,
} from "@/lib/content/variant-settings";
import {
  getYouTubePlaylistReconnectMessage,
  hasYouTubePlaylistWriteScope,
  listYouTubePlaylists,
  type YouTubePlaylistOption,
} from "@/lib/connections/youtube-api";
import { getPlatformMediaSelectionLimit } from "@/lib/content/variant-validation";
import { buildScheduleAllPlatformPlan } from "@/lib/content/schedule-all";
import { getDb } from "@/lib/db/client";
import { requireCurrentUserWorkspaceAccess } from "@/lib/db/workspace";
import { backfillMissingMediaMetadata } from "@/lib/media/media-metadata";
import {
  BLOCKING_X_DUPLICATE_PUBLICATION_STATUSES,
  getBlockingXCrossAccountConflicts,
} from "@/lib/publishing/x-conflicts";
import {
  connectedAccounts,
  contentMedia,
  contentItems,
  mediaAssets,
  publications,
  providerAuthorizations,
  users,
  variantPreferredAccounts,
  variantMedia,
  variants,
  workspaceActivityEvents,
} from "@/lib/db/schema";

export const dynamic = "force-dynamic";

export const EDITOR_PLATFORMS = ["x", "linkedin", "instagram", "facebook", "threads", "tiktok", "youtube"] as const;

type EditorPlatform = (typeof EDITOR_PLATFORMS)[number];
type ScheduleAllPreflightCheck = {
  label: string;
  passed: boolean;
  detail: string;
};
type AttachedMediaRow = {
  variantId: number;
  mediaAssetId: number;
  kind: "image" | "video";
  originalFilename: string | null;
  storageKey: string;
  mimeType: string;
  byteSize: number | null;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  metadata: Record<string, unknown>;
  sortOrder: number;
};

type ContentMediaRow = {
  mediaAssetId: number;
  kind: "image" | "video";
  originalFilename: string | null;
  storageKey: string;
  mimeType: string;
  byteSize: number | null;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  metadata: Record<string, unknown>;
  sortOrder: number;
};

type VariantMediaMode = "inherit" | "none" | "custom";

type ContentPageProps = {
  params: Promise<{ id: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

type YouTubePlaylistLoadState = {
  options: readonly YouTubePlaylistOption[];
  error: string | null;
};

function formatDate(date: Date | null) {
  if (!date) {
    return "Not set";
  }

  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function formatReviewAttribution(params: {
  actor: string | null;
  createdAt: Date | null;
  fallback: string;
}) {
  if (!params.createdAt) {
    return params.fallback;
  }

  const actorLabel = params.actor ?? "A teammate";
  return `${actorLabel} on ${formatDate(params.createdAt)}`;
}

function getContentLabel(body: string) {
  const compact = body.replace(/\s+/g, " ").trim();

  if (!compact) {
    return "Untitled content item";
  }

  return compact.length > 72 ? `${compact.slice(0, 72).trimEnd()}...` : compact;
}

function getMediaCardLabel(originalFilename: string | null, storageKey: string) {
  return formatMediaFeedbackFilename(originalFilename ?? storageKey, "Media", 44);
}

export function getVideoPlaceholderCopy() {
  return {
    eyebrow: "Video",
    title: "Preview on demand",
    hint: "Use the source-media player when you need playback.",
  };
}

function getSingleParam(
  searchParams: Record<string, string | string[] | undefined>,
  key: string,
) {
  const value = searchParams[key];

  if (Array.isArray(value)) {
    return value[0];
  }

  return value;
}

function getPlatformLabel(platform: EditorPlatform) {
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

function renderMediaPreview(params: {
  mediaAssetId: number;
  kind: "image" | "video";
  originalFilename: string | null;
  sortOrder: number;
  compact?: boolean;
  videoMode?: "player" | "placeholder";
}) {
  const sourceUrl = `/api/media/${params.mediaAssetId}`;
  const previewSize = params.compact ? 48 : 160;
  const style = {
    borderRadius: params.compact ? "0.75rem" : "1rem",
    display: "block",
    height: `${previewSize}px`,
    marginBottom: params.compact ? "0" : "0.75rem",
    maxWidth: "100%",
    objectFit: "cover" as const,
    width: `${previewSize}px`,
  };

  if (params.kind === "video") {
    if (params.videoMode === "placeholder") {
      const placeholderCopy = getVideoPlaceholderCopy();

      return (
        <div
          aria-label={params.originalFilename ?? `Video attachment ${params.sortOrder + 1}`}
          className={`media-preview media-preview--placeholder ${
            params.compact ? "media-preview--compact" : ""
          }`}
          style={style}
        >
          <span aria-hidden="true" className="media-preview__play">
            <span className="media-preview__play-icon" />
          </span>
          <div className="media-preview__meta">
            <span className="media-preview__eyebrow">{placeholderCopy.eyebrow}</span>
            <span className="media-preview__label">{placeholderCopy.title}</span>
            <span className="media-preview__hint">{placeholderCopy.hint}</span>
          </div>
        </div>
      );
    }

    return <video controls playsInline preload="none" src={sourceUrl} style={style} />;
  }

  return (
    <Image
      alt={params.originalFilename ?? `Source attachment ${params.sortOrder + 1}`}
      height={previewSize}
      src={sourceUrl}
      style={style}
      unoptimized
      width={previewSize}
    />
  );
}

function renderCompactMediaThumbnail(params: {
  mediaAssetId: number;
  kind: "image" | "video";
  originalFilename: string | null;
  sortOrder: number;
  storageKey: string;
}) {
  return (
    <MediaLightboxTrigger
      alt={params.originalFilename ?? `Source attachment ${params.sortOrder + 1}`}
      filename={getMediaCardLabel(params.originalFilename, params.storageKey)}
      kind={params.kind}
      src={`/api/media/${params.mediaAssetId}`}
    />
  );
}

export function getMediaCapabilitySummary(
  platform: EditorPlatform,
  attachmentCount: number,
  attachmentKinds: Array<"image" | "video">,
) {
  if (attachmentKinds.includes("video")) {
    if (platform === "x") {
      return attachmentCount === 1
        ? "X can publish one MP4 video per post in this build."
        : "X currently supports up to 4 total attached image/video items per version. Oversized images may be auto-compressed for X only.";
    }

    if (platform === "linkedin") {
      return attachmentCount === 1
        ? "LinkedIn can publish one MP4 video per post in this build."
        : "LinkedIn does not support mixed image-and-video posts in this build. Use either one MP4 video or up to 20 selected images.";
    }

    if (platform === "instagram") {
      return attachmentCount === 1
        ? "Instagram can publish one video per post in this build."
        : "Instagram currently supports up to 10 selected images, videos, or mixed carousel items per version.";
    }

    if (platform === "threads") {
      return attachmentCount === 1
        ? "Threads can publish one video per post in this build."
        : "Threads currently supports up to 20 selected images, videos, or mixed carousel items per version.";
    }

    if (platform === "facebook") {
      return attachmentCount === 1
        ? "Facebook can publish one video per post in this build."
        : "Facebook versions in this build can use multiple selected images or one video. Mixed image-and-video selections are not available.";
    }

    if (platform === "tiktok") {
      return "TikTok direct posting currently supports either one MP4, MOV, or WEBM video, or 1 to 35 JPEG/WEBP photos per version.";
    }

    if (platform === "youtube") {
      return "YouTube currently supports exactly one selected video per version in this build.";
    }

    return "Videos can be uploaded and stored here, but publishing is not supported yet in this build.";
  }

  if (platform === "instagram") {
    return attachmentCount > 0
      ? "Instagram currently supports up to 10 selected images, videos, or mixed carousel items per version."
      : "Instagram can publish up to 10 selected images, videos, or mixed carousel items in one post.";
  }

  if (platform === "x") {
    return attachmentCount > 0
      ? "X currently supports up to 4 total attached image/video items per version. Oversized images may be auto-compressed for X only."
      : "X can publish up to 4 total attached image/video items in one post. Oversized images may be auto-compressed for X only.";
  }

  if (platform === "linkedin") {
    return attachmentCount > 0
      ? "LinkedIn currently supports up to 20 selected images per version, or one MP4 video."
      : "LinkedIn can publish up to 20 selected images or one MP4 video in one post.";
  }

  if (platform === "threads") {
    return attachmentCount > 0
      ? "Threads currently supports up to 20 selected images, videos, or mixed carousel items per version."
      : "Threads can publish up to 20 selected images, videos, or mixed carousel items in one post.";
  }

  if (platform === "facebook") {
    return attachmentCount > 0
      ? "Facebook versions in this build can use multiple selected images or one video. Mixed image-and-video selections are not available."
      : "Facebook can publish multiple selected images or one video in one post, but not a mixed image-and-video selection.";
  }

  if (platform === "tiktok") {
    return attachmentCount > 0
      ? "TikTok direct posting currently supports either one selected MP4, MOV, or WEBM video, or 1 to 35 selected JPEG/WEBP photos per version."
      : "TikTok direct posting requires either one selected MP4, MOV, or WEBM video, or 1 to 35 selected JPEG/WEBP photos per version.";
  }

  if (platform === "youtube") {
    return attachmentCount > 0
      ? "YouTube currently supports exactly one selected video per version in this build."
      : "YouTube can publish exactly one selected video in one post in this build.";
  }

  return attachmentCount > 0
    ? `${attachmentCount} attachment${attachmentCount === 1 ? "" : "s"} selected for ${getPlatformLabel(platform)}.`
    : `${getPlatformLabel(platform)} can use source media, skip media, or choose a custom selection here.`;
}

export function buildScheduleAllPreflightChecks(params: {
  platform: EditorPlatform;
  platformLabel: string;
  validationIssues: string[];
  effectiveAccountCount: number;
  eligiblePublicationCount: number;
  mediaCapabilitySummary: string;
  approvalSatisfied: boolean;
  requireReviewApproval: boolean;
  liveQueueConflictLabels?: string[];
}): ScheduleAllPreflightCheck[] {
  const rulesPass = params.validationIssues.length === 0;
  const accountsPass = params.effectiveAccountCount > 0;
  const approvalPass = !params.requireReviewApproval || params.approvalSatisfied;
  const liveQueuePass = (params.liveQueueConflictLabels?.length ?? 0) === 0;
  const platformSafeguardsPass = !(
    params.platform === "x" && params.effectiveAccountCount > 1
  );
  const scopePass =
    rulesPass
    && accountsPass
    && approvalPass
    && liveQueuePass
    && platformSafeguardsPass
    && params.eligiblePublicationCount > 0;

  return [
    {
      label: "Content and media rules",
      passed: rulesPass,
      detail: rulesPass
        ? `Pass. ${params.mediaCapabilitySummary}`
        : `Fail. ${params.validationIssues[0] ?? "Fix validation issues before scheduling."}`,
    },
    {
      label: "Account readiness",
      passed: accountsPass,
      detail: accountsPass
        ? `Pass. ${params.effectiveAccountCount} account${params.effectiveAccountCount === 1 ? "" : "s"} selected or auto-resolved.`
        : `Fail. Choose at least one connected ${params.platformLabel} account.`,
    },
    {
      label: "Approval policy",
      passed: approvalPass,
      detail: approvalPass
        ? params.requireReviewApproval
          ? "Pass. This channel has the approval it needs for bulk scheduling."
          : "Pass. This workspace keeps approval optional for bulk scheduling."
        : "Fail. This workspace requires an approved version before this channel can be included in Bulk Schedule Ready Channels.",
    },
    {
      label: "Live queue conflicts",
      passed: liveQueuePass,
      detail: liveQueuePass
        ? `Pass. No live ${params.platformLabel} queue conflicts are blocking this channel right now.`
        : `Fail. This exact ${params.platformLabel} post is already queued through ${(params.liveQueueConflictLabels ?? []).join(", ")}.`,
    },
    {
      label: "Platform safeguards",
      passed: platformSafeguardsPass,
      detail: platformSafeguardsPass
        ? `Pass. ${params.platformLabel}-specific scheduling safeguards are satisfied.`
        : "Fail. X can only schedule one account per version because identical cross-account posts may be rejected under automation and spam rules.",
    },
    {
      label: "Publish scope",
      passed: scopePass,
      detail: scopePass
        ? `Pass. Will schedule ${params.eligiblePublicationCount} publication${params.eligiblePublicationCount === 1 ? "" : "s"} when included.`
        : "Fail. Rules and account readiness must both pass before this platform can be scheduled.",
    },
  ];
}

export function buildAvailableConnectedAccountIdsByPlatform(
  accounts: Array<{ id: number; platform: string; status: string }>,
) {
  const availableConnectedAccountIdsByPlatform = new Map<EditorPlatform, number[]>();

  for (const account of accounts) {
    if (!EDITOR_PLATFORMS.includes(account.platform as EditorPlatform)) {
      continue;
    }

    if (account.status !== "active") {
      continue;
    }

    const platform = account.platform as EditorPlatform;
    const existing = availableConnectedAccountIdsByPlatform.get(platform) ?? [];
    existing.push(account.id);
    availableConnectedAccountIdsByPlatform.set(platform, existing);
  }

  return availableConnectedAccountIdsByPlatform;
}

export function getScheduleAllEligiblePublicationCount(params: {
  platform: EditorPlatform;
  ready: boolean;
  approvalSatisfied: boolean;
  rememberedAccountCount: number;
  liveQueueConflictLabels?: string[];
}) {
  if (!params.ready || !params.approvalSatisfied) {
    return 0;
  }

  if ((params.liveQueueConflictLabels?.length ?? 0) > 0) {
    return 0;
  }

  if (params.platform === "x" && params.rememberedAccountCount > 1) {
    return 0;
  }

  return params.rememberedAccountCount;
}

export default async function ContentPage({ params, searchParams }: ContentPageProps) {
  const { id } = await params;
  const resolvedSearchParams = (await searchParams) ?? {};
  const contentItemId = Number(id);

  if (!Number.isInteger(contentItemId) || contentItemId <= 0) {
    notFound();
  }

  const workspace = await requireCurrentUserWorkspaceAccess();
  const isReadOnly = workspace.role === "viewer";
  const workspaceName = workspace.name.trim().replace(/\s+/g, " ") || "this workspace";
  const db = getDb();
  const activityActorUsers = aliasedTable(users, "content_detail_review_activity_actor_users");

  const contentRows = await db
    .select({
      id: contentItems.id,
      title: contentItems.title,
      body: contentItems.body,
      stage: contentItems.stage,
      tags: contentItems.tags,
      notes: contentItems.notes,
      archivedAt: contentItems.archivedAt,
      createdAt: contentItems.createdAt,
      updatedAt: contentItems.updatedAt,
    })
    .from(contentItems)
    .where(
      and(
        eq(contentItems.id, contentItemId),
        eq(contentItems.workspaceId, workspace.id),
      ),
    )
    .limit(1);

  const contentItem = contentRows[0];

  if (!contentItem) {
    notFound();
  }

  const variantRows = await db
    .select({
      id: variants.id,
      platform: variants.platform,
      title: variants.title,
      body: variants.body,
      status: variants.status,
      mediaMode: variants.mediaMode,
      settings: variants.settings,
      validationIssues: variants.validationIssues,
      updatedAt: variants.updatedAt,
      publicationCount: publications.id,
    })
    .from(variants)
    .leftJoin(publications, eq(publications.variantId, variants.id))
    .where(eq(variants.contentItemId, contentItemId))
    .orderBy(asc(variants.platform), desc(variants.updatedAt));

  const variantsByPlatform = new Map<EditorPlatform, (typeof variantRows)[number]>();
  const variantPublicationCounts = new Map<number, number>();

  for (const row of variantRows) {
    if (!variantsByPlatform.has(row.platform as EditorPlatform)) {
      variantsByPlatform.set(row.platform as EditorPlatform, row);
    }

    variantPublicationCounts.set(
      row.id,
      (variantPublicationCounts.get(row.id) ?? 0) + (row.publicationCount ? 1 : 0),
    );
  }

  const uniqueVariantIds = Array.from(new Set(variantRows.map((row) => row.id)));
  const preferredAccountRows =
    uniqueVariantIds.length > 0
      ? await db
          .select({
            variantId: variantPreferredAccounts.variantId,
            connectedAccountId: variantPreferredAccounts.connectedAccountId,
          })
          .from(variantPreferredAccounts)
          .innerJoin(
            connectedAccounts,
            eq(connectedAccounts.id, variantPreferredAccounts.connectedAccountId),
          )
          .where(
            and(
              inArray(variantPreferredAccounts.variantId, uniqueVariantIds),
              eq(connectedAccounts.workspaceId, workspace.id),
              eq(connectedAccounts.status, "active"),
            ),
          )
          .orderBy(
            asc(variantPreferredAccounts.variantId),
            asc(variantPreferredAccounts.connectedAccountId),
          )
      : [];

  const preferredConnectedAccountIdsByVariantId = new Map<number, number[]>();

  for (const row of preferredAccountRows) {
    const existing = preferredConnectedAccountIdsByVariantId.get(row.variantId) ?? [];
    existing.push(row.connectedAccountId);
    preferredConnectedAccountIdsByVariantId.set(row.variantId, existing);
  }

  const publicationRows = await db
    .select({
      id: publications.id,
      variantId: variants.id,
      status: publications.status,
      scheduledFor: publications.scheduledFor,
      publishedAt: publications.publishedAt,
      lastErrorMessage: publications.lastErrorMessage,
      connectedAccountLabel: connectedAccounts.userLabel,
    })
    .from(publications)
    .innerJoin(variants, eq(variants.id, publications.variantId))
    .innerJoin(connectedAccounts, eq(connectedAccounts.id, publications.connectedAccountId))
    .where(eq(variants.contentItemId, contentItemId))
    .orderBy(desc(publications.createdAt));

  const publicationsByVariantId = new Map<number, typeof publicationRows>();

  for (const row of publicationRows) {
    const existing = publicationsByVariantId.get(row.variantId) ?? [];
    existing.push(row);
    publicationsByVariantId.set(row.variantId, existing);
  }

  const rawVariantMediaRows: AttachedMediaRow[] =
    uniqueVariantIds.length > 0
      ? await db
          .select({
            variantId: variantMedia.variantId,
          mediaAssetId: mediaAssets.id,
          kind: mediaAssets.kind,
          originalFilename: mediaAssets.originalFilename,
          storageKey: mediaAssets.storageKey,
          mimeType: mediaAssets.mimeType,
          byteSize: mediaAssets.byteSize,
          width: mediaAssets.width,
          height: mediaAssets.height,
          durationSeconds: mediaAssets.durationSeconds,
          metadata: mediaAssets.metadata,
          sortOrder: variantMedia.sortOrder,
          })
          .from(variantMedia)
          .innerJoin(mediaAssets, eq(mediaAssets.id, variantMedia.mediaAssetId))
          .where(inArray(variantMedia.variantId, uniqueVariantIds))
          .orderBy(asc(variantMedia.variantId), asc(variantMedia.sortOrder))
      : [];
  const variantMediaRows = await backfillMissingMediaMetadata(rawVariantMediaRows);

  const mediaByVariantId = new Map<number, AttachedMediaRow[]>();

  for (const row of variantMediaRows) {
    const existing = mediaByVariantId.get(row.variantId) ?? [];
    existing.push(row);
    mediaByVariantId.set(row.variantId, existing);
  }

  const rawContentMediaRows: ContentMediaRow[] = await db
    .select({
      mediaAssetId: mediaAssets.id,
      kind: mediaAssets.kind,
      originalFilename: mediaAssets.originalFilename,
      storageKey: mediaAssets.storageKey,
      mimeType: mediaAssets.mimeType,
      byteSize: mediaAssets.byteSize,
      width: mediaAssets.width,
      height: mediaAssets.height,
      durationSeconds: mediaAssets.durationSeconds,
      metadata: mediaAssets.metadata,
      sortOrder: contentMedia.sortOrder,
    })
    .from(contentMedia)
    .innerJoin(mediaAssets, eq(mediaAssets.id, contentMedia.mediaAssetId))
    .where(eq(contentMedia.contentItemId, contentItemId))
    .orderBy(asc(contentMedia.sortOrder));
  const contentMediaRows = await backfillMissingMediaMetadata(rawContentMediaRows);

  const connectedAccountRows = await db
    .select({
      id: connectedAccounts.id,
      platform: connectedAccounts.platform,
      accountLabel: connectedAccounts.userLabel,
      status: connectedAccounts.status,
      platformHandle: connectedAccounts.platformHandle,
    })
    .from(connectedAccounts)
    .where(eq(connectedAccounts.workspaceId, workspace.id))
    .orderBy(asc(connectedAccounts.platform), asc(connectedAccounts.userLabel));

  const reviewActivityRows = uniqueVariantIds.length > 0
    ? await db
        .select({
          id: workspaceActivityEvents.id,
          eventType: workspaceActivityEvents.eventType,
          createdAt: workspaceActivityEvents.createdAt,
          metadata: workspaceActivityEvents.metadata,
          actorDisplayName: activityActorUsers.displayName,
          actorEmail: activityActorUsers.email,
        })
        .from(workspaceActivityEvents)
        .leftJoin(activityActorUsers, eq(activityActorUsers.id, workspaceActivityEvents.actorUserId))
        .where(
          and(
            eq(workspaceActivityEvents.workspaceId, workspace.id),
            inArray(workspaceActivityEvents.eventType, [
              "content_review_requested",
              "content_review_approved",
            ]),
          ),
        )
        .orderBy(desc(workspaceActivityEvents.createdAt), desc(workspaceActivityEvents.id))
    : [];

  const reviewActivityByVariantId = new Map<
    number,
    {
      requestedAt: Date | null;
      requestedBy: string | null;
      approvedAt: Date | null;
      approvedBy: string | null;
    }
  >();

  for (const row of reviewActivityRows) {
    const variantId =
      typeof row.metadata?.variantId === "number" && Number.isInteger(row.metadata.variantId)
        ? row.metadata.variantId
        : null;

    if (variantId === null || !uniqueVariantIds.includes(variantId)) {
      continue;
    }

    const existing = reviewActivityByVariantId.get(variantId) ?? {
      requestedAt: null,
      requestedBy: null,
      approvedAt: null,
      approvedBy: null,
    };
    const actorLabel = row.actorDisplayName?.trim() || row.actorEmail || "A teammate";

    if (row.eventType === "content_review_requested" && existing.requestedAt === null) {
      existing.requestedAt = row.createdAt;
      existing.requestedBy = actorLabel;
    }

    if (row.eventType === "content_review_approved" && existing.approvedAt === null) {
      existing.approvedAt = row.createdAt;
      existing.approvedBy = actorLabel;
    }

    reviewActivityByVariantId.set(variantId, existing);
  }

  const feedback = getSingleParam(resolvedSearchParams, "feedback");
  const message = getSingleParam(resolvedSearchParams, "message");
  const activeForm = getSingleParam(resolvedSearchParams, "form");
  const focusPlatform = getSingleParam(resolvedSearchParams, "platform") as EditorPlatform | undefined;
  const baseStatus = contentItem.archivedAt ? "archived" : contentItem.stage;
  const selectedPlatform = EDITOR_PLATFORMS.includes(focusPlatform ?? "x")
    ? (focusPlatform as EditorPlatform | undefined)
    : undefined;
  const activePlatform =
    selectedPlatform ?? EDITOR_PLATFORMS.find((platform) => variantsByPlatform.has(platform)) ?? "x";
  const activePlatformLabel = getPlatformLabel(activePlatform);
  const activeVariant = variantsByPlatform.get(activePlatform) ?? null;
  const activeReviewActivity =
    activeVariant ? reviewActivityByVariantId.get(activeVariant.id) ?? null : null;
  const availableAccounts = connectedAccountRows.filter(
    (account) => account.platform === activePlatform && account.status === "active",
  );
  const unavailableAccountCount = connectedAccountRows.filter(
    (account) => account.platform === activePlatform && account.status !== "active",
  ).length;
  const youtubePlaylistOptionsByAccountId = new Map<number, YouTubePlaylistLoadState>();
  const activeVariantPublications = activeVariant
    ? (publicationsByVariantId.get(activeVariant.id) ?? [])
    : [];
  const showVariantError =
    feedback === "error" && activeForm === "variant" && focusPlatform === activePlatform;
  const showScheduleError =
    feedback === "error" && activeForm === "schedule" && focusPlatform === activePlatform;
  const showScheduleAllError = feedback === "error" && activeForm === "scheduleAll";
  const showMediaMessage = activeForm === "media" && (!focusPlatform || focusPlatform === activePlatform);
  const selectedConnectedAccountIds = activeVariant
    ? (preferredConnectedAccountIdsByVariantId.get(activeVariant.id) ?? [])
    : [];
  const effectiveSelectedConnectedAccountIds =
    selectedConnectedAccountIds.length > 0
      ? selectedConnectedAccountIds
      : availableAccounts.length === 1
        ? [availableAccounts[0].id]
        : [];
  const activeYouTubePlaylistSelection = getYouTubePlaylistSelection(activeVariant?.settings);
  const activeAccountCount = effectiveSelectedConnectedAccountIds.length;
  const activeVariantMedia = activeVariant ? (mediaByVariantId.get(activeVariant.id) ?? []) : [];
  const activeMediaMode = (activeVariant?.mediaMode ?? "inherit") as VariantMediaMode;
  const activeEffectiveMedia =
    activeMediaMode === "none"
      ? []
      : activeMediaMode === "custom"
        ? activeVariantMedia
        : contentMediaRows;
  const activeVariantMediaCount = activeEffectiveMedia.length;

  if (activePlatform === "youtube" && availableAccounts.length > 0) {
    const youtubeAccountRows = await db
      .select({
        connectedAccountId: connectedAccounts.id,
        accessToken: providerAuthorizations.accessToken,
        refreshToken: providerAuthorizations.refreshToken,
        tokenExpiresAt: providerAuthorizations.tokenExpiresAt,
        authorizationId: providerAuthorizations.id,
        scopes: providerAuthorizations.scopes,
      })
      .from(connectedAccounts)
      .innerJoin(
        providerAuthorizations,
        eq(providerAuthorizations.id, connectedAccounts.providerAuthorizationId),
      )
      .where(inArray(connectedAccounts.id, availableAccounts.map((account) => account.id)));

    const playlistEntries = await Promise.all(
      youtubeAccountRows.map(async (accountRow) => {
        const scopes = Array.isArray(accountRow.scopes)
          ? accountRow.scopes.filter((scope): scope is string => typeof scope === "string")
          : [];

        if (!hasYouTubePlaylistWriteScope(scopes)) {
          return [
            accountRow.connectedAccountId,
            {
              options: [],
              error: getYouTubePlaylistReconnectMessage(),
            },
          ] as const;
        }

        try {
          const options = await listYouTubePlaylists({
            authorizationId: accountRow.authorizationId,
            connectedAccountId: accountRow.connectedAccountId,
            accessToken: accountRow.accessToken,
            refreshToken: accountRow.refreshToken,
            tokenExpiresAt: accountRow.tokenExpiresAt,
          });

          return [
            accountRow.connectedAccountId,
            {
              options,
              error: null,
            },
          ] as const;
        } catch (error) {
          return [
            accountRow.connectedAccountId,
            {
              options: [],
              error:
                error instanceof Error
                  ? error.message
                  : "We couldn't load playlists for this YouTube channel right now.",
            },
          ] as const;
        }
      }),
    );

    for (const [connectedAccountId, loadState] of playlistEntries) {
      youtubePlaylistOptionsByAccountId.set(connectedAccountId, loadState);
    }
  }

  const activeEditorValidationIssues = getVariantValidationIssues({
    platform: activePlatform,
    body: activeVariant?.body ?? contentItem.body,
    attachmentCount: activeVariantMediaCount,
    attachmentKinds: activeEffectiveMedia.map((item) => item.kind),
    attachmentMetadata: activeEffectiveMedia.map<VariantValidationAttachment>((item) => ({
      kind: item.kind,
      mimeType: item.mimeType,
      byteSize: item.byteSize,
      width: item.width,
      height: item.height,
      durationSeconds: item.durationSeconds,
      frameRate:
        typeof item.metadata?.frameRate === "number" && Number.isFinite(item.metadata.frameRate)
          ? item.metadata.frameRate
          : null,
    })),
  });
  const activeVariantIssues = activeVariant ? activeEditorValidationIssues : [];
  const availableConnectedAccountIdsByPlatform =
    buildAvailableConnectedAccountIdsByPlatform(connectedAccountRows);

  const xVariant = variantsByPlatform.get("x") ?? null;
  const xVariantMedia = xVariant ? (mediaByVariantId.get(xVariant.id) ?? []) : [];
  const xVariantMediaMode = (xVariant?.mediaMode ?? "inherit") as VariantMediaMode;
  const xEffectiveMedia =
    activePlatform === "x"
      ? activeEffectiveMedia
      : xVariantMediaMode === "none"
        ? []
        : xVariantMediaMode === "custom"
          ? xVariantMedia
          : contentMediaRows;
  const xPlan = buildScheduleAllPlatformPlan({
    platform: "x",
    isActive: activePlatform === "x",
    contentBody: contentItem.body,
    contentAttachmentCount: contentMediaRows.length,
    contentAttachmentKinds: contentMediaRows.map((item) => item.kind),
    contentAttachments: xEffectiveMedia.map<VariantValidationAttachment>((item) => ({
      kind: item.kind,
      mimeType: item.mimeType,
      byteSize: item.byteSize,
      width: item.width,
      height: item.height,
      durationSeconds: item.durationSeconds,
      frameRate:
        typeof item.metadata?.frameRate === "number" && Number.isFinite(item.metadata.frameRate)
          ? item.metadata.frameRate
          : null,
    })),
    availableConnectedAccountIds: availableConnectedAccountIdsByPlatform.get("x") ?? [],
    existingVariant: xVariant
      ? {
          body: xVariant.body,
          status: xVariant.status as "draft" | "ready" | "invalid",
          validationIssues: xVariant.validationIssues ?? [],
          preferredConnectedAccountIds:
            preferredConnectedAccountIdsByVariantId.get(xVariant.id) ?? [],
        }
      : null,
    activeEditor:
      activePlatform === "x"
        ? {
            body: activeVariant?.body ?? contentItem.body,
            validationIssues: activeEditorValidationIssues,
            selectedConnectedAccountIds: effectiveSelectedConnectedAccountIds,
          }
        : null,
  });
  const xLiveQueueConflictLabels =
    xPlan.effectiveConnectedAccountIds.length > 0
      ? Array.from(
          new Set(
            getBlockingXCrossAccountConflicts(
              await db
                .select({
                  connectedAccountId: connectedAccounts.id,
                  accountLabel: connectedAccounts.userLabel,
                  publicationStatus: publications.status,
                })
                .from(publications)
                .innerJoin(connectedAccounts, eq(connectedAccounts.id, publications.connectedAccountId))
                .where(
                  and(
                    eq(connectedAccounts.workspaceId, workspace.id),
                    eq(connectedAccounts.platform, "x"),
                    eq(publications.bodySnapshot, xPlan.bodyToUse),
                    inArray(publications.status, BLOCKING_X_DUPLICATE_PUBLICATION_STATUSES),
                  ),
                ),
              xPlan.effectiveConnectedAccountIds,
            ).map((row) => row.accountLabel),
          ),
        )
      : [];

  const scheduleAllRows = EDITOR_PLATFORMS.map((platform) => {
    const variant = variantsByPlatform.get(platform) ?? null;
    const platformVariantMedia = variant ? (mediaByVariantId.get(variant.id) ?? []) : [];
    const platformVariantMediaMode = (variant?.mediaMode ?? "inherit") as VariantMediaMode;
    const platformEffectiveMedia =
      platform === activePlatform
        ? activeEffectiveMedia
        : platformVariantMediaMode === "none"
          ? []
          : platformVariantMediaMode === "custom"
            ? platformVariantMedia
            : contentMediaRows;
    const plan = buildScheduleAllPlatformPlan({
      platform,
      isActive: platform === activePlatform,
      contentBody: contentItem.body,
      contentAttachmentCount: contentMediaRows.length,
      contentAttachmentKinds: contentMediaRows.map((item) => item.kind),
      contentAttachments: contentMediaRows.map<VariantValidationAttachment>((item) => ({
        kind: item.kind,
        mimeType: item.mimeType,
        byteSize: item.byteSize,
        width: item.width,
        height: item.height,
        durationSeconds: item.durationSeconds,
        frameRate:
          typeof item.metadata?.frameRate === "number" && Number.isFinite(item.metadata.frameRate)
            ? item.metadata.frameRate
            : null,
      })),
      availableConnectedAccountIds:
        availableConnectedAccountIdsByPlatform.get(platform) ?? [],
      existingVariant: variant
        ? {
            body: variant.body,
            status: variant.status as "draft" | "ready" | "invalid",
            validationIssues: variant.validationIssues ?? [],
            preferredConnectedAccountIds:
              preferredConnectedAccountIdsByVariantId.get(variant.id) ?? [],
          }
        : null,
      activeEditor:
        platform === activePlatform
          ? {
              body: activeVariant?.body ?? contentItem.body,
              validationIssues: activeEditorValidationIssues,
              selectedConnectedAccountIds: effectiveSelectedConnectedAccountIds,
            }
          : null,
    });
    const rememberedAccountCount = plan.effectiveConnectedAccountIds.length;
    const ready = plan.ready;
    const reviewState = getVariantReviewState(variant?.settings);
    const approvalSatisfied = !workspace.requireReviewApproval || reviewState === "approved";
    const liveQueueConflictLabels = platform === "x" ? xLiveQueueConflictLabels : [];
    const hasXMultiAccountSafeguardIssue = platform === "x" && rememberedAccountCount > 1;
    const eligiblePublicationCount = getScheduleAllEligiblePublicationCount({
      platform,
      ready,
      approvalSatisfied,
      rememberedAccountCount,
      liveQueueConflictLabels,
    });
    const mediaCapabilitySummary = getMediaCapabilitySummary(
      platform,
      platformEffectiveMedia.length,
      platformEffectiveMedia.map((item) => item.kind),
    );
    const preflightChecks = buildScheduleAllPreflightChecks({
      platform,
      platformLabel: getPlatformLabel(platform),
      validationIssues: plan.validationIssues,
      effectiveAccountCount: rememberedAccountCount,
      eligiblePublicationCount,
      mediaCapabilitySummary,
      approvalSatisfied,
      requireReviewApproval: workspace.requireReviewApproval,
      liveQueueConflictLabels,
    });
    const preflightStatus: "pass" | "fail" = preflightChecks.every((check) => check.passed)
      ? "pass"
      : "fail";

    return {
      platform,
      label: getPlatformLabel(platform),
      hasVariant: plan.hasVariant,
      isActive: platform === activePlatform,
      ready,
      rememberedAccountCount,
      eligiblePublicationCount,
      defaultIncluded:
        platform === activePlatform || eligiblePublicationCount > 0,
      badgeLabel:
        platform === activePlatform
          ? "Live editor"
          : eligiblePublicationCount > 0
            ? plan.usesBaseContentFallback
              ? "Auto-create"
              : `${eligiblePublicationCount} queued`
            : !plan.hasVariant
              ? !plan.ready
                ? "Needs work"
                : workspace.requireReviewApproval
                  ? "Needs approval"
                  : "Needs account"
              : !ready
                ? "Needs work"
                : !approvalSatisfied
                  ? "Needs approval"
                  : liveQueueConflictLabels.length > 0
                    ? "Queued conflict"
                  : hasXMultiAccountSafeguardIssue
                    ? "Needs one account"
                  : "No accounts",
      badgeTone:
        platform === activePlatform
          ? "active"
          : eligiblePublicationCount > 0
            ? "success"
            : "muted",
      summary:
        platform === activePlatform
          ? ready
            ? !approvalSatisfied
              ? "Uses the text and checked accounts below, but this workspace still needs an approved version before bulk scheduling can include this channel."
              : liveQueueConflictLabels.length > 0
                ? `Uses the text below, but this exact X post is already queued through ${liveQueueConflictLabels.join(", ")}.`
              : hasXMultiAccountSafeguardIssue
                ? "Uses the text below, but Bulk Schedule can include only one X account for this version."
              : `Uses the text and checked accounts below. Ready now: ${rememberedAccountCount}.`
            : "Current editor text still needs validation fixes."
          : !plan.hasVariant
          ? !plan.ready
            ? "Will use the base content here, but platform validation still needs fixes first."
            : workspace.requireReviewApproval
              ? "This workspace requires a saved approved version here before bulk scheduling can include this channel."
              : rememberedAccountCount === 0
              ? "Will use the base content here once you choose accounts for this platform."
              : `Will use the base content here and auto-create a ready version for ${rememberedAccountCount} account${
                  rememberedAccountCount === 1 ? "" : "s"
                }.`
          : !ready
              ? "Saved custom version still needs fixes before including it."
              : !approvalSatisfied
                ? "Saved custom version is ready, but this workspace still needs admin approval before including it."
                : liveQueueConflictLabels.length > 0
                  ? `This exact X post is already queued through ${liveQueueConflictLabels.join(", ")}.`
                : hasXMultiAccountSafeguardIssue
                  ? "Choose one X account for this version before including it in Bulk Schedule."
              : rememberedAccountCount === 0
                ? "Choose accounts on that platform first."
                : plan.accountResolution === "single_available"
                  ? `Uses the saved custom version and auto-selects the only connected account.`
                  : `Ready to schedule to ${rememberedAccountCount} account${
                  rememberedAccountCount === 1 ? "" : "s"
                }.`,
      preflightStatus,
      preflightChecks,
    };
  });
  const scheduleAllEligiblePlatformCount = scheduleAllRows.filter(
    (row) => row.eligiblePublicationCount > 0,
  ).length;
  const scheduleAllEligiblePublicationCount = scheduleAllRows.reduce(
    (total, row) => total + row.eligiblePublicationCount,
    0,
  );
  const activeMediaSelectionLimit = getPlatformMediaSelectionLimit(activePlatform);
  const canSelectMoreCustomMedia =
    activeMediaSelectionLimit === null || activeVariantMedia.length < activeMediaSelectionLimit;
  const selectedCustomMediaIds = new Set(activeVariantMedia.map((item) => item.mediaAssetId));
  const activeSelectedAccounts = availableAccounts.filter((account) =>
    effectiveSelectedConnectedAccountIds.includes(account.id),
  );
  const activeMediaSourceLabel =
    activeMediaMode === "none"
      ? activeVariantMedia.length > 0
        ? "Skipping all media for this platform, including any saved custom media selection."
        : "Skipping source media for this platform."
      : activeMediaMode === "custom"
        ? activeVariantMedia.length > 0
          ? "Using a custom media selection for this platform."
          : "Custom media is enabled for this platform, but no platform-specific media is selected yet."
      : contentMediaRows.length > 0
        ? "Using source media from the content item."
        : "No media attached yet.";

  return (
    <main>
      <div className="shell workspace-page">
        <section className="section-header content-detail-header">
          <div className="section-header__copy">
            <h1 className="section-header__title content-detail-header__title">
              {isReadOnly ? "Post details" : "Edit Post"}
            </h1>
          </div>
          <div className="content-detail-summary">
            <span className="content-summary-pill content-summary-pill--subtle">Stage {baseStatus}</span>
            <span className="content-summary-pill content-summary-pill--subtle">Channels {variantsByPlatform.size}</span>
            <span className="content-summary-pill content-summary-pill--subtle">Posts {publicationRows.length}</span>
            <span className="content-summary-pill content-summary-pill--subtle">Active {activePlatformLabel}</span>
          </div>
        </section>

        {message ? (
          <section
            className={`panel feedback-banner ${
              feedback === "error" ? "feedback-banner--error" : "feedback-banner--success"
            }`}
          >
            <p className="feedback-banner__title">
              {feedback === "error" ? "Editor needs attention" : "Editor updated"}
            </p>
            <p className="feedback-banner__copy">{message}</p>
          </section>
        ) : null}

        {isReadOnly ? (
          <section className="panel feedback-banner">
            <p className="feedback-banner__title">Viewer access</p>
            <p className="feedback-banner__copy">
              You can review this post, its channel versions, media, and publishing history, but
              only admins and members can edit content, manage media, archive it, or schedule posts.
            </p>
          </section>
        ) : null}

        <section className="content-detail-shell">
          <div className="content-detail-column content-detail-column--global">
            <article className="product-surface content-sidebar content-sidebar--global">
              <div className="section-header__copy content-sidebar__header">
                <p className="section-header__eyebrow">Main post</p>
                <h2 className="section-header__title content-sidebar__title">Keep the original version strong.</h2>
              </div>
              <p className="section-header__subtitle content-sidebar__copy">
                This is the base version every channel can start from. Keep the main message clean
                here, then make channel-specific changes only when they actually help.
              </p>
              {isReadOnly ? (
                <div className="attempt-panel">
                  <p className="attempt-panel__title">Core content</p>
                  <p className="table__copy" style={{ whiteSpace: "pre-wrap" }}>
                    {contentItem.body}
                  </p>
                </div>
              ) : (
                <BaseContentAutosaveForm
                  contentItemId={contentItem.id}
                  initialBody={contentItem.body}
                  initialNotes={contentItem.notes ?? ""}
                  initialStage={contentItem.stage}
                  manualErrorMessage={message}
                  showManualError={feedback === "error" && activeForm === "content"}
                />
              )}

              <div className="attempt-panel attempt-panel--media-hub">
                <p className="attempt-panel__title">Global source media</p>
                <p className="table__subcopy">
                  {isReadOnly
                    ? "This post’s shared media lives here for review."
                    : "Upload media here once. Every channel can use it by default, override it, or skip it later."}
                </p>
                {!isReadOnly ? <ContentMediaDropzone contentItemId={contentItem.id} /> : null}
                {showMediaMessage && message && feedback === "error" ? (
                  <p
                    className="form-feedback form-feedback--error"
                  >
                    {message}
                  </p>
                ) : null}
                {contentMediaRows.length > 0 ? (
                  <div className="content-media-list">
                    <p className="content-media-list__summary">Attached media</p>
                    {contentMediaRows.map((item, index) => (
                      <div className="content-media-item" key={item.mediaAssetId}>
                        {renderCompactMediaThumbnail({
                          kind: item.kind,
                          mediaAssetId: item.mediaAssetId,
                          originalFilename: item.originalFilename,
                          sortOrder: item.sortOrder,
                          storageKey: item.storageKey,
                        })}
                        <div className="content-media-item__copy">
                          <p
                            className="content-media-item__title"
                            title={item.originalFilename ?? item.storageKey}
                          >
                            {getMediaCardLabel(item.originalFilename, item.storageKey)}
                          </p>
                          <p className="content-media-item__meta">
                            {item.mimeType} · Source #{item.sortOrder + 1}
                          </p>
                        </div>
                        {!isReadOnly ? (
                          <div className="content-media-item__actions">
                            <form action={removeContentImage}>
                              <input name="contentItemId" type="hidden" value={contentItem.id} />
                              <input name="mediaAssetId" type="hidden" value={item.mediaAssetId} />
                              <button
                                aria-label="Remove media"
                                className="content-media-item__icon-button content-media-item__icon-button--danger"
                                type="submit"
                              >
                                <svg fill="none" viewBox="0 0 16 16">
                                  <path
                                    d="M6.5 2.75H9.5M3.75 4.5H12.25M5 4.5L5.5 12.25C5.54 12.84 6.03 13.3 6.63 13.3H9.37C9.97 13.3 10.46 12.84 10.5 12.25L11 4.5M6.5 7V10.5M9.5 7V10.5"
                                    stroke="currentColor"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth="1.4"
                                  />
                                </svg>
                              </button>
                            </form>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="empty-state empty-state--subtle">
                    <p className="table__copy">No media added to this post yet.</p>
                  </div>
                )}
              </div>

              <div className="content-sidebar__meta">
                <p className="content-sidebar__meta-row">
                  <span>Created: {formatDate(contentItem.createdAt)}</span>
                  <span>Updated: {formatDate(contentItem.updatedAt)}</span>
                </p>
                {contentItem.archivedAt ? (
                  <p className="content-sidebar__meta-row content-sidebar__meta-row--single">
                    <span>Archived: {formatDate(contentItem.archivedAt)}</span>
                  </p>
                ) : null}
              </div>
            </article>
          </div>

          <div className="content-detail-column content-detail-column--platform">
            <article className="product-surface content-workbench content-workbench--primary">
              <div className="section-header content-workbench__header">
                <div className="section-header__copy">
                  <p className="section-header__eyebrow">Current channel</p>
                  <h2 className="section-header__title content-workbench__title">
                    {isReadOnly ? `Review the ${activePlatformLabel} version.` : `Edit the ${activePlatformLabel} version.`}
                  </h2>
                  <p className="section-header__subtitle content-workbench__copy">
                    {isReadOnly
                      ? `Review the wording, media, account choices, and publishing history for ${activePlatformLabel} without changing the saved post.`
                      : `Keep the active channel in focus here. Change the wording, account choice, and scheduling for ${activePlatformLabel} without losing the main post underneath it.`}
                  </p>
                  <p className="table__subcopy">
                    {workspace.requireReviewApproval
                      ? "Approval is required in this workspace, so this channel version needs admin signoff before it can be scheduled."
                      : "Approval is optional in this workspace, so any ready channel version can be scheduled even if the team still uses review states."}
                  </p>
                </div>
                <div className="content-workbench__stats content-workbench__stats--compact">
                  <span className="content-summary-pill">{activePlatformLabel}</span>
                  <span className="content-summary-pill">
                    {activeVariant ? "Saved version" : "Using main post"}
                  </span>
                  <span className="content-summary-pill">
                    Accounts {availableAccounts.length}
                  </span>
                  <span className="content-summary-pill">
                    History {activeVariantPublications.length}
                  </span>
                </div>
              </div>
              {isReadOnly ? (
                <div className="attempt-panel">
                  <p className="attempt-panel__title">
                    {activeVariant ? "Saved channel version" : "Using the main post"}
                  </p>
                  {activeVariant?.title ? (
                    <p className="table__subcopy">{activeVariant.title}</p>
                  ) : null}
                  <p className="table__copy" style={{ whiteSpace: "pre-wrap" }}>
                    {activeVariant?.body ?? contentItem.body}
                  </p>
                  <p className="table__subcopy">
                    Accounts:{" "}
                    {activeSelectedAccounts.length > 0
                      ? activeSelectedAccounts
                          .map((account) => account.accountLabel)
                          .join(", ")
                      : availableAccounts.length === 0
                        ? "No connected accounts available"
                        : "No preferred accounts selected"}
                  </p>
                </div>
              ) : (
                <PlatformEditorAutosaveForm
                  key={`${contentItem.id}-${activePlatform}`}
                  activePlatform={activePlatform}
                  activePlatformLabel={activePlatformLabel}
                  activeVariantId={activeVariant?.id ?? null}
                  availableAccounts={availableAccounts}
                  contentItemId={contentItem.id}
                  initialTitle={activeVariant?.title ?? ""}
                  initialBody={activeVariant?.body ?? contentItem.body}
                  initialReviewState={getVariantReviewState(activeVariant?.settings)}
                  initialSelectedConnectedAccountIds={effectiveSelectedConnectedAccountIds}
                  initialTikTokPhotoMusicMode={
                    isTikTokPhotoAutoAddMusicEnabled(activeVariant?.settings)
                      ? "recommended"
                      : "none"
                  }
                  initialYouTubePrivacyStatus={getYouTubePrivacyStatus(activeVariant?.settings)}
                  initialYouTubePlaylistId={activeYouTubePlaylistSelection?.playlistId ?? ""}
                  initialYouTubePlaylistConnectedAccountId={
                    activeYouTubePlaylistSelection?.connectedAccountId ?? null
                  }
                  workspaceName={workspaceName}
                  platformOptions={EDITOR_PLATFORMS.map((platform) => ({
                    platform,
                    label: getPlatformLabel(platform),
                  }))}
                  youtubePlaylistLoadStates={Object.fromEntries(youtubePlaylistOptionsByAccountId)}
                  scheduleAllEligiblePlatformCount={scheduleAllEligiblePlatformCount}
                  scheduleAllEligiblePublicationCount={scheduleAllEligiblePublicationCount}
                  scheduleAllErrorMessage={message}
                  scheduleAllRows={scheduleAllRows}
                  scheduleErrorMessage={message}
                  showScheduleAllError={showScheduleAllError}
                  showScheduleError={showScheduleError}
                  showVariantError={showVariantError}
                  variantErrorMessage={message}
                  canApprove={workspace.role === "owner"}
                  requireReviewApproval={workspace.requireReviewApproval}
                  unavailableAccountCount={unavailableAccountCount}
                />
              )}

              <div className="content-workbench__support content-support-stack">
              <div className="metadata-grid content-detail-meta">
                <p className="table__subcopy">
                  Version updated:{" "}
                  {activeVariant ? formatDate(activeVariant.updatedAt) : "Not created yet"}
                </p>
                <p className="table__subcopy">
                  Publications:{" "}
                  {activeVariant ? (variantPublicationCounts.get(activeVariant.id) ?? 0) : 0}
                </p>
                <p className="table__subcopy">Available accounts: {availableAccounts.length}</p>
                <p className="table__subcopy">
                  Workflow:{" "}
                  {getVariantReviewState(activeVariant?.settings) === "approved"
                    ? "Approved"
                    : getVariantReviewState(activeVariant?.settings) === "ready_for_review"
                      ? "Ready for review"
                      : "Draft"}
                </p>
                <p className="table__subcopy">
                  Review requested:{" "}
                  {formatReviewAttribution({
                    actor: activeReviewActivity?.requestedBy ?? null,
                    createdAt: activeReviewActivity?.requestedAt ?? null,
                    fallback: "Not sent yet",
                  })}
                </p>
                <p className="table__subcopy">
                  Approved by:{" "}
                  {formatReviewAttribution({
                    actor: activeReviewActivity?.approvedBy ?? null,
                    createdAt: activeReviewActivity?.approvedAt ?? null,
                    fallback: "Not approved yet",
                  })}
                </p>
              </div>

              <section className="content-workbench__section">
                <p className="editor-section-title">Media for this channel</p>
                <p className="content-workbench__section-copy">{activeMediaSourceLabel}</p>
                {!isReadOnly ? (
                  <div className="media-mode-switch">
                    <form action={setVariantMediaMode}>
                      <input name="contentItemId" type="hidden" value={contentItem.id} />
                      <input name="platform" type="hidden" value={activePlatform} />
                      <input name="mediaMode" type="hidden" value="inherit" />
                      <button
                        className="button--ghost media-mode-switch__button"
                        disabled={activeMediaMode === "inherit"}
                        type="submit"
                      >
                        Use global media
                      </button>
                    </form>
                    <form action={setVariantMediaMode}>
                      <input name="contentItemId" type="hidden" value={contentItem.id} />
                      <input name="platform" type="hidden" value={activePlatform} />
                      <input name="mediaMode" type="hidden" value="custom" />
                      <button
                        className="button--ghost media-mode-switch__button"
                        disabled={activeMediaMode === "custom"}
                        type="submit"
                      >
                        Use custom media
                      </button>
                    </form>
                    <form action={setVariantMediaMode}>
                      <input name="contentItemId" type="hidden" value={contentItem.id} />
                      <input name="platform" type="hidden" value={activePlatform} />
                      <input name="mediaMode" type="hidden" value="none" />
                      <button
                        className="button--ghost media-mode-switch__button"
                        disabled={activeMediaMode === "none"}
                        type="submit"
                      >
                        Skip source media
                      </button>
                    </form>
                  </div>
                ) : null}
                {activeMediaMode === "custom" ? (
                  <div className="list-stack">
                    <div className="attempt-panel">
                      <p className="attempt-panel__title">Available source media</p>
                      <p className="table__subcopy">
                        {isReadOnly
                          ? `These are the shared media options available to ${activePlatformLabel}.`
                          : `Select media from the main post to use on ${activePlatformLabel}.`}
                      </p>
                      {activeMediaSelectionLimit !== null ? (
                        <p className="table__subcopy">
                          {activePlatform === "linkedin"
                            ? "LinkedIn can keep either one selected MP4 video or up to 20 selected images here right now."
                            : activePlatform === "x"
                              ? "X can keep either one selected MP4 video or up to 4 selected images here right now."
                              : `${activePlatformLabel} can keep up to ${activeMediaSelectionLimit} selected images here right now.`}
                        </p>
                      ) : null}
                      {contentMediaRows.length > 0 ? (
                        <div className="content-media-list">
                          {contentMediaRows.map((item) => (
                            <div className="content-media-item" key={`source-${item.mediaAssetId}`}>
                              {renderCompactMediaThumbnail({
                                kind: item.kind,
                                mediaAssetId: item.mediaAssetId,
                                originalFilename: item.originalFilename,
                                sortOrder: item.sortOrder,
                                storageKey: item.storageKey,
                              })}
                              <div className="content-media-item__copy">
                                <p
                                  className="content-media-item__title"
                                  title={item.originalFilename ?? item.storageKey}
                                >
                                  {getMediaCardLabel(item.originalFilename, item.storageKey)}
                                </p>
                                <p className="content-media-item__meta">
                                  {item.mimeType} · Source media #{item.sortOrder + 1}
                                </p>
                              </div>
                              <div className="content-media-item__actions">
                                {!isReadOnly ? (
                                  <form action={addSourceImageToVariantSelection}>
                                    <input name="contentItemId" type="hidden" value={contentItem.id} />
                                    <input name="platform" type="hidden" value={activePlatform} />
                                    <input name="mediaAssetId" type="hidden" value={item.mediaAssetId} />
                                    {selectedCustomMediaIds.has(item.mediaAssetId) ? (
                                      <div
                                        aria-label="Already selected"
                                        className="content-media-item__status-icon"
                                        role="img"
                                      >
                                        <svg fill="none" viewBox="0 0 16 16">
                                          <path
                                            d="M3.75 8.5L6.75 11.5L12.25 5.5"
                                            stroke="currentColor"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            strokeWidth="1.6"
                                          />
                                        </svg>
                                      </div>
                                    ) : (
                                      <button
                                        aria-label={
                                          canSelectMoreCustomMedia ? "Add to selection" : "Selection full"
                                        }
                                        className="content-media-item__icon-button"
                                        disabled={!canSelectMoreCustomMedia}
                                        type="submit"
                                      >
                                        <svg fill="none" viewBox="0 0 16 16">
                                          <path
                                            d="M8 3.25V12.75M3.25 8H12.75"
                                            stroke="currentColor"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            strokeWidth="1.5"
                                          />
                                        </svg>
                                      </button>
                                    )}
                                  </form>
                                ) : selectedCustomMediaIds.has(item.mediaAssetId) ? (
                                  <div
                                    aria-label="Included in custom selection"
                                    className="content-media-item__status-icon"
                                    role="img"
                                  >
                                    <svg fill="none" viewBox="0 0 16 16">
                                      <path
                                        d="M3.75 8.5L6.75 11.5L12.25 5.5"
                                        stroke="currentColor"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        strokeWidth="1.6"
                                      />
                                    </svg>
                                  </div>
                                ) : null}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="empty-state empty-state--subtle">
                          <p className="table__copy">
                            Add media to the main post first, then you can choose what {activePlatformLabel} should use.
                          </p>
                        </div>
                      )}
                    </div>

                    <div className="attempt-panel">
                      <p className="attempt-panel__title">Custom selection</p>
                      <p className="table__subcopy">
                        Arrange your {activePlatformLabel}-specific media order.
                      </p>
                      {activeVariantMedia.length > 0 ? (
                        <div className="content-media-list">
                          {activeVariantMedia.map((item, index) => (
                            <div className="content-media-item" key={`custom-${item.mediaAssetId}`}>
                              {renderCompactMediaThumbnail({
                                kind: item.kind,
                                mediaAssetId: item.mediaAssetId,
                                originalFilename: item.originalFilename,
                                sortOrder: item.sortOrder,
                                storageKey: item.storageKey,
                              })}
                              <div className="content-media-item__copy">
                                <p
                                  className="content-media-item__title"
                                  title={item.originalFilename ?? item.storageKey}
                                >
                                  {getMediaCardLabel(item.originalFilename, item.storageKey)}
                                </p>
                                <p className="content-media-item__meta">
                                  {item.mimeType} · Custom media #{index + 1}
                                </p>
                              </div>
                              <div className="content-media-item__actions">
                                {!isReadOnly ? (
                                  <>
                                    <form action={moveVariantImage}>
                                      <input name="contentItemId" type="hidden" value={contentItem.id} />
                                      <input name="platform" type="hidden" value={activePlatform} />
                                      <input name="mediaAssetId" type="hidden" value={item.mediaAssetId} />
                                      <input name="direction" type="hidden" value="up" />
                                      <button
                                        aria-label="Move media up"
                                        className="content-media-item__icon-button"
                                        disabled={index === 0}
                                        type="submit"
                                      >
                                        <svg fill="none" viewBox="0 0 16 16">
                                          <path
                                            d="M8 3.5L11.5 7M8 3.5L4.5 7M8 3.5V12.5"
                                            stroke="currentColor"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            strokeWidth="1.5"
                                          />
                                        </svg>
                                      </button>
                                    </form>
                                    <form action={moveVariantImage}>
                                      <input name="contentItemId" type="hidden" value={contentItem.id} />
                                      <input name="platform" type="hidden" value={activePlatform} />
                                      <input name="mediaAssetId" type="hidden" value={item.mediaAssetId} />
                                      <input name="direction" type="hidden" value="down" />
                                      <button
                                        aria-label="Move media down"
                                        className="content-media-item__icon-button"
                                        disabled={index === activeVariantMedia.length - 1}
                                        type="submit"
                                      >
                                        <svg fill="none" viewBox="0 0 16 16">
                                          <path
                                            d="M8 12.5L11.5 9M8 12.5L4.5 9M8 12.5V3.5"
                                            stroke="currentColor"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            strokeWidth="1.5"
                                          />
                                        </svg>
                                      </button>
                                    </form>
                                    <form action={removeVariantImage}>
                                      <input name="contentItemId" type="hidden" value={contentItem.id} />
                                      <input name="platform" type="hidden" value={activePlatform} />
                                      <input name="mediaAssetId" type="hidden" value={item.mediaAssetId} />
                                      <button
                                        aria-label="Remove media"
                                        className="content-media-item__icon-button content-media-item__icon-button--danger"
                                        type="submit"
                                      >
                                        <svg fill="none" viewBox="0 0 16 16">
                                          <path
                                            d="M6.5 2.75H9.5M3.75 4.5H12.25M5 4.5L5.5 12.25C5.54 12.84 6.03 13.3 6.63 13.3H9.37C9.97 13.3 10.46 12.84 10.5 12.25L11 4.5M6.5 7V10.5M9.5 7V10.5"
                                            stroke="currentColor"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            strokeWidth="1.4"
                                          />
                                        </svg>
                                      </button>
                                    </form>
                                  </>
                                ) : null}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="empty-state empty-state--subtle">
                          <p className="table__copy">
                            No custom media selected for {activePlatformLabel} yet.
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                ) : activeEffectiveMedia.length > 0 ? (
                  <div className="content-media-list">
                    {activeEffectiveMedia.map((item) => (
                      <div className="content-media-item" key={item.mediaAssetId}>
                        {renderCompactMediaThumbnail({
                          kind: item.kind,
                          mediaAssetId: item.mediaAssetId,
                          originalFilename: item.originalFilename,
                          sortOrder: item.sortOrder,
                          storageKey: item.storageKey,
                        })}
                        <div className="content-media-item__copy">
                          <p
                            className="content-media-item__title"
                            title={item.originalFilename ?? item.storageKey}
                          >
                            {getMediaCardLabel(item.originalFilename, item.storageKey)}
                          </p>
                          <p className="content-media-item__meta">
                            {item.mimeType} · {activeVariantMedia.length > 0 ? "Platform override" : "Source media"} #{item.sortOrder + 1}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="empty-state empty-state--subtle">
                    <p className="table__copy">
                      {activeMediaMode === "none"
                        ? `${activePlatformLabel} is set to skip media right now.`
                        : `No media added to this post yet, so ${activePlatformLabel} is text-only right now.`}
                    </p>
                  </div>
                )}
              </section>

              {activeVariantIssues.length > 0 ? (
                <div className="attempt-panel">
                  <p className="attempt-panel__title">Validation issues</p>
                  <div className="issue-list">
                    {activeVariantIssues.map((issue) => (
                      <p className="attempt-panel__error" key={issue}>
                        {issue}
                      </p>
                    ))}
                  </div>
                </div>
              ) : null}

              {activeVariantPublications.length > 0 ? (
                <div className="list-stack">
                  {activeVariantPublications.map((publication) => (
                    <div className="attempt-panel" key={publication.id}>
                      <p className="attempt-panel__title">
                        {publication.connectedAccountLabel} · {publication.status}
                      </p>
                      <p className="table__subcopy">
                        Scheduled: {formatDate(publication.scheduledFor)}
                      </p>
                      <p className="table__subcopy">
                        Published: {formatDate(publication.publishedAt)}
                      </p>
                      {publication.lastErrorMessage ? (
                        <p className="attempt-panel__error">{publication.lastErrorMessage}</p>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : activeVariant ? (
                <div className="empty-state empty-state--subtle">
                  <p className="table__copy">
                    {isReadOnly
                      ? `Nothing scheduled for ${activePlatformLabel} yet.`
                      : `Nothing scheduled for ${activePlatformLabel} yet. Save the version when it looks right, then schedule it from this channel panel.`}
                  </p>
                </div>
              ) : null}
            </div>
            </article>
          </div>
        </section>

        <section className="content-sticky-actions" aria-label="Post actions">
          <div className="content-sticky-actions__frame">
            <div className="content-sticky-actions__side">
              {!isReadOnly ? (
                <form action={setContentItemArchiveState}>
                  <input name="contentItemId" type="hidden" value={contentItem.id} />
                  <input
                    name="archiveState"
                    type="hidden"
                    value={contentItem.archivedAt ? "restore" : "archive"}
                  />
                  <button className="button--ghost" type="submit">
                    {contentItem.archivedAt ? "Restore" : "Archive"}
                  </button>
                </form>
              ) : null}
              <Link className="content-sticky-actions__link" href={contentItem.stage === "idea" ? "/ideas" : "/content"}>
                Back to {contentItem.stage === "idea" ? "Ideas" : "Content"}
              </Link>
            </div>
            {!isReadOnly ? (
              <div className="content-sticky-actions__side content-sticky-actions__side--primary">
                <button
                  className="button--ghost content-sticky-actions__ghost"
                  form="base-content-form"
                  name="intent"
                  type="submit"
                  value="draft"
                >
                  Save Draft
                </button>
                <button
                  className="button content-sticky-actions__primary"
                  disabled={scheduleAllEligiblePlatformCount === 0}
                  form="platform-editor-form"
                  formAction={scheduleAllPublications}
                  type="submit"
                >
                  Bulk Schedule Ready Channels
                </button>
              </div>
            ) : null}
          </div>
        </section>
      </div>
    </main>
  );
}
