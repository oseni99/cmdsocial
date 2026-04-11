import { setTimeout as delay } from "node:timers/promises";

import { eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { connectedAccounts, providerAuthorizations } from "@/lib/db/schema";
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

const LINKEDIN_POSTS_ENDPOINT = "https://api.linkedin.com/rest/posts";
const LINKEDIN_IMAGES_ROOT_ENDPOINT = "https://api.linkedin.com/rest/images";
const LINKEDIN_IMAGES_ENDPOINT = "https://api.linkedin.com/rest/images?action=initializeUpload";
const LINKEDIN_VIDEOS_ROOT_ENDPOINT = "https://api.linkedin.com/rest/videos";
const LINKEDIN_VIDEOS_ENDPOINT = "https://api.linkedin.com/rest/videos?action=initializeUpload";
const LINKEDIN_VIDEOS_FINALIZE_ENDPOINT = "https://api.linkedin.com/rest/videos?action=finalizeUpload";
const LINKEDIN_TOKEN_REFRESH_SKEW_MS = 5 * 60 * 1000;
const DEFAULT_LINKEDIN_API_VERSION = "202601";
const DEFAULT_LINKEDIN_IMAGE_STATUS_POLL_INTERVAL_MS = 1_500;
const DEFAULT_LINKEDIN_IMAGE_STATUS_TIMEOUT_MS = 30_000;
const DEFAULT_LINKEDIN_VIDEO_STATUS_POLL_INTERVAL_MS = 2_000;
const DEFAULT_LINKEDIN_VIDEO_STATUS_TIMEOUT_MS = 2 * 60 * 1_000;

type LinkedInPostResponse = {
  id?: string;
  author?: string;
  commentary?: string;
  lifecycleState?: string;
  visibility?: string;
  distribution?: {
    feedDistribution?: string;
  };
  serviceErrorCode?: number;
  message?: string;
  status?: number;
};

type LinkedInImageInitializeResponse = {
  value?: {
    uploadUrl?: string;
    image?: string;
  };
  message?: string;
  status?: number;
};

type LinkedInImageStatusResponse = {
  id?: string;
  status?: string;
  message?: string;
};

type LinkedInVideoInitializeResponse = {
  value?: {
    uploadUrlsExpireAt?: number;
    video?: string;
    uploadInstructions?: Array<{
      uploadUrl?: string;
      firstByte?: number;
      lastByte?: number;
    }>;
    uploadToken?: string;
  };
  message?: string;
  status?: number;
};

type LinkedInVideoStatusResponse = {
  id?: string;
  status?: string;
  processingFailureReason?: string;
  message?: string;
};

type LinkedInPublicationImage = PublishablePublication["publicationMedia"][number];
type LinkedInPublicationVideo = PublishablePublication["publicationMedia"][number];

function getLinkedInApiVersion() {
  return process.env.LINKEDIN_API_VERSION?.trim() || DEFAULT_LINKEDIN_API_VERSION;
}

function getLinkedInAuthorUrn(publication: PublishablePublication) {
  return `urn:li:person:${publication.connectedAccountPlatformAccountId}`;
}

function buildLinkedInErrorMessage(
  fallback: string,
  payload?:
    | LinkedInPostResponse
    | LinkedInImageInitializeResponse
    | Record<string, unknown>
    | null,
) {
  if (!payload) {
    return fallback;
  }

  if (typeof payload.message === "string" && payload.message.trim()) {
    return payload.message;
  }

  const payloadRecord = payload as Record<string, unknown>;
  const errorDescription =
    typeof payloadRecord.error_description === "string"
      ? payloadRecord.error_description
      : null;

  if (errorDescription?.trim()) {
    return errorDescription;
  }

  const errorValue = typeof payloadRecord.error === "string" ? payloadRecord.error : null;

  if (errorValue?.trim()) {
    return errorValue;
  }

  return fallback;
}

async function updateAuthorization(
  authorizationId: number,
  values: Partial<typeof providerAuthorizations.$inferInsert>,
) {
  const db = getDb();

  await db
    .update(providerAuthorizations)
    .set({
      ...values,
      updatedAt: new Date(),
    })
    .where(eq(providerAuthorizations.id, authorizationId));
}

async function updateConnectedAccount(
  connectedAccountId: number,
  values: Partial<typeof connectedAccounts.$inferInsert>,
) {
  const db = getDb();

  await db
    .update(connectedAccounts)
    .set({
      ...values,
      updatedAt: new Date(),
    })
    .where(eq(connectedAccounts.id, connectedAccountId));
}

async function markLinkedInReconnectRequired(
  publication: PublishablePublication,
  authorizationStatus: "expired" | "revoked" | "error",
) {
  const db = getDb();
  const now = new Date();

  await db
    .update(providerAuthorizations)
    .set({
      status: authorizationStatus,
      lastValidatedAt: now,
      updatedAt: now,
    })
    .where(eq(providerAuthorizations.id, publication.authorizationId));

  await db
    .update(connectedAccounts)
    .set({
      status: "reconnect_needed",
      lastValidatedAt: now,
      updatedAt: now,
    })
    .where(eq(connectedAccounts.providerAuthorizationId, publication.authorizationId));
}

async function sendLinkedInPost(
  publication: PublishablePublication,
  accessToken: string,
  media?: {
    imageUrns?: string[];
    videoUrn?: string;
    videoTitle?: string | null;
  },
): Promise<PublishResult> {
  const authorUrn = getLinkedInAuthorUrn(publication);

  let response: Response;

  const requestBody: Record<string, unknown> = {
    author: authorUrn,
    commentary: publication.variantBody,
    visibility: "PUBLIC",
    distribution: {
      feedDistribution: "MAIN_FEED",
    },
    lifecycleState: "PUBLISHED",
    isReshareDisabledByAuthor: false,
  };

  if (media?.videoUrn) {
    requestBody.content = {
      media: {
        id: media.videoUrn,
        ...(media.videoTitle ? { title: media.videoTitle } : {}),
      },
    };
  }

  if (media?.imageUrns?.length === 1) {
    requestBody.content = {
      media: {
        id: media.imageUrns[0],
      },
    };
  }

  if (media?.imageUrns && media.imageUrns.length > 1) {
    requestBody.content = {
      multiImage: {
        images: media.imageUrns.map((imageUrn) => ({
          id: imageUrn,
        })),
      },
    };
  }

  try {
    response = await fetch(LINKEDIN_POSTS_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "Linkedin-Version": getLinkedInApiVersion(),
        "X-Restli-Protocol-Version": "2.0.0",
      },
      body: JSON.stringify(requestBody),
    });
  } catch {
    throw new RetryablePublishError(
      "The LinkedIn publishing endpoint could not be reached. A retry has been scheduled.",
      "linkedin_publish_network_error",
      null,
    );
  }

  const payload = (await response.json().catch(() => null)) as LinkedInPostResponse | null;
  const headerPostId = response.headers.get("x-restli-id");
  const externalPostId = headerPostId || payload?.id || null;

  if (response.ok && externalPostId) {
    return {
      externalPostId,
      platformResponse: payload as Record<string, unknown> | null,
    };
  }

  if (response.status === 401) {
    await markLinkedInReconnectRequired(publication, "expired");

    throw new ReconnectRequiredError(
      buildLinkedInErrorMessage(
        "LinkedIn did not accept the access token. Reconnect the account to continue publishing.",
        payload as Record<string, unknown> | null,
      ),
      "linkedin_access_token_rejected",
      payload as Record<string, unknown> | null,
    );
  }

  if (response.status === 429 || response.status >= 500) {
    throw new RetryablePublishError(
      buildLinkedInErrorMessage(
        "LinkedIn publishing is temporarily unavailable. A retry has been scheduled.",
        payload as Record<string, unknown> | null,
      ),
      "linkedin_publish_retryable",
      payload as Record<string, unknown> | null,
    );
  }

  throw new PermanentPublishError(
    buildLinkedInErrorMessage(
      "LinkedIn rejected the post payload.",
      payload as Record<string, unknown> | null,
    ),
    "linkedin_publish_rejected",
    payload as Record<string, unknown> | null,
  );
}

async function initializeLinkedInImageUpload(
  publication: PublishablePublication,
  accessToken: string,
) {
  let response: Response;

  try {
    response = await fetch(LINKEDIN_IMAGES_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "Linkedin-Version": getLinkedInApiVersion(),
        "X-Restli-Protocol-Version": "2.0.0",
      },
      body: JSON.stringify({
        initializeUploadRequest: {
          owner: getLinkedInAuthorUrn(publication),
        },
      }),
    });
  } catch {
    throw new RetryablePublishError(
      "The LinkedIn image upload endpoint could not be reached. A retry has been scheduled.",
      "linkedin_image_initialize_network_error",
      null,
    );
  }

  const payload = (await response.json().catch(() => null)) as LinkedInImageInitializeResponse | null;
  const uploadUrl = payload?.value?.uploadUrl?.trim();
  const imageUrn = payload?.value?.image?.trim();

  if (response.ok && uploadUrl && imageUrn) {
    return {
      uploadUrl,
      imageUrn,
      platformResponse: payload as Record<string, unknown> | null,
    };
  }

  if (response.status === 401) {
    await markLinkedInReconnectRequired(publication, "expired");

    throw new ReconnectRequiredError(
      buildLinkedInErrorMessage(
        "LinkedIn did not accept the access token for image upload. Reconnect the account to continue publishing.",
        payload as Record<string, unknown> | null,
      ),
      "linkedin_image_access_token_rejected",
      payload as Record<string, unknown> | null,
    );
  }

  if (response.status === 429 || response.status >= 500) {
    throw new RetryablePublishError(
      buildLinkedInErrorMessage(
        "LinkedIn image upload is temporarily unavailable. A retry has been scheduled.",
        payload as Record<string, unknown> | null,
      ),
      response.status === 429 ? "linkedin_rate_limited" : "linkedin_image_initialize_retryable",
      payload as Record<string, unknown> | null,
    );
  }

  throw new PermanentPublishError(
    buildLinkedInErrorMessage(
      "LinkedIn rejected the image upload initialization request.",
      payload as Record<string, unknown> | null,
    ),
    "linkedin_image_initialize_rejected",
    payload as Record<string, unknown> | null,
  );
}

async function uploadLinkedInImageBinary(
  publication: PublishablePublication,
  accessToken: string,
  image: LinkedInPublicationImage,
  uploadUrl: string,
) {
  if (image.kind !== "image" || !image.mimeType.startsWith("image/")) {
    throw new PermanentPublishError(
      "LinkedIn image publishing currently supports image attachments only.",
      "linkedin_image_kind_unsupported",
    );
  }

  const imageBytes = await getMediaStorage().read(image.storageKey);

  if (!imageBytes) {
    throw new PermanentPublishError(
      "The scheduled LinkedIn image snapshot could not be found.",
      "linkedin_image_snapshot_missing",
    );
  }

  let response: Response;

  try {
    response = await fetch(uploadUrl, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": image.mimeType,
      },
      body: new Uint8Array(imageBytes),
    });
  } catch {
    throw new RetryablePublishError(
      "The LinkedIn binary image upload could not be reached. A retry has been scheduled.",
      "linkedin_image_upload_network_error",
      null,
    );
  }

  if (response.ok) {
    return;
  }

  const responseText = await response.text().catch(() => null);
  const payload = responseText ? { body: responseText } : null;

  if (response.status === 401) {
    await markLinkedInReconnectRequired(publication, "expired");

    throw new ReconnectRequiredError(
      buildLinkedInErrorMessage(
        "LinkedIn did not accept the access token for the binary image upload. Reconnect the account to continue publishing.",
        payload,
      ),
      "linkedin_image_upload_token_rejected",
      payload,
    );
  }

  if (response.status === 429 || response.status >= 500) {
    throw new RetryablePublishError(
      buildLinkedInErrorMessage(
        "LinkedIn binary image upload is temporarily unavailable. A retry has been scheduled.",
        payload,
      ),
      response.status === 429 ? "linkedin_rate_limited" : "linkedin_image_upload_retryable",
      payload,
    );
  }

  throw new PermanentPublishError(
    buildLinkedInErrorMessage(
      "LinkedIn rejected the binary image upload.",
      payload,
    ),
    "linkedin_image_upload_rejected",
    payload,
  );
}

function getLinkedInImageStatusUrl(imageUrn: string) {
  return `${LINKEDIN_IMAGES_ROOT_ENDPOINT}/${encodeURIComponent(imageUrn)}`;
}

function getLinkedInVideoStatusUrl(videoUrn: string) {
  return `${LINKEDIN_VIDEOS_ROOT_ENDPOINT}/${encodeURIComponent(videoUrn)}`;
}

async function fetchLinkedInImageStatus(
  publication: PublishablePublication,
  accessToken: string,
  imageUrn: string,
) {
  let response: Response;

  try {
    response = await fetch(getLinkedInImageStatusUrl(imageUrn), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Linkedin-Version": getLinkedInApiVersion(),
        "X-Restli-Protocol-Version": "2.0.0",
      },
    });
  } catch {
    throw new RetryablePublishError(
      "The LinkedIn image status endpoint could not be reached. A retry has been scheduled.",
      "linkedin_image_status_network_error",
      null,
    );
  }

  const payload = (await response.json().catch(() => null)) as LinkedInImageStatusResponse | null;

  if (response.ok) {
    return payload as Record<string, unknown> | null;
  }

  if (response.status === 401) {
    await markLinkedInReconnectRequired(publication, "expired");

    throw new ReconnectRequiredError(
      buildLinkedInErrorMessage(
        "LinkedIn did not accept the access token while confirming the uploaded image status. Reconnect the account to continue publishing.",
        payload as Record<string, unknown> | null,
      ),
      "linkedin_image_status_token_rejected",
      payload as Record<string, unknown> | null,
    );
  }

  if (response.status === 429 || response.status >= 500) {
    throw new RetryablePublishError(
      buildLinkedInErrorMessage(
        "LinkedIn image processing status is temporarily unavailable. A retry has been scheduled.",
        payload as Record<string, unknown> | null,
      ),
      response.status === 429 ? "linkedin_rate_limited" : "linkedin_image_status_retryable",
      payload as Record<string, unknown> | null,
    );
  }

  throw new PermanentPublishError(
    buildLinkedInErrorMessage(
      "LinkedIn rejected the image status lookup.",
      payload as Record<string, unknown> | null,
    ),
    "linkedin_image_status_rejected",
    payload as Record<string, unknown> | null,
  );
}

export async function waitForLinkedInImageAvailability(
  publication: PublishablePublication,
  accessToken: string,
  imageUrn: string,
  options?: {
    pollIntervalMs?: number;
    timeoutMs?: number;
  },
) {
  const pollIntervalMs = options?.pollIntervalMs ?? DEFAULT_LINKEDIN_IMAGE_STATUS_POLL_INTERVAL_MS;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_LINKEDIN_IMAGE_STATUS_TIMEOUT_MS;
  const deadline = Date.now() + timeoutMs;

  while (true) {
    // LinkedIn documents that tokens with only w_member_social cannot GET versioned
    // /rest/images resources. Use the legacy GET shape here so member-auth image posts
    // can still confirm the uploaded image reaches AVAILABLE before post creation.
    const payload = await fetchLinkedInImageStatus(publication, accessToken, imageUrn);
    const assetStatus = typeof payload?.status === "string" ? payload.status : null;

    if (assetStatus === "AVAILABLE") {
      return payload;
    }

    if (assetStatus === "PROCESSING_FAILED") {
      throw new PermanentPublishError(
        buildLinkedInErrorMessage(
          "LinkedIn could not finish processing the uploaded image.",
          payload,
        ),
        "linkedin_image_processing_failed",
        payload,
      );
    }

    if (assetStatus === "WAITING_UPLOAD" || assetStatus === "PROCESSING") {
      if (Date.now() >= deadline) {
        throw new RetryablePublishError(
          "LinkedIn did not finish processing the uploaded image before the publish timeout. A retry has been scheduled.",
          "linkedin_image_processing_timeout",
          payload,
        );
      }

      if (pollIntervalMs > 0) {
        await delay(pollIntervalMs);
      }

      continue;
    }

    throw new RetryablePublishError(
      "LinkedIn returned an unexpected image-processing state. A retry has been scheduled.",
      "linkedin_image_status_unknown",
      payload,
    );
  }
}

async function uploadLinkedInPublicationImage(
  publication: PublishablePublication,
  accessToken: string,
  image: LinkedInPublicationImage,
  options?: {
    imageStatusPollIntervalMs?: number;
    imageStatusTimeoutMs?: number;
  },
) {
  const initializeResult = await initializeLinkedInImageUpload(
    publication,
    accessToken,
  );

  await uploadLinkedInImageBinary(
    publication,
    accessToken,
    image,
    initializeResult.uploadUrl,
  );

  const imageStatus = await waitForLinkedInImageAvailability(
    publication,
    accessToken,
    initializeResult.imageUrn,
    {
      pollIntervalMs: options?.imageStatusPollIntervalMs,
      timeoutMs: options?.imageStatusTimeoutMs,
    },
  );

  return {
    imageUrn: initializeResult.imageUrn,
    platformResponse: {
      imageUpload: initializeResult.platformResponse,
      imageStatus,
    },
  };
}

async function initializeLinkedInVideoUpload(
  publication: PublishablePublication,
  accessToken: string,
  videoByteSize: number,
) {
  let response: Response;

  try {
    response = await fetch(LINKEDIN_VIDEOS_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "Linkedin-Version": getLinkedInApiVersion(),
        "X-Restli-Protocol-Version": "2.0.0",
      },
      body: JSON.stringify({
        initializeUploadRequest: {
          owner: getLinkedInAuthorUrn(publication),
          fileSizeBytes: videoByteSize,
          uploadCaptions: false,
          uploadThumbnail: false,
        },
      }),
    });
  } catch {
    throw new RetryablePublishError(
      "The LinkedIn video upload endpoint could not be reached. A retry has been scheduled.",
      "linkedin_video_initialize_network_error",
      null,
    );
  }

  const payload = (await response.json().catch(() => null)) as LinkedInVideoInitializeResponse | null;
  const videoUrn = payload?.value?.video?.trim();
  const uploadToken = payload?.value?.uploadToken ?? "";
  const uploadInstructions = (payload?.value?.uploadInstructions ?? []).filter(
    (instruction): instruction is { uploadUrl: string; firstByte: number; lastByte: number } =>
      typeof instruction.uploadUrl === "string" &&
      instruction.uploadUrl.trim().length > 0 &&
      Number.isInteger(instruction.firstByte) &&
      Number.isInteger(instruction.lastByte),
  );

  if (response.ok && videoUrn && uploadInstructions.length > 0) {
    return {
      videoUrn,
      uploadToken,
      uploadInstructions: uploadInstructions.map((instruction) => ({
        uploadUrl: instruction.uploadUrl.trim(),
        firstByte: instruction.firstByte,
        lastByte: instruction.lastByte,
      })),
      platformResponse: payload as Record<string, unknown> | null,
    };
  }

  if (response.status === 401) {
    await markLinkedInReconnectRequired(publication, "expired");

    throw new ReconnectRequiredError(
      buildLinkedInErrorMessage(
        "LinkedIn did not accept the access token for video upload. Reconnect the account to continue publishing.",
        payload as Record<string, unknown> | null,
      ),
      "linkedin_video_access_token_rejected",
      payload as Record<string, unknown> | null,
    );
  }

  if (response.status === 429 || response.status >= 500) {
    throw new RetryablePublishError(
      buildLinkedInErrorMessage(
        "LinkedIn video upload is temporarily unavailable. A retry has been scheduled.",
        payload as Record<string, unknown> | null,
      ),
      response.status === 429 ? "linkedin_rate_limited" : "linkedin_video_initialize_retryable",
      payload as Record<string, unknown> | null,
    );
  }

  throw new PermanentPublishError(
    buildLinkedInErrorMessage(
      "LinkedIn rejected the video upload initialization request.",
      payload as Record<string, unknown> | null,
    ),
    "linkedin_video_initialize_rejected",
    payload as Record<string, unknown> | null,
  );
}

async function uploadLinkedInVideoBinary(
  publication: PublishablePublication,
  accessToken: string,
  video: LinkedInPublicationVideo,
  uploadInstructions: Array<{
    uploadUrl: string;
    firstByte: number;
    lastByte: number;
  }>,
) {
  if (video.kind !== "video" || !video.mimeType.startsWith("video/")) {
    throw new PermanentPublishError(
      "LinkedIn video publishing currently supports video attachments only.",
      "linkedin_video_kind_unsupported",
    );
  }

  if (video.mimeType !== "video/mp4") {
    throw new PermanentPublishError(
      "LinkedIn video publishing currently supports MP4 attachments only.",
      "linkedin_video_mime_unsupported",
    );
  }

  const videoBytes = await getMediaStorage().read(video.storageKey);

  if (!videoBytes) {
    throw new PermanentPublishError(
      "The scheduled LinkedIn video snapshot could not be found.",
      "linkedin_video_snapshot_missing",
    );
  }

  const uploadedPartIds: string[] = [];
  const allBytes = new Uint8Array(videoBytes);

  for (const instruction of uploadInstructions) {
    let response: Response;
    const chunk = allBytes.slice(instruction.firstByte, instruction.lastByte + 1);

    try {
      response = await fetch(instruction.uploadUrl, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": video.mimeType,
        },
        body: chunk,
      });
    } catch {
      throw new RetryablePublishError(
        "The LinkedIn binary video upload could not be reached. A retry has been scheduled.",
        "linkedin_video_upload_network_error",
        null,
      );
    }

    if (!response.ok) {
      const responseText = await response.text().catch(() => null);
      const payload = responseText ? { body: responseText } : null;

      if (response.status === 401) {
        await markLinkedInReconnectRequired(publication, "expired");

        throw new ReconnectRequiredError(
          buildLinkedInErrorMessage(
            "LinkedIn did not accept the access token for the binary video upload. Reconnect the account to continue publishing.",
            payload,
          ),
          "linkedin_video_upload_token_rejected",
          payload,
        );
      }

      if (response.status === 429 || response.status >= 500) {
        throw new RetryablePublishError(
          buildLinkedInErrorMessage(
            "LinkedIn binary video upload is temporarily unavailable. A retry has been scheduled.",
            payload,
          ),
          response.status === 429 ? "linkedin_rate_limited" : "linkedin_video_upload_retryable",
          payload,
        );
      }

      throw new PermanentPublishError(
        buildLinkedInErrorMessage(
          "LinkedIn rejected the binary video upload.",
          payload,
        ),
        "linkedin_video_upload_rejected",
        payload,
      );
    }

    const uploadedPartId = response.headers.get("etag")?.trim().replace(/^"+|"+$/g, "");

    if (!uploadedPartId) {
      throw new RetryablePublishError(
        "LinkedIn accepted the video chunk upload but did not return a part identifier. A retry has been scheduled.",
        "linkedin_video_upload_part_id_missing",
      );
    }

    uploadedPartIds.push(uploadedPartId);
  }

  return {
    uploadedPartIds,
    byteSize: allBytes.byteLength,
  };
}

async function finalizeLinkedInVideoUpload(
  publication: PublishablePublication,
  accessToken: string,
  params: {
    videoUrn: string;
    uploadToken: string;
    uploadedPartIds: string[];
  },
) {
  let response: Response;

  try {
    response = await fetch(LINKEDIN_VIDEOS_FINALIZE_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "Linkedin-Version": getLinkedInApiVersion(),
        "X-Restli-Protocol-Version": "2.0.0",
      },
      body: JSON.stringify({
        finalizeUploadRequest: {
          video: params.videoUrn,
          uploadToken: params.uploadToken,
          uploadedPartIds: params.uploadedPartIds,
        },
      }),
    });
  } catch {
    throw new RetryablePublishError(
      "The LinkedIn video finalize endpoint could not be reached. A retry has been scheduled.",
      "linkedin_video_finalize_network_error",
      null,
    );
  }

  const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;

  if (response.ok) {
    return payload;
  }

  if (response.status === 401) {
    await markLinkedInReconnectRequired(publication, "expired");

    throw new ReconnectRequiredError(
      buildLinkedInErrorMessage(
        "LinkedIn did not accept the access token while finalizing the uploaded video. Reconnect the account to continue publishing.",
        payload,
      ),
      "linkedin_video_finalize_token_rejected",
      payload,
    );
  }

  if (response.status === 429 || response.status >= 500) {
    throw new RetryablePublishError(
      buildLinkedInErrorMessage(
        "LinkedIn video finalization is temporarily unavailable. A retry has been scheduled.",
        payload,
      ),
      response.status === 429 ? "linkedin_rate_limited" : "linkedin_video_finalize_retryable",
      payload,
    );
  }

  throw new PermanentPublishError(
    buildLinkedInErrorMessage(
      "LinkedIn rejected the uploaded video finalization request.",
      payload,
    ),
    "linkedin_video_finalize_rejected",
    payload,
  );
}

async function fetchLinkedInVideoStatus(
  publication: PublishablePublication,
  accessToken: string,
  videoUrn: string,
) {
  let response: Response;

  try {
    response = await fetch(getLinkedInVideoStatusUrl(videoUrn), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Linkedin-Version": getLinkedInApiVersion(),
        "X-Restli-Protocol-Version": "2.0.0",
      },
    });
  } catch {
    throw new RetryablePublishError(
      "The LinkedIn video status endpoint could not be reached. A retry has been scheduled.",
      "linkedin_video_status_network_error",
      null,
    );
  }

  const payload = (await response.json().catch(() => null)) as LinkedInVideoStatusResponse | null;

  if (response.ok) {
    return payload as Record<string, unknown> | null;
  }

  if (response.status === 401) {
    await markLinkedInReconnectRequired(publication, "expired");

    throw new ReconnectRequiredError(
      buildLinkedInErrorMessage(
        "LinkedIn did not accept the access token while confirming the uploaded video status. Reconnect the account to continue publishing.",
        payload as Record<string, unknown> | null,
      ),
      "linkedin_video_status_token_rejected",
      payload as Record<string, unknown> | null,
    );
  }

  if (response.status === 429 || response.status >= 500) {
    throw new RetryablePublishError(
      buildLinkedInErrorMessage(
        "LinkedIn video processing status is temporarily unavailable. A retry has been scheduled.",
        payload as Record<string, unknown> | null,
      ),
      response.status === 429 ? "linkedin_rate_limited" : "linkedin_video_status_retryable",
      payload as Record<string, unknown> | null,
    );
  }

  throw new PermanentPublishError(
    buildLinkedInErrorMessage(
      "LinkedIn rejected the video status lookup.",
      payload as Record<string, unknown> | null,
    ),
    "linkedin_video_status_rejected",
    payload as Record<string, unknown> | null,
  );
}

async function waitForLinkedInVideoAvailability(
  publication: PublishablePublication,
  accessToken: string,
  videoUrn: string,
  options?: {
    pollIntervalMs?: number;
    timeoutMs?: number;
  },
) {
  const pollIntervalMs = options?.pollIntervalMs ?? DEFAULT_LINKEDIN_VIDEO_STATUS_POLL_INTERVAL_MS;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_LINKEDIN_VIDEO_STATUS_TIMEOUT_MS;
  const deadline = Date.now() + timeoutMs;

  while (true) {
    const payload = await fetchLinkedInVideoStatus(publication, accessToken, videoUrn);
    const assetStatus = typeof payload?.status === "string" ? payload.status : null;

    if (assetStatus === "AVAILABLE") {
      return payload;
    }

    if (assetStatus === "PROCESSING_FAILED") {
      throw new PermanentPublishError(
        buildLinkedInErrorMessage(
          "LinkedIn could not finish processing the uploaded video.",
          payload,
        ),
        "linkedin_video_processing_failed",
        payload,
      );
    }

    if (assetStatus === "WAITING_UPLOAD" || assetStatus === "PROCESSING") {
      if (Date.now() >= deadline) {
        throw new RetryablePublishError(
          "LinkedIn did not finish processing the uploaded video before the publish timeout. A retry has been scheduled.",
          "linkedin_video_processing_timeout",
          payload,
        );
      }

      if (pollIntervalMs > 0) {
        await delay(pollIntervalMs);
      }

      continue;
    }

    throw new RetryablePublishError(
      "LinkedIn returned an unexpected video-processing state. A retry has been scheduled.",
      "linkedin_video_status_unknown",
      payload,
    );
  }
}

async function uploadLinkedInPublicationVideo(
  publication: PublishablePublication,
  accessToken: string,
  video: LinkedInPublicationVideo,
  options?: {
    videoStatusPollIntervalMs?: number;
    videoStatusTimeoutMs?: number;
  },
) {
  const videoBytes = await getMediaStorage().read(video.storageKey);

  if (!videoBytes) {
    throw new PermanentPublishError(
      "The scheduled LinkedIn video snapshot could not be found.",
      "linkedin_video_snapshot_missing",
    );
  }

  const initializeResult = await initializeLinkedInVideoUpload(
    publication,
    accessToken,
    videoBytes.byteLength,
  );

  const uploadResult = await uploadLinkedInVideoBinary(
    publication,
    accessToken,
    video,
    initializeResult.uploadInstructions,
  );

  const finalizeResponse = await finalizeLinkedInVideoUpload(
    publication,
    accessToken,
    {
      videoUrn: initializeResult.videoUrn,
      uploadToken: initializeResult.uploadToken,
      uploadedPartIds: uploadResult.uploadedPartIds,
    },
  );

  const videoStatus = await waitForLinkedInVideoAvailability(
    publication,
    accessToken,
    initializeResult.videoUrn,
    {
      pollIntervalMs: options?.videoStatusPollIntervalMs,
      timeoutMs: options?.videoStatusTimeoutMs,
    },
  );

  return {
    videoUrn: initializeResult.videoUrn,
    videoTitle: publication.variantTitle ?? publication.contentItemTitle,
    platformResponse: {
      videoUpload: initializeResult.platformResponse,
      videoFinalize: finalizeResponse,
      videoStatus,
    },
  };
}

export async function publishLinkedInPostWithOptionalImage(
  publication: PublishablePublication,
  accessToken: string,
  options?: {
    imageStatusPollIntervalMs?: number;
    imageStatusTimeoutMs?: number;
    videoStatusPollIntervalMs?: number;
    videoStatusTimeoutMs?: number;
  },
) {
  const videoCount = publication.publicationMedia.filter((media) => media.kind === "video").length;

  if (videoCount > 0) {
    if (publication.publicationMedia.length !== 1 || videoCount !== 1) {
      throw new PermanentPublishError(
        "LinkedIn video publishing currently supports exactly one MP4 video per post.",
        "linkedin_video_count_unsupported",
      );
    }

    const [video] = publication.publicationMedia;
    const uploadResult = await uploadLinkedInPublicationVideo(
      publication,
      accessToken,
      video,
      options,
    );
    const result = await sendLinkedInPost(
      publication,
      accessToken,
      {
        videoUrn: uploadResult.videoUrn,
        videoTitle: uploadResult.videoTitle,
      },
    );

    return {
      ...result,
      platformResponse: {
        videoUpload: uploadResult.platformResponse.videoUpload,
        videoFinalize: uploadResult.platformResponse.videoFinalize,
        videoStatus: uploadResult.platformResponse.videoStatus,
        post: result.platformResponse,
      },
    } satisfies PublishResult;
  }

  if (publication.publicationMedia.length > 20) {
    throw new PermanentPublishError(
      "LinkedIn multi-image publishing currently supports up to 20 selected images per post.",
      "linkedin_image_count_unsupported",
    );
  }

  if (publication.publicationMedia.length === 1) {
    const [image] = publication.publicationMedia;

    const uploadResult = await uploadLinkedInPublicationImage(
      publication,
      accessToken,
      image,
      options,
    );

    const result = await sendLinkedInPost(
      publication,
      accessToken,
      {
        imageUrns: [uploadResult.imageUrn],
      },
    );

    return {
      ...result,
      platformResponse: {
        imageUpload: uploadResult.platformResponse.imageUpload,
        imageStatus: uploadResult.platformResponse.imageStatus,
        post: result.platformResponse,
      },
    } satisfies PublishResult;
  }

  if (publication.publicationMedia.length > 1) {
    const images = [...publication.publicationMedia].sort((left, right) => left.sortOrder - right.sortOrder);
    const uploadResults: Array<Awaited<ReturnType<typeof uploadLinkedInPublicationImage>>> = [];

    for (const image of images) {
      uploadResults.push(
        await uploadLinkedInPublicationImage(
          publication,
          accessToken,
          image,
          options,
        ),
      );
    }

    const result = await sendLinkedInPost(
      publication,
      accessToken,
      {
        imageUrns: uploadResults.map((uploadResult) => uploadResult.imageUrn),
      },
    );

    return {
      ...result,
      platformResponse: {
        images: uploadResults.map((uploadResult) => uploadResult.platformResponse),
        post: result.platformResponse,
      },
    } satisfies PublishResult;
  }

  return sendLinkedInPost(publication, accessToken);
}

export class LinkedInPublishingAdapter implements PublishingAdapter {
  async publish(publication: PublishablePublication) {
    if (!publication.accessToken?.trim()) {
      await markLinkedInReconnectRequired(publication, "expired");

      throw new ReconnectRequiredError(
        "The LinkedIn connection no longer has an access token. Reconnect the account to continue publishing.",
        "linkedin_access_token_missing",
      );
    }

    if (
      publication.tokenExpiresAt &&
      publication.tokenExpiresAt.getTime() <= Date.now() + LINKEDIN_TOKEN_REFRESH_SKEW_MS
    ) {
      await markLinkedInReconnectRequired(publication, "expired");

      throw new ReconnectRequiredError(
        "The LinkedIn access token has expired or is about to expire. Reconnect the account to continue publishing.",
        "linkedin_access_token_expired",
      );
    }

    const result = await publishLinkedInPostWithOptionalImage(
      publication,
      publication.accessToken,
    );

    await updateAuthorization(publication.authorizationId, {
      status: "active",
      lastValidatedAt: new Date(),
    });

    await updateConnectedAccount(publication.connectedAccountId, {
      status: "active",
      lastValidatedAt: new Date(),
    });

    return result;
  }
}
