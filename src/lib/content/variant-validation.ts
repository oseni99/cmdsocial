import type { PublishablePublication } from "@/lib/publishing/platforms/types";
import twitterText from "twitter-text";

type SupportedPlatform = "x" | "linkedin" | "instagram" | "facebook" | "threads";
type VariantStatus = "draft" | "ready" | "invalid";
const X_MAX_MEDIA_COUNT = 4;

export type VariantValidationAttachment = {
  kind: "image" | "video";
  mimeType: string;
  byteSize?: number | null;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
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
      return null;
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
    })),
  });
}
