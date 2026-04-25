import Image from "next/image";
import Link from "next/link";
import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import { notFound } from "next/navigation";

import { formatMediaFeedbackFilename } from "@/app/content/feedback-filenames";
import { duplicateContent } from "../actions";
import { BaseContentAutosaveForm } from "./base-content-autosave-form";
import { PlatformEditorAutosaveForm } from "./platform-editor-autosave-form";
import {
  addSourceImageToVariantSelection,
  deleteContentItem,
  moveContentImage,
  moveVariantImage,
  removeContentImage,
  removeVariantImage,
  scheduleAllPublications,
  setContentItemArchiveState,
  setVariantMediaMode,
  uploadContentImage,
} from "./actions";
import {
  getVariantValidationIssues,
  type VariantValidationAttachment,
} from "@/lib/content/variant-validation";
import {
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
import { requireDefaultWorkspace } from "@/lib/db/workspace";
import { backfillMissingMediaMetadata } from "@/lib/media/media-metadata";
import {
  connectedAccounts,
  contentMedia,
  contentItems,
  mediaAssets,
  publications,
  providerAuthorizations,
  variantPreferredAccounts,
  variantMedia,
  variants,
} from "@/lib/db/schema";

export const dynamic = "force-dynamic";

export const EDITOR_PLATFORMS = ["x", "linkedin", "instagram", "facebook", "threads", "tiktok", "youtube"] as const;

type EditorPlatform = (typeof EDITOR_PLATFORMS)[number];
type CloneSourceOption = {
  platform: EditorPlatform;
  label: string;
};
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
  videoMode?: "player" | "placeholder";
}) {
  const sourceUrl = `/api/media/${params.mediaAssetId}`;
  const style = {
    borderRadius: "1rem",
    display: "block",
    height: "160px",
    marginBottom: "0.75rem",
    maxWidth: "100%",
    objectFit: "cover" as const,
    width: "160px",
  };

  if (params.kind === "video") {
    if (params.videoMode === "placeholder") {
      const placeholderCopy = getVideoPlaceholderCopy();

      return (
        <div
          aria-label={params.originalFilename ?? `Video attachment ${params.sortOrder + 1}`}
          className="media-preview media-preview--placeholder"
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
      height={160}
      src={sourceUrl}
      style={style}
      unoptimized
      width={160}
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
  platformLabel: string;
  validationIssues: string[];
  effectiveAccountCount: number;
  eligiblePublicationCount: number;
  mediaCapabilitySummary: string;
}): ScheduleAllPreflightCheck[] {
  const rulesPass = params.validationIssues.length === 0;
  const accountsPass = params.effectiveAccountCount > 0;
  const scopePass = rulesPass && accountsPass && params.eligiblePublicationCount > 0;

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
      label: "Publish scope",
      passed: scopePass,
      detail: scopePass
        ? `Pass. Will schedule ${params.eligiblePublicationCount} publication${params.eligiblePublicationCount === 1 ? "" : "s"} when included.`
        : "Fail. Rules and account readiness must both pass before this platform can be scheduled.",
    },
  ];
}

export function getCloneSourceOptions(params: {
  activePlatform: EditorPlatform;
  savedPlatforms: EditorPlatform[];
}): CloneSourceOption[] {
  const savedPlatforms = new Set(params.savedPlatforms);

  return EDITOR_PLATFORMS.filter(
    (platform) => platform !== params.activePlatform && savedPlatforms.has(platform),
  ).map((platform) => ({
    platform,
    label: getPlatformLabel(platform),
  }));
}

export default async function ContentPage({ params, searchParams }: ContentPageProps) {
  const { id } = await params;
  const resolvedSearchParams = (await searchParams) ?? {};
  const contentItemId = Number(id);

  if (!Number.isInteger(contentItemId) || contentItemId <= 0) {
    notFound();
  }

  const workspace = await requireDefaultWorkspace();
  const db = getDb();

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
              ne(connectedAccounts.status, "disconnected"),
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
  const availableAccounts = connectedAccountRows.filter(
    (account) => account.platform === activePlatform && account.status !== "disconnected",
  );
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
  const availableConnectedAccountIdsByPlatform = new Map<EditorPlatform, number[]>();

  for (const account of connectedAccountRows) {
    if (!EDITOR_PLATFORMS.includes(account.platform as EditorPlatform)) {
      continue;
    }

    if (account.status === "disconnected") {
      continue;
    }

    const platform = account.platform as EditorPlatform;
    const existing = availableConnectedAccountIdsByPlatform.get(platform) ?? [];
    existing.push(account.id);
    availableConnectedAccountIdsByPlatform.set(platform, existing);
  }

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
    const eligiblePublicationCount = ready ? rememberedAccountCount : 0;
    const mediaCapabilitySummary = getMediaCapabilitySummary(
      platform,
      platformEffectiveMedia.length,
      platformEffectiveMedia.map((item) => item.kind),
    );
    const preflightChecks = buildScheduleAllPreflightChecks({
      platformLabel: getPlatformLabel(platform),
      validationIssues: plan.validationIssues,
      effectiveAccountCount: rememberedAccountCount,
      eligiblePublicationCount,
      mediaCapabilitySummary,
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
                : "Needs account"
              : !ready
                ? "Needs work"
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
            ? `Uses the text and checked accounts below. Ready now: ${rememberedAccountCount}.`
            : "Current editor text still needs validation fixes."
          : !plan.hasVariant
          ? !plan.ready
            ? "Will use the base content here, but platform validation still needs fixes first."
            : rememberedAccountCount === 0
              ? "Will use the base content here once you choose accounts for this platform."
              : `Will use the base content here and auto-create a ready version for ${rememberedAccountCount} account${
                  rememberedAccountCount === 1 ? "" : "s"
                }.`
          : !ready
              ? "Saved custom version still needs fixes before including it."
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
  const cloneSourceOptions = getCloneSourceOptions({
    activePlatform,
    savedPlatforms: Array.from(variantsByPlatform.keys()),
  });
  const activeMediaCapabilitySummary = getMediaCapabilitySummary(
    activePlatform,
    activeEffectiveMedia.length,
    activeEffectiveMedia.map((item) => item.kind),
  );
  const activeMediaSelectionLimit = getPlatformMediaSelectionLimit(activePlatform);
  const canSelectMoreCustomMedia =
    activeMediaSelectionLimit === null || activeVariantMedia.length < activeMediaSelectionLimit;
  const selectedCustomMediaIds = new Set(activeVariantMedia.map((item) => item.mediaAssetId));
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
            <h1 className="section-header__title content-detail-header__title">Edit Post</h1>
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
              <BaseContentAutosaveForm
                contentItemId={contentItem.id}
                initialBody={contentItem.body}
                initialNotes={contentItem.notes ?? ""}
                initialStage={contentItem.stage}
                manualErrorMessage={message}
                showManualError={feedback === "error" && activeForm === "content"}
              />

              <div className="attempt-panel attempt-panel--media-hub">
                <p className="attempt-panel__title">Global source media</p>
                <p className="table__subcopy">
                  Upload media here once. Every channel can use it by default, override it, or skip it later.
                </p>
                <form action={uploadContentImage} className="form-stack">
                  <input name="contentItemId" type="hidden" value={contentItem.id} />
                  <label className="media-dropzone field">
                    <span aria-hidden="true" className="media-dropzone__icon">
                      <svg fill="none" viewBox="0 0 24 24">
                        <path
                          d="M7.5 16.5L10.5 13.5L13 16L16.5 12.5L19.5 15.5M8 20H16C18.21 20 20 18.21 20 16V8C20 5.79 18.21 4 16 4H8C5.79 4 4 5.79 4 8V16C4 18.21 5.79 20 8 20ZM9 9.5C9 10.33 8.33 11 7.5 11C6.67 11 6 10.33 6 9.5C6 8.67 6.67 8 7.5 8C8.33 8 9 8.67 9 9.5Z"
                          stroke="currentColor"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="1.5"
                        />
                      </svg>
                    </span>
                    <span className="media-dropzone__title">Click or drag media here</span>
                    <span className="media-dropzone__copy">
                      PNG, JPG, WEBP, MP4, MOV, and WEBM source files are supported.
                    </span>
                    <input
                      accept="image/*,video/mp4,video/quicktime,video/webm"
                      className="media-dropzone__input"
                      name="image"
                      type="file"
                    />
                  </label>
                  <div className="action-row">
                    <button className="button--ghost" type="submit">
                      Upload source media
                    </button>
                  </div>
                </form>
                {showMediaMessage && message ? (
                  <p
                    className={`form-feedback ${
                      feedback === "error" ? "form-feedback--error" : "form-feedback--success"
                    }`}
                  >
                    {message}
                  </p>
                ) : null}
                {contentMediaRows.length > 0 ? (
                  <div className="list-stack">
                    {contentMediaRows.map((item, index) => (
                      <div className="attempt-panel" key={item.mediaAssetId}>
                        {renderMediaPreview({
                          mediaAssetId: item.mediaAssetId,
                          kind: item.kind,
                          originalFilename: item.originalFilename,
                          sortOrder: item.sortOrder,
                        })}
                        <p
                          className="attempt-panel__title attempt-panel__title--media"
                          title={item.originalFilename ?? item.storageKey}
                        >
                          {getMediaCardLabel(item.originalFilename, item.storageKey)}
                        </p>
                        <p className="table__subcopy">
                          {item.mimeType} · Source #{item.sortOrder + 1}
                        </p>
                        <div className="action-row">
                          <form action={moveContentImage}>
                            <input name="contentItemId" type="hidden" value={contentItem.id} />
                            <input name="mediaAssetId" type="hidden" value={item.mediaAssetId} />
                            <input name="direction" type="hidden" value="up" />
                            <button className="button--ghost" disabled={index === 0} type="submit">
                              Move up
                            </button>
                          </form>
                          <form action={moveContentImage}>
                            <input name="contentItemId" type="hidden" value={contentItem.id} />
                            <input name="mediaAssetId" type="hidden" value={item.mediaAssetId} />
                            <input name="direction" type="hidden" value="down" />
                            <button
                              className="button--ghost"
                              disabled={index === contentMediaRows.length - 1}
                              type="submit"
                            >
                              Move down
                            </button>
                          </form>
                          <form action={removeContentImage}>
                            <input name="contentItemId" type="hidden" value={contentItem.id} />
                            <input name="mediaAssetId" type="hidden" value={item.mediaAssetId} />
                            <button className="button--ghost" type="submit">
                              Remove
                            </button>
                          </form>
                        </div>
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

              <div className="content-detail-utilities">
                <form action={duplicateContent}>
                  <input name="contentId" type="hidden" value={contentItem.id} />
                  <button className="button--ghost" type="submit">
                    Duplicate content
                  </button>
                </form>
                <Link className="button--ghost" href={contentItem.stage === "idea" ? "/ideas" : "/content"}>
                  Back to {contentItem.stage === "idea" ? "Ideas" : "Content"}
                </Link>
              </div>

              <details className="editor-panel compact-form" id="content-delete-panel">
                <summary className="editor-panel__summary">Delete content</summary>
                <form action={deleteContentItem} className="form-stack compact-form">
                  <input name="contentItemId" type="hidden" value={contentItem.id} />
                  <p className="table__subcopy">
                    Delete is permanent. If this content already has publishing history, the app will block delete and ask you to archive it instead.
                  </p>
                  <div className="action-row">
                    <button className="button--ghost" type="submit">
                      Confirm delete
                    </button>
                  </div>
                </form>
              </details>
            </article>
          </div>

          <div className="content-detail-column content-detail-column--platform">
            <article className="product-surface content-workbench content-workbench--primary">
              <div className="section-header content-workbench__header">
                <div className="section-header__copy">
                  <p className="section-header__eyebrow">Current channel</p>
                  <h2 className="section-header__title content-workbench__title">Edit the {activePlatformLabel} version.</h2>
                  <p className="section-header__subtitle content-workbench__copy">
                    Keep the active channel in focus here. Change the wording, account choice, and
                    scheduling for {activePlatformLabel} without losing the main post underneath it.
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
              <PlatformEditorAutosaveForm
                key={`${contentItem.id}-${activePlatform}`}
                activePlatform={activePlatform}
                activePlatformLabel={activePlatformLabel}
                activeVariantId={activeVariant?.id ?? null}
                availableAccounts={availableAccounts}
                cloneSourceOptions={cloneSourceOptions}
                contentItemId={contentItem.id}
                initialTitle={activeVariant?.title ?? ""}
                initialBody={activeVariant?.body ?? contentItem.body}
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
              />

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
              </div>

              <div className="attempt-panel attempt-panel--media-hub">
                <p className="attempt-panel__title">Media for this channel</p>
                <p className="table__subcopy">
                  Start with the media from the main post, then decide whether this
                  channel should use it, skip it, or choose a custom selection.
                </p>
                <p className="table__subcopy">{activeMediaSourceLabel}</p>
                <p className="table__subcopy">{activeMediaCapabilitySummary}</p>
                <div className="media-mode-switch">
                  <form action={setVariantMediaMode}>
                    <input name="contentItemId" type="hidden" value={contentItem.id} />
                    <input name="platform" type="hidden" value={activePlatform} />
                    <input name="mediaMode" type="hidden" value="inherit" />
                    <button
                      className="button--ghost"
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
                      className="button--ghost"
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
                      className="button--ghost"
                      disabled={activeMediaMode === "none"}
                      type="submit"
                    >
                      Skip source media
                    </button>
                  </form>
                </div>
                {activeMediaMode === "custom" ? (
                  <div className="list-stack">
                    <div className="attempt-panel">
                      <p className="attempt-panel__title">Available source media</p>
                      <p className="table__subcopy">
                        Choose which of the main post's media should appear on {activePlatformLabel}. This does not upload the file again.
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
                        <div className="list-stack">
                          {contentMediaRows.map((item) => (
                            <div className="attempt-panel" key={`source-${item.mediaAssetId}`}>
                              {renderMediaPreview({
                                mediaAssetId: item.mediaAssetId,
                                kind: item.kind,
                                originalFilename: item.originalFilename,
                                sortOrder: item.sortOrder,
                                videoMode: "placeholder",
                              })}
                              <p
                                className="attempt-panel__title attempt-panel__title--media"
                                title={item.originalFilename ?? item.storageKey}
                              >
                                {getMediaCardLabel(item.originalFilename, item.storageKey)}
                              </p>
                              <p className="table__subcopy">
                                {item.mimeType} · Source #{item.sortOrder + 1}
                              </p>
                              <div className="action-row">
                                <form action={addSourceImageToVariantSelection}>
                                  <input name="contentItemId" type="hidden" value={contentItem.id} />
                                  <input name="platform" type="hidden" value={activePlatform} />
                                  <input name="mediaAssetId" type="hidden" value={item.mediaAssetId} />
                                  <button
                                    className="button--ghost"
                                    disabled={
                                      selectedCustomMediaIds.has(item.mediaAssetId) ||
                                      (!canSelectMoreCustomMedia &&
                                        !selectedCustomMediaIds.has(item.mediaAssetId))
                                    }
                                    type="submit"
                                  >
                                    {selectedCustomMediaIds.has(item.mediaAssetId)
                                      ? "Already selected"
                                      : !canSelectMoreCustomMedia
                                        ? "Selection full"
                                      : "Add to selection"}
                                  </button>
                                </form>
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
                        Reorder the media for this channel, or remove anything you no longer want to include.
                      </p>
                      {activeVariantMedia.length > 0 ? (
                        <div className="list-stack">
                          {activeVariantMedia.map((item, index) => (
                            <div className="attempt-panel" key={`custom-${item.mediaAssetId}`}>
                              {renderMediaPreview({
                                mediaAssetId: item.mediaAssetId,
                                kind: item.kind,
                                originalFilename: item.originalFilename,
                                sortOrder: item.sortOrder,
                                videoMode: "placeholder",
                              })}
                              <p
                                className="attempt-panel__title attempt-panel__title--media"
                                title={item.originalFilename ?? item.storageKey}
                              >
                                {getMediaCardLabel(item.originalFilename, item.storageKey)}
                              </p>
                              <p className="table__subcopy">
                                {item.mimeType} · Custom #{index + 1}
                              </p>
                              <div className="action-row">
                                <form action={moveVariantImage}>
                                  <input name="contentItemId" type="hidden" value={contentItem.id} />
                                  <input name="platform" type="hidden" value={activePlatform} />
                                  <input name="mediaAssetId" type="hidden" value={item.mediaAssetId} />
                                  <input name="direction" type="hidden" value="up" />
                                  <button className="button--ghost" disabled={index === 0} type="submit">
                                    Move up
                                  </button>
                                </form>
                                <form action={moveVariantImage}>
                                  <input name="contentItemId" type="hidden" value={contentItem.id} />
                                  <input name="platform" type="hidden" value={activePlatform} />
                                  <input name="mediaAssetId" type="hidden" value={item.mediaAssetId} />
                                  <input name="direction" type="hidden" value="down" />
                                  <button
                                    className="button--ghost"
                                    disabled={index === activeVariantMedia.length - 1}
                                    type="submit"
                                  >
                                    Move down
                                  </button>
                                </form>
                                <form action={removeVariantImage}>
                                  <input name="contentItemId" type="hidden" value={contentItem.id} />
                                  <input name="platform" type="hidden" value={activePlatform} />
                                  <input name="mediaAssetId" type="hidden" value={item.mediaAssetId} />
                                  <button className="button--ghost" type="submit">
                                    Remove
                                  </button>
                                </form>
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
                  <div className="list-stack">
                    {activeEffectiveMedia.map((item) => (
                      <div className="attempt-panel" key={item.mediaAssetId}>
                        {renderMediaPreview({
                          mediaAssetId: item.mediaAssetId,
                          kind: item.kind,
                          originalFilename: item.originalFilename,
                          sortOrder: item.sortOrder,
                          videoMode: "placeholder",
                        })}
                        <p
                          className="attempt-panel__title attempt-panel__title--media"
                          title={item.originalFilename ?? item.storageKey}
                        >
                          {getMediaCardLabel(item.originalFilename, item.storageKey)}
                        </p>
                        <p className="table__subcopy">
                          {item.mimeType} · {activeVariantMedia.length > 0 ? "Platform override" : "Source media"} #{item.sortOrder + 1}
                        </p>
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
              </div>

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
                    Nothing scheduled for {activePlatformLabel} yet. Save the version when it looks right, then schedule it from this channel panel.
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
              <a className="content-sticky-actions__link" href="#content-delete-panel">
                Delete
              </a>
            </div>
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
                Schedule Ready Channels
              </button>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
