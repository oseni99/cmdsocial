import type { PublishablePublication } from "@/lib/publishing/platforms/types";
import twitterText from "twitter-text";

type SupportedPlatform =
  | "x"
  | "linkedin"
  | "instagram"
  | "facebook"
  | "threads"
  | "tiktok"
  | "youtube";
type VariantStatus = "draft" | "ready" | "invalid";
const X_MAX_MEDIA_COUNT = 4;
const TIKTOK_MAX_VIDEO_CAPTION_LENGTH = 2200;
const TIKTOK_MAX_PHOTO_DESCRIPTION_LENGTH = 4000;
const TIKTOK_MAX_PHOTO_COUNT = 35;
const TIKTOK_MAX_PHOTO_BYTE_SIZE = 20 * 1024 * 1024;
const TIKTOK_NORMALIZABLE_PHOTO_MIME_TYPES = new Set([
  "image/jpeg",
  "image/webp",
  "image/png",
  "image/heic",
  "image/heif",
]);

export type VariantValidationAttachment = {
  kind: "image" | "video";
  mimeType: string;
  byteSize?: number | null;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  frameRate?: number | null;
};

export function getPlatformMediaSelectionLimit(platform: SupportedPlatform) {
  switch (platform) {
    case "x":
      return 4;
    case "linkedin":
      return 20;
    case "instagram":
    case "facebook":
    case "threads":
    case "tiktok":
      return null;
    case "youtube":
      return 1;
  }
}

function getPlatformLabel(platform: SupportedPlatform) {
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

export function getVariantValidationIssues(params: {
  platform: SupportedPlatform;
  body: string;
  attachmentCount?: number;
  attachmentKinds?: Array<"image" | "video">;
  attachmentMetadata?: VariantValidationAttachment[];
}) {
  const issues: string[] = [];
  const trimmedBody = params.body.trim();
  const attachmentMetadata = params.attachmentMetadata ?? [];
  const attachmentCount = attachmentMetadata.length > 0
    ? attachmentMetadata.length
    : (params.attachmentCount ?? 0);
  const attachmentKinds =
    attachmentMetadata.length > 0
      ? attachmentMetadata.map((attachment) => attachment.kind)
      : (params.attachmentKinds ?? []);
  const hasVideoAttachment = attachmentKinds.includes("video");
  const videoAttachmentCount = attachmentKinds.filter((kind) => kind === "video").length;
  const imageAttachmentCount = attachmentCount - videoAttachmentCount;

  if (!trimmedBody) {
    issues.push(`${getPlatformLabel(params.platform)} variants need text content.`);
    return issues;
  }

  if (params.platform === "tiktok") {
    const hasImageAttachment = imageAttachmentCount > 0;
    const onlyVideos = videoAttachmentCount > 0 && imageAttachmentCount === 0;
    const onlyImages = imageAttachmentCount > 0 && videoAttachmentCount === 0;

    if (onlyVideos && trimmedBody.length > TIKTOK_MAX_VIDEO_CAPTION_LENGTH) {
      issues.push(
        "TikTok captions in this build must fit within the current 2200-character limit.",
      );
    }

    if (onlyImages && trimmedBody.length > TIKTOK_MAX_PHOTO_DESCRIPTION_LENGTH) {
      issues.push(
        "TikTok photo descriptions in this build must fit within the current 4000-character limit.",
      );
    }

    if (attachmentCount === 0) {
      issues.push("TikTok direct posting currently requires either one selected video or 1 to 35 selected photos.");
      return issues;
    }

    if (hasImageAttachment && videoAttachmentCount > 0) {
      issues.push(
        "TikTok direct posting in this build supports either one video or 1 to 35 selected photos, but not mixed image-and-video posts.",
      );
      return issues;
    }

    if (onlyImages) {
      if (attachmentCount > TIKTOK_MAX_PHOTO_COUNT) {
        issues.push("TikTok direct posting currently supports up to 35 selected photos per version.");
        return issues;
      }

      if (
        attachmentMetadata.some(
          (attachment) =>
            attachment.kind === "image"
            && !TIKTOK_NORMALIZABLE_PHOTO_MIME_TYPES.has(attachment.mimeType),
        )
      ) {
        issues.push(
          "TikTok photo posts currently support JPEG, WEBP, PNG, HEIC, or HEIF image attachments in this build.",
        );
        return issues;
      }

      if (
        attachmentMetadata.some(
          (attachment) =>
            attachment.kind === "image"
            && attachment.byteSize != null
            && attachment.byteSize > TIKTOK_MAX_PHOTO_BYTE_SIZE,
        )
      ) {
        issues.push("TikTok photo posts currently support images up to 20MB each.");
        return issues;
      }

      return issues;
    }

    if (!onlyVideos || attachmentCount !== 1) {
      issues.push("TikTok direct posting currently supports exactly one selected video per version.");
      return issues;
    }

    if (
      attachmentMetadata.some(
        (attachment) =>
          attachment.kind === "video"
          && attachment.mimeType !== "video/mp4"
          && attachment.mimeType !== "video/quicktime"
          && attachment.mimeType !== "video/webm",
      )
    ) {
      issues.push("TikTok currently supports MP4, MOV, or WEBM video attachments only.");
      return issues;
    }

    if (
      attachmentMetadata.some(
        (attachment) =>
          attachment.kind === "video"
          && (
            (attachment.width != null && (attachment.width < 360 || attachment.width > 4096))
            || (attachment.height != null && (attachment.height < 360 || attachment.height > 4096))
          ),
      )
    ) {
      issues.push(
        "TikTok currently supports videos with width and height between 360px and 4096px.",
      );
      return issues;
    }

    if (
      attachmentMetadata.some(
        (attachment) =>
          attachment.kind === "video"
          && attachment.durationSeconds != null
          && attachment.durationSeconds > 600,
      )
    ) {
      issues.push(
        "TikTok direct posting currently supports videos up to 10 minutes long.",
      );
      return issues;
    }

    return issues;
  }

  if (params.platform === "youtube") {
    if (videoAttachmentCount === 1 && imageAttachmentCount === 0 && attachmentCount === 1) {
      return issues;
    }

    issues.push("YouTube publishing currently supports exactly one selected video and no images.");
    return issues;
  }

  if (params.platform === "linkedin" && hasVideoAttachment) {
    if (videoAttachmentCount === 1 && imageAttachmentCount === 0) {
      return issues;
    }

    issues.push(
      "LinkedIn does not support mixed image-and-video posts in this build. Use either one MP4 video or up to 20 selected images.",
    );
    return issues;
  }

  if (params.platform === "x" && hasVideoAttachment) {
    const parsed = twitterText.parseTweet(trimmedBody);

    if (!parsed.valid) {
      issues.push(
        "X posts in this build must fit within the standard 280-character limit.",
      );
    }

    if (attachmentCount <= X_MAX_MEDIA_COUNT) {
      return issues;
    }

    issues.push(
      "X currently supports up to 4 total attached image/video items per version.",
    );
    return issues;
  }

  if (params.platform === "instagram" && hasVideoAttachment) {
    if (
      attachmentMetadata.some(
        (attachment) =>
          attachment.kind === "video"
          && attachment.mimeType !== "video/mp4"
          && attachment.mimeType !== "video/quicktime",
      )
    ) {
      issues.push("Instagram currently supports MP4 or MOV video attachments only.");
      return issues;
    }

    if (
      attachmentCount > 1
      && attachmentMetadata.length > 0
      && attachmentMetadata.some(
        (attachment) =>
          attachment.width == null
          || attachment.height == null
          || (attachment.kind === "video" && attachment.durationSeconds == null),
      )
    ) {
      issues.push(
        "Instagram carousels that include video need complete image and video metadata before scheduling. Re-upload the selected media and try again.",
      );
      return issues;
    }

    if (attachmentCount === 0) {
      issues.push("Instagram publishing currently requires at least one selected image or video per version.");
      return issues;
    }

    if (attachmentCount <= 10) {
      return issues;
    }

    issues.push(
      "Instagram currently supports up to 10 selected images, videos, or mixed carousel items per version right now.",
    );
    return issues;
  }

  if (params.platform === "threads" && hasVideoAttachment) {
    if (attachmentCount <= 20) {
      return issues;
    }

    issues.push(
      "Threads currently supports up to 20 selected images, videos, or mixed carousel items per version right now.",
    );
    return issues;
  }

  if (params.platform === "facebook" && hasVideoAttachment) {
    if (videoAttachmentCount === 1 && imageAttachmentCount === 0) {
      return issues;
    }

    issues.push(
      "Facebook versions in this build can use multiple images or one video, but not a mixed image-and-video selection.",
    );
    return issues;
  }

  if (hasVideoAttachment) {
    issues.push("Video publishing is not supported yet in this build.");
    return issues;
  }

  if (params.platform === "x") {
    const parsed = twitterText.parseTweet(trimmedBody);

    if (!parsed.valid) {
      issues.push(
        "X posts in this build must fit within the standard 280-character limit.",
      );
    }
  }

  if (params.platform === "instagram") {
    if (attachmentCount === 0) {
      issues.push("Instagram publishing currently requires at least one selected image or video per version.");
    }

    if (attachmentCount > 10) {
      issues.push("Instagram publishing currently supports up to 10 selected images, videos, or mixed carousel items per version right now.");
    }
  }

  if (params.platform === "threads" && attachmentCount > 20) {
    issues.push("Threads publishing currently supports up to 20 selected images, videos, or mixed carousel items per version right now.");
  }

  const mediaSelectionLimit = getPlatformMediaSelectionLimit(params.platform);

  if (
    mediaSelectionLimit !== null &&
    attachmentCount > mediaSelectionLimit &&
    params.platform === "linkedin"
  ) {
    issues.push("LinkedIn can only keep up to 20 selected images per version right now.");
  }

  if (
    mediaSelectionLimit !== null &&
    attachmentCount > mediaSelectionLimit &&
    params.platform === "x"
  ) {
    issues.push("X can only keep up to 4 selected images per version right now.");
  }

  return issues;
}

export function getValidatedVariantStatus(params: {
  requestedStatus: VariantStatus;
  validationIssues: string[];
}) {
  if (params.requestedStatus !== "ready") {
    return params.requestedStatus;
  }

  return params.validationIssues.length > 0 ? "invalid" : "ready";
}

export function getPublicationValidationIssues(publication: Pick<
  PublishablePublication,
  "variantPlatform" | "variantBody" | "publicationMedia"
>) {
  return getVariantValidationIssues({
    platform: publication.variantPlatform,
    body: publication.variantBody,
    attachmentCount: publication.publicationMedia.length,
    attachmentKinds: publication.publicationMedia.map((media) => media.kind),
    attachmentMetadata: publication.publicationMedia.map((media) => ({
      kind: media.kind,
      mimeType: media.mimeType,
      byteSize: media.byteSize,
      width: media.width,
      height: media.height,
      durationSeconds: media.durationSeconds,
      frameRate:
        typeof media.metadata?.frameRate === "number" && Number.isFinite(media.metadata.frameRate)
          ? media.metadata.frameRate
          : null,
    })),
  });
}
