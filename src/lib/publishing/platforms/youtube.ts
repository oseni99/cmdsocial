import { setTimeout as delay } from "node:timers/promises";

import {
  getYouTubePlaylistSelection,
  getYouTubePrivacyStatus,
} from "@/lib/content/variant-settings";
import {
  getUsableYouTubeAccessToken,
  insertYouTubeVideoIntoPlaylist,
  markYouTubeReconnectRequired,
  type YouTubeApiAccount,
} from "@/lib/connections/youtube-api";
import { getMediaStorage } from "@/lib/media/storage";
import {
  PermanentPublishError,
  ReconnectRequiredError,
  RetryablePublishError,
} from "@/lib/publishing/errors";
import type {
  PublishablePublication,
  PublishResult,
  PublishingAdapter,
} from "@/lib/publishing/platforms/types";

const YOUTUBE_UPLOAD_INIT_ENDPOINT = "https://www.googleapis.com/upload/youtube/v3/videos";
const YOUTUBE_VIDEOS_ENDPOINT = "https://www.googleapis.com/youtube/v3/videos";
const YOUTUBE_UPLOAD_STATUS_POLL_INTERVAL_MS = 2_000;
const YOUTUBE_UPLOAD_STATUS_TIMEOUT_MS = 2 * 60 * 1_000;
const YOUTUBE_DEFAULT_CATEGORY_ID = "22";

type YouTubeVideoInsertResponse = {
  id?: string;
  error?: {
    message?: string;
  };
};

type YouTubeVideoStatusResponse = {
  items?: Array<{
    id?: string;
    status?: {
      uploadStatus?: string;
      failureReason?: string;
      rejectionReason?: string;
      privacyStatus?: string;
    };
    processingDetails?: {
      processingStatus?: string;
      processingFailureReason?: string;
      processingProgress?: {
        partsTotal?: number;
        partsProcessed?: number;
        timeLeftMs?: number;
      };
    };
  }>;
  error?: {
    message?: string;
  };
};

function buildYouTubeErrorMessage(
  fallback: string,
  payload?:
    | YouTubeVideoInsertResponse
    | YouTubeVideoStatusResponse
    | Record<string, unknown>
    | null,
) {
  if (!payload) {
    return fallback;
  }

  if ("error_description" in payload && typeof payload.error_description === "string" && payload.error_description.trim()) {
    return payload.error_description;
  }

  if ("error" in payload && typeof payload.error === "object" && payload.error) {
    const errorMessage =
      "message" in payload.error && typeof payload.error.message === "string"
        ? payload.error.message
        : null;

    if (errorMessage?.trim()) {
      return errorMessage;
    }
  }

  if ("error" in payload && typeof payload.error === "string" && payload.error.trim()) {
    return payload.error;
  }

  const directMessage =
    "message" in payload && typeof payload.message === "string" ? payload.message : null;

  if (directMessage?.trim()) {
    return directMessage;
  }

  return fallback;
}

function getSinglePublicationVideo(publication: PublishablePublication) {
  if (publication.publicationMedia.length !== 1) {
    throw new PermanentPublishError(
      "YouTube publishing currently supports exactly one selected video and no images.",
      "youtube_media_selection_invalid",
    );
  }

  const [video] = [...publication.publicationMedia].sort((left, right) => left.sortOrder - right.sortOrder);

  if (!video || video.kind !== "video") {
    throw new PermanentPublishError(
      "YouTube publishing currently supports exactly one selected video and no images.",
      "youtube_media_selection_invalid",
    );
  }

  return video;
}

function buildYouTubeTitle(publication: PublishablePublication) {
  const baseTitle =
    publication.variantTitle?.trim()
    || publication.contentItemTitle?.trim()
    || publication.variantBody.trim()
    || "Untitled upload";

  return baseTitle.slice(0, 100);
}

function getYouTubeApiAccount(publication: PublishablePublication): YouTubeApiAccount {
  return {
    authorizationId: publication.authorizationId,
    connectedAccountId: publication.connectedAccountId,
    accessToken: publication.accessToken,
    refreshToken: publication.refreshToken,
    tokenExpiresAt: publication.tokenExpiresAt,
  };
}

async function initializeYouTubeUpload(params: {
  publication: PublishablePublication;
  accessToken: string;
  mimeType: string;
  byteSize: number;
}) {
  const uploadUrl = new URL(YOUTUBE_UPLOAD_INIT_ENDPOINT);
  uploadUrl.searchParams.set("uploadType", "resumable");
  uploadUrl.searchParams.set("part", "snippet,status");

  let response: Response;

  try {
    response = await fetch(uploadUrl.toString(), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Length": String(params.byteSize),
        "X-Upload-Content-Type": params.mimeType,
      },
      body: JSON.stringify({
        snippet: {
          title: buildYouTubeTitle(params.publication),
          description: params.publication.variantBody,
          categoryId: YOUTUBE_DEFAULT_CATEGORY_ID,
        },
        // Keep the v1 flow honest with unverified projects, which YouTube documents as private by default.
        status: {
          privacyStatus: getYouTubePrivacyStatus(params.publication.variantSettings),
          embeddable: true,
          publicStatsViewable: true,
        },
      }),
    });
  } catch {
    throw new RetryablePublishError(
      "The YouTube upload endpoint could not be reached. A retry has been scheduled.",
      "youtube_upload_init_network_error",
      null,
    );
  }

  const payload = (await response.json().catch(() => null)) as YouTubeVideoInsertResponse | null;

  if (response.status === 401) {
    await markYouTubeReconnectRequired(params.publication, "expired");

    throw new ReconnectRequiredError(
      buildYouTubeErrorMessage(
        "Google rejected the current YouTube access token. Reconnect the Google account to continue publishing.",
        payload as Record<string, unknown> | null,
      ),
      "youtube_access_token_rejected",
      payload as Record<string, unknown> | null,
    );
  }

  if (response.status === 429 || response.status >= 500) {
    throw new RetryablePublishError(
      buildYouTubeErrorMessage(
        "YouTube upload initialization is temporarily unavailable. A retry has been scheduled.",
        payload as Record<string, unknown> | null,
      ),
      response.status === 429 ? "youtube_upload_init_rate_limited" : "youtube_upload_init_retryable",
      payload as Record<string, unknown> | null,
    );
  }

  const resumableUploadUrl = response.headers.get("Location")?.trim();

  if (!response.ok || !resumableUploadUrl) {
    throw new PermanentPublishError(
      buildYouTubeErrorMessage(
        "YouTube did not return a resumable upload URL for this video.",
        payload as Record<string, unknown> | null,
      ),
      "youtube_upload_init_rejected",
      payload as Record<string, unknown> | null,
    );
  }

  return {
    resumableUploadUrl,
    platformResponse: payload as Record<string, unknown> | null,
  };
}

async function uploadYouTubeVideoBinary(params: {
  publication: PublishablePublication;
  accessToken: string;
  resumableUploadUrl: string;
  mimeType: string;
  videoBytes: Buffer;
}) {
  let response: Response;

  try {
    response = await fetch(params.resumableUploadUrl, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        "Content-Length": String(params.videoBytes.byteLength),
        "Content-Type": params.mimeType,
      },
      body: new Uint8Array(params.videoBytes),
    });
  } catch {
    throw new RetryablePublishError(
      "The YouTube video upload could not be completed. A retry has been scheduled.",
      "youtube_upload_network_error",
      null,
    );
  }

  const payload = (await response.json().catch(() => null)) as YouTubeVideoInsertResponse | null;

  if (response.status === 401) {
    await markYouTubeReconnectRequired(params.publication, "expired");

    throw new ReconnectRequiredError(
      buildYouTubeErrorMessage(
        "Google rejected the YouTube upload request. Reconnect the Google account to continue publishing.",
        payload as Record<string, unknown> | null,
      ),
      "youtube_upload_token_rejected",
      payload as Record<string, unknown> | null,
    );
  }

  if (response.status === 429 || response.status >= 500) {
    throw new RetryablePublishError(
      buildYouTubeErrorMessage(
        "The YouTube upload is temporarily unavailable. A retry has been scheduled.",
        payload as Record<string, unknown> | null,
      ),
      response.status === 429 ? "youtube_upload_rate_limited" : "youtube_upload_retryable",
      payload as Record<string, unknown> | null,
    );
  }

  const externalPostId = payload?.id?.trim();

  if (!response.ok || !externalPostId) {
    throw new PermanentPublishError(
      buildYouTubeErrorMessage(
        "YouTube did not return a video id after the upload finished.",
        payload as Record<string, unknown> | null,
      ),
      "youtube_upload_rejected",
      payload as Record<string, unknown> | null,
    );
  }

  return {
    externalPostId,
    platformResponse: payload as Record<string, unknown> | null,
  };
}

async function fetchYouTubeVideoStatus(params: {
  publication: PublishablePublication;
  accessToken: string;
  externalPostId: string;
}) {
  const statusUrl = new URL(YOUTUBE_VIDEOS_ENDPOINT);
  statusUrl.searchParams.set("part", "status,processingDetails");
  statusUrl.searchParams.set("id", params.externalPostId);

  let response: Response;

  try {
    response = await fetch(statusUrl.toString(), {
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
      },
    });
  } catch {
    throw new RetryablePublishError(
      "The YouTube status endpoint could not be reached. A retry has been scheduled.",
      "youtube_status_network_error",
      null,
    );
  }

  const payload = (await response.json().catch(() => null)) as YouTubeVideoStatusResponse | null;

  if (response.status === 401) {
    await markYouTubeReconnectRequired(params.publication, "expired");

    throw new ReconnectRequiredError(
      buildYouTubeErrorMessage(
        "Google rejected the YouTube status lookup. Reconnect the Google account to continue publishing.",
        payload as Record<string, unknown> | null,
      ),
      "youtube_status_token_rejected",
      payload as Record<string, unknown> | null,
    );
  }

  if (response.status === 429 || response.status >= 500) {
    throw new RetryablePublishError(
      buildYouTubeErrorMessage(
        "The YouTube status lookup is temporarily unavailable. A retry has been scheduled.",
        payload as Record<string, unknown> | null,
      ),
      response.status === 429 ? "youtube_status_rate_limited" : "youtube_status_retryable",
      payload as Record<string, unknown> | null,
    );
  }

  const item = payload?.items?.[0];

  if (!response.ok || !item) {
    throw new PermanentPublishError(
      buildYouTubeErrorMessage(
        "YouTube could not find the uploaded video while checking its processing status.",
        payload as Record<string, unknown> | null,
      ),
      "youtube_status_missing_video",
      payload as Record<string, unknown> | null,
    );
  }

  return {
    video: item,
    platformResponse: payload as Record<string, unknown> | null,
  };
}

export async function waitForYouTubeUploadProcessing(
  publication: PublishablePublication,
  accessToken: string,
  externalPostId: string,
  options?: {
    pollIntervalMs?: number;
    timeoutMs?: number;
  },
) {
  const pollIntervalMs = options?.pollIntervalMs ?? YOUTUBE_UPLOAD_STATUS_POLL_INTERVAL_MS;
  const timeoutMs = options?.timeoutMs ?? YOUTUBE_UPLOAD_STATUS_TIMEOUT_MS;
  const deadline = Date.now() + timeoutMs;

  while (true) {
    const payload = await fetchYouTubeVideoStatus({
      publication,
      accessToken,
      externalPostId,
    });
    const uploadStatus = payload.video.status?.uploadStatus ?? null;
    const processingStatus = payload.video.processingDetails?.processingStatus ?? null;
    const failureReason = payload.video.status?.failureReason ?? null;
    const rejectionReason = payload.video.status?.rejectionReason ?? null;
    const processingFailureReason = payload.video.processingDetails?.processingFailureReason ?? null;

    if (uploadStatus === "failed") {
      throw new PermanentPublishError(
        `YouTube failed the upload: ${failureReason ?? "unknown_failure"}.`,
        "youtube_upload_failed",
        payload.platformResponse,
      );
    }

    if (uploadStatus === "rejected") {
      throw new PermanentPublishError(
        `YouTube rejected the upload: ${rejectionReason ?? "unknown_rejection"}.`,
        "youtube_upload_rejected",
        payload.platformResponse,
      );
    }

    if (uploadStatus === "deleted") {
      throw new PermanentPublishError(
        "YouTube deleted the uploaded video before processing completed.",
        "youtube_upload_deleted",
        payload.platformResponse,
      );
    }

    if (
      uploadStatus === "processed"
      && (processingStatus === "succeeded" || processingStatus === "terminated" || processingStatus == null)
    ) {
      return payload;
    }

    if (processingStatus === "failed") {
      throw new PermanentPublishError(
        `YouTube failed video processing: ${processingFailureReason ?? "unknown_processing_failure"}.`,
        "youtube_processing_failed",
        payload.platformResponse,
      );
    }

    if (Date.now() >= deadline) {
      throw new RetryablePublishError(
        "YouTube did not finish processing the uploaded video before the publish timeout. A retry has been scheduled.",
        "youtube_processing_timeout",
        payload.platformResponse,
      );
    }

    if (pollIntervalMs > 0) {
      await delay(pollIntervalMs);
    }
  }
}

export async function publishYouTubeVideo(
  publication: PublishablePublication,
  options?: {
    statusPollIntervalMs?: number;
    statusTimeoutMs?: number;
  },
): Promise<PublishResult> {
  const video = getSinglePublicationVideo(publication);
  const videoBytes = await getMediaStorage().read(video.storageKey);

  if (!videoBytes) {
    throw new PermanentPublishError(
      "The selected YouTube video could not be found in media storage.",
      "youtube_video_missing",
    );
  }

  const mimeType = video.mimeType?.trim() || "application/octet-stream";
  const account = getYouTubeApiAccount(publication);
  const accessToken = await getUsableYouTubeAccessToken(account);
  const initializedUpload = await initializeYouTubeUpload({
    publication,
    accessToken,
    mimeType,
    byteSize: videoBytes.byteLength,
  });
  const uploadedVideo = await uploadYouTubeVideoBinary({
    publication,
    accessToken,
    resumableUploadUrl: initializedUpload.resumableUploadUrl,
    mimeType,
    videoBytes,
  });
  const finalStatus = await waitForYouTubeUploadProcessing(
    publication,
    accessToken,
    uploadedVideo.externalPostId,
    {
      pollIntervalMs: options?.statusPollIntervalMs,
      timeoutMs: options?.statusTimeoutMs,
    },
  );
  const playlistSelection = getYouTubePlaylistSelection(publication.variantSettings);
  let playlistInsertResponse: Record<string, unknown> | null = null;

  if (
    playlistSelection
    && playlistSelection.connectedAccountId === publication.connectedAccountId
  ) {
    try {
      playlistInsertResponse = await insertYouTubeVideoIntoPlaylist({
        account,
        playlistId: playlistSelection.playlistId,
        videoId: uploadedVideo.externalPostId,
      });
    } catch (error) {
      if (
        error instanceof PermanentPublishError
        || error instanceof ReconnectRequiredError
        || error instanceof RetryablePublishError
      ) {
        playlistInsertResponse = {
          status: "failed",
          code: error.code,
          message: error.message,
          reconnectRequired: error instanceof ReconnectRequiredError,
          platformResponse: error.platformResponse,
        };
      } else {
        throw error;
      }
    }
  }

  return {
    externalPostId: uploadedVideo.externalPostId,
    platformResponse: {
      uploadSession: initializedUpload.platformResponse,
      upload: uploadedVideo.platformResponse,
      status: finalStatus.platformResponse,
      playlistInsert: playlistInsertResponse,
    },
  };
}

export class YouTubePublishingAdapter implements PublishingAdapter {
  async publish(publication: PublishablePublication): Promise<PublishResult> {
    return publishYouTubeVideo(publication);
  }
}
