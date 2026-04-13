import { setTimeout as delay } from "node:timers/promises";

import { eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { connectedAccounts, providerAuthorizations } from "@/lib/db/schema";
import { buildSignedPublicationMediaUrl } from "@/lib/media/publication-media";
import {
  PermanentPublishError,
  ReconnectRequiredError,
  RetryablePublishError,
} from "@/lib/publishing/errors";
import type {
  PublishPreparationResult,
  PublishablePublication,
  PublishResult,
  PublishingAdapter,
} from "@/lib/publishing/platforms/types";

const META_GRAPH_BASE = "https://graph.facebook.com";
const DEFAULT_META_API_VERSION = "v23.0";

type MetaGraphErrorPayload = {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    fbtrace_id?: string;
  };
};

type FacebookCreatePostResponse = MetaGraphErrorPayload & {
  id?: string;
  post_id?: string;
};

type FacebookCreateReelResponse = MetaGraphErrorPayload & {
  video_id?: string;
  upload_url?: string;
};

type FacebookUploadReelResponse = MetaGraphErrorPayload & {
  success?: boolean;
};

type FacebookPublishReelResponse = MetaGraphErrorPayload & {
  success?: boolean;
  post_id?: string;
};

type FacebookReelStatusResponse = MetaGraphErrorPayload & {
  id?: string;
  status?: {
    video_status?: string;
    processing_progress?: number;
    uploading_phase?: {
      status?: string;
      errors?: Array<{
        message?: string;
      }>;
    };
    processing_phase?: {
      status?: string;
      errors?: Array<{
        message?: string;
      }>;
    };
    publishing_phase?: {
      status?: string;
      errors?: Array<{
        message?: string;
      }>;
    };
  };
};

type FacebookPreparationState = {
  mode: "prepared_video";
  videoId: string;
  createReel: Record<string, unknown> | null;
  uploadHostedReel: Record<string, unknown> | null;
};

const FACEBOOK_VIDEO_STATUS_POLL_INTERVAL_MS = 2_000;
const FACEBOOK_VIDEO_STATUS_TIMEOUT_MS = 2 * 60 * 1_000;

function getMetaApiVersion() {
  return process.env.META_API_VERSION?.trim() || DEFAULT_META_API_VERSION;
}

function buildMetaErrorMessage(
  fallback: string,
  payload?: FacebookCreatePostResponse | Record<string, unknown> | null,
) {
  if (!payload) {
    return fallback;
  }

  const graphPayload = payload as MetaGraphErrorPayload;
  const graphMessage = graphPayload.error?.message;

  if (typeof graphMessage === "string" && graphMessage.trim()) {
    return graphMessage;
  }

  const payloadRecord = payload as Record<string, unknown>;
  const directMessage =
    typeof payloadRecord.message === "string" ? payloadRecord.message : null;

  if (directMessage?.trim()) {
    return directMessage;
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

async function markMetaReconnectRequired(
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

function getPageAccessToken(publication: PublishablePublication) {
  const rawToken = publication.connectedAccountMetadata.pageAccessToken;

  return typeof rawToken === "string" && rawToken.trim() ? rawToken.trim() : null;
}

function buildFacebookImageUrl(publicationMediaId: number) {
  const imageUrl = buildSignedPublicationMediaUrl(publicationMediaId);
  const parsedImageUrl = new URL(imageUrl);

  if (parsedImageUrl.protocol !== "https:") {
    throw new PermanentPublishError(
      "Facebook image publishing requires an HTTPS META_APP_URL or APP_URL so Facebook can fetch the scheduled image snapshot.",
      "facebook_image_url_insecure",
    );
  }

  return imageUrl;
}

function buildFacebookVideoUrl(publicationMediaId: number) {
  const videoUrl = buildSignedPublicationMediaUrl(publicationMediaId);
  const parsedVideoUrl = new URL(videoUrl);

  if (parsedVideoUrl.protocol !== "https:") {
    throw new PermanentPublishError(
      "Facebook video publishing requires an HTTPS META_APP_URL or APP_URL so Facebook can fetch the scheduled video snapshot.",
      "facebook_video_url_insecure",
    );
  }

  return videoUrl;
}

async function uploadFacebookPhoto(params: {
  publication: PublishablePublication;
  pageAccessToken: string;
  publicationMediaId: number;
  caption?: string;
  published?: boolean;
}) {
  const endpoint = new URL(
    `${META_GRAPH_BASE}/${getMetaApiVersion()}/${params.publication.connectedAccountPlatformAccountId}/photos`,
  );
  const body = new URLSearchParams({
    access_token: params.pageAccessToken,
    url: buildFacebookImageUrl(params.publicationMediaId),
  });

  if (typeof params.caption === "string") {
    body.set("caption", params.caption);
  }

  if (typeof params.published === "boolean") {
    body.set("published", params.published ? "true" : "false");
  }

  let response: Response;

  try {
    response = await fetch(endpoint.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    });
  } catch {
    throw new RetryablePublishError(
      "The Facebook publishing endpoint could not be reached. A retry has been scheduled.",
      "facebook_publish_network_error",
      null,
    );
  }

  const payload = (await response.json().catch(() => null)) as FacebookCreatePostResponse | null;
  const photoId = payload?.id?.trim() || null;
  const postId = payload?.post_id?.trim() || null;
  const errorCode = payload?.error?.code;

  if (response.ok && (photoId || postId)) {
    return {
      photoId,
      postId,
      payload,
    };
  }

  if (response.status === 401 || errorCode === 102 || errorCode === 190) {
    await markMetaReconnectRequired(params.publication, "expired");

    throw new ReconnectRequiredError(
      buildMetaErrorMessage(
        "Facebook rejected the current Page access token. Reconnect the Meta account to continue publishing.",
        payload as Record<string, unknown> | null,
      ),
      "facebook_page_access_token_rejected",
      payload as Record<string, unknown> | null,
    );
  }

  if (response.status === 429 || response.status >= 500) {
    throw new RetryablePublishError(
      buildMetaErrorMessage(
        "Facebook publishing is temporarily unavailable. A retry has been scheduled.",
        payload as Record<string, unknown> | null,
      ),
      response.status === 429 ? "facebook_rate_limited" : "facebook_publish_retryable",
      payload as Record<string, unknown> | null,
    );
  }

  throw new PermanentPublishError(
    buildMetaErrorMessage(
      "Facebook rejected the photo upload payload.",
      payload as Record<string, unknown> | null,
    ),
    "facebook_publish_rejected",
    payload as Record<string, unknown> | null,
  );
}

async function createFacebookReelUploadSession(params: {
  publication: PublishablePublication;
  pageAccessToken: string;
}) {
  const endpoint = new URL(`${META_GRAPH_BASE}/${getMetaApiVersion()}/me/video_reels`);
  endpoint.searchParams.set("access_token", params.pageAccessToken);
  endpoint.searchParams.set("upload_phase", "start");

  let response: Response;

  try {
    response = await fetch(endpoint.toString(), {
      method: "POST",
    });
  } catch {
    throw new RetryablePublishError(
      "The Facebook video upload session could not be started. A retry has been scheduled.",
      "facebook_video_initialize_network_error",
      null,
    );
  }

  const payload = (await response.json().catch(() => null)) as FacebookCreateReelResponse | null;
  const videoId = payload?.video_id?.trim() || null;
  const uploadUrl = payload?.upload_url?.trim() || null;
  const errorCode = payload?.error?.code;

  if (response.ok && videoId && uploadUrl) {
    return {
      videoId,
      uploadUrl,
      payload,
    };
  }

  if (response.status === 401 || errorCode === 102 || errorCode === 190) {
    await markMetaReconnectRequired(params.publication, "expired");

    throw new ReconnectRequiredError(
      buildMetaErrorMessage(
        "Facebook rejected the current Page access token for video upload. Reconnect the Meta account to continue publishing.",
        payload as Record<string, unknown> | null,
      ),
      "facebook_page_access_token_rejected",
      payload as Record<string, unknown> | null,
    );
  }

  if (response.status === 429 || response.status >= 500) {
    throw new RetryablePublishError(
      buildMetaErrorMessage(
        "Facebook video upload is temporarily unavailable. A retry has been scheduled.",
        payload as Record<string, unknown> | null,
      ),
      response.status === 429 ? "facebook_rate_limited" : "facebook_video_initialize_retryable",
      payload as Record<string, unknown> | null,
    );
  }

  throw new PermanentPublishError(
    buildMetaErrorMessage(
      "Facebook rejected the reel upload initialization request.",
      payload as Record<string, unknown> | null,
    ),
    "facebook_video_initialize_rejected",
    payload as Record<string, unknown> | null,
  );
}

async function uploadHostedFacebookReel(params: {
  publication: PublishablePublication;
  pageAccessToken: string;
  uploadUrl: string;
  publicationMediaId: number;
}) {
  let response: Response;

  try {
    response = await fetch(params.uploadUrl, {
      method: "POST",
      headers: {
        Authorization: `OAuth ${params.pageAccessToken}`,
        file_url: buildFacebookVideoUrl(params.publicationMediaId),
      },
    });
  } catch {
    throw new RetryablePublishError(
      "The Facebook reel upload endpoint could not be reached. A retry has been scheduled.",
      "facebook_video_upload_network_error",
      null,
    );
  }

  const payload = (await response.json().catch(() => null)) as FacebookUploadReelResponse | null;

  if (response.ok) {
    return payload;
  }

  if (response.status === 401 || response.status === 403) {
    await markMetaReconnectRequired(params.publication, "expired");

    throw new ReconnectRequiredError(
      buildMetaErrorMessage(
        "Facebook rejected the Page access token while uploading the reel. Reconnect the Meta account to continue publishing.",
        payload as Record<string, unknown> | null,
      ),
      "facebook_page_access_token_rejected",
      payload as Record<string, unknown> | null,
    );
  }

  if (response.status === 429 || response.status >= 500) {
    throw new RetryablePublishError(
      buildMetaErrorMessage(
        "Facebook reel upload is temporarily unavailable. A retry has been scheduled.",
        payload as Record<string, unknown> | null,
      ),
      response.status === 429 ? "facebook_rate_limited" : "facebook_video_upload_retryable",
      payload as Record<string, unknown> | null,
    );
  }

  throw new PermanentPublishError(
    buildMetaErrorMessage(
      "Facebook rejected the hosted reel upload payload.",
      payload as Record<string, unknown> | null,
    ),
    "facebook_video_upload_rejected",
    payload as Record<string, unknown> | null,
  );
}

async function publishFacebookReel(params: {
  publication: PublishablePublication;
  pageAccessToken: string;
  videoId: string;
}) {
  const endpoint = new URL(`${META_GRAPH_BASE}/${getMetaApiVersion()}/me/video_reels`);
  endpoint.searchParams.set("access_token", params.pageAccessToken);
  endpoint.searchParams.set("video_id", params.videoId);
  endpoint.searchParams.set("upload_phase", "finish");
  endpoint.searchParams.set("video_state", "PUBLISHED");
  endpoint.searchParams.set("description", params.publication.variantBody);

  const title = params.publication.variantTitle?.trim() || params.publication.contentItemTitle?.trim() || null;

  if (title) {
    endpoint.searchParams.set("title", title);
  }

  let response: Response;

  try {
    response = await fetch(endpoint.toString(), {
      method: "POST",
    });
  } catch {
    throw new RetryablePublishError(
      "The Facebook reel publish endpoint could not be reached. A retry has been scheduled.",
      "facebook_video_publish_network_error",
      null,
    );
  }

  const payload = (await response.json().catch(() => null)) as FacebookPublishReelResponse | null;
  const errorCode = payload?.error?.code;

  if (response.ok && payload?.success) {
    return payload;
  }

  if (response.status === 401 || errorCode === 102 || errorCode === 190) {
    await markMetaReconnectRequired(params.publication, "expired");

    throw new ReconnectRequiredError(
      buildMetaErrorMessage(
        "Facebook rejected the current Page access token while publishing the reel. Reconnect the Meta account to continue publishing.",
        payload as Record<string, unknown> | null,
      ),
      "facebook_page_access_token_rejected",
      payload as Record<string, unknown> | null,
    );
  }

  if (response.status === 429 || response.status >= 500) {
    throw new RetryablePublishError(
      buildMetaErrorMessage(
        "Facebook reel publishing is temporarily unavailable. A retry has been scheduled.",
        payload as Record<string, unknown> | null,
      ),
      response.status === 429 ? "facebook_rate_limited" : "facebook_video_publish_retryable",
      payload as Record<string, unknown> | null,
    );
  }

  throw new PermanentPublishError(
    buildMetaErrorMessage(
      "Facebook rejected the reel publish request.",
      payload as Record<string, unknown> | null,
    ),
    "facebook_video_publish_rejected",
    payload as Record<string, unknown> | null,
  );
}

function getFacebookStatusPhaseErrorMessage(
  phaseErrors:
    | {
        errors?: Array<{
          message?: string;
        }>;
      }
    | null
    | undefined,
) {
  return phaseErrors?.errors?.find((error) => typeof error.message === "string" && error.message.trim())
    ?.message;
}

async function fetchFacebookReelStatus(params: {
  publication: PublishablePublication;
  pageAccessToken: string;
  videoId: string;
}) {
  const endpoint = new URL(`${META_GRAPH_BASE}/${getMetaApiVersion()}/${params.videoId}`);
  endpoint.searchParams.set("fields", "status");
  endpoint.searchParams.set("access_token", params.pageAccessToken);

  let response: Response;

  try {
    response = await fetch(endpoint.toString(), {
      method: "GET",
    });
  } catch {
    throw new RetryablePublishError(
      "The Facebook reel status endpoint could not be reached. A retry has been scheduled.",
      "facebook_video_status_network_error",
      null,
    );
  }

  const payload = (await response.json().catch(() => null)) as FacebookReelStatusResponse | null;
  const errorCode = payload?.error?.code;

  if (response.ok && payload?.status) {
    return payload;
  }

  if (response.status === 401 || errorCode === 102 || errorCode === 190) {
    await markMetaReconnectRequired(params.publication, "expired");

    throw new ReconnectRequiredError(
      buildMetaErrorMessage(
        "Facebook rejected the current Page access token while checking reel status. Reconnect the Meta account to continue publishing.",
        payload as Record<string, unknown> | null,
      ),
      "facebook_page_access_token_rejected",
      payload as Record<string, unknown> | null,
    );
  }

  if (response.status === 429 || response.status >= 500) {
    throw new RetryablePublishError(
      buildMetaErrorMessage(
        "Facebook reel status is temporarily unavailable. A retry has been scheduled.",
        payload as Record<string, unknown> | null,
      ),
      response.status === 429 ? "facebook_rate_limited" : "facebook_video_status_retryable",
      payload as Record<string, unknown> | null,
    );
  }

  throw new PermanentPublishError(
    buildMetaErrorMessage(
      "Facebook rejected the reel status lookup.",
      payload as Record<string, unknown> | null,
    ),
    "facebook_video_status_rejected",
    payload as Record<string, unknown> | null,
  );
}

async function waitForFacebookReelPublished(params: {
  publication: PublishablePublication;
  pageAccessToken: string;
  videoId: string;
  pollIntervalMs?: number;
  timeoutMs?: number;
}) {
  const pollIntervalMs = params.pollIntervalMs ?? FACEBOOK_VIDEO_STATUS_POLL_INTERVAL_MS;
  const timeoutMs = params.timeoutMs ?? FACEBOOK_VIDEO_STATUS_TIMEOUT_MS;
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    const payload = await fetchFacebookReelStatus(params);
    const status = payload.status;
    const videoStatus = status?.video_status?.trim().toUpperCase() ?? null;
    const processingStatus = status?.processing_phase?.status?.trim().toUpperCase() ?? null;
    const publishingStatus = status?.publishing_phase?.status?.trim().toUpperCase() ?? null;

    if (videoStatus === "PUBLISHED" || publishingStatus === "COMPLETE") {
      return payload;
    }

    if (
      videoStatus === "ERROR"
      || processingStatus === "ERROR"
      || publishingStatus === "ERROR"
      || videoStatus === "FAILED"
      || processingStatus === "FAILED"
      || publishingStatus === "FAILED"
    ) {
      throw new PermanentPublishError(
        getFacebookStatusPhaseErrorMessage(status?.publishing_phase)
          || getFacebookStatusPhaseErrorMessage(status?.processing_phase)
          || buildMetaErrorMessage(
            "Facebook could not finish processing the selected video.",
            payload as Record<string, unknown> | null,
          ),
        "facebook_video_processing_failed",
        payload as Record<string, unknown> | null,
      );
    }

    await delay(pollIntervalMs);
  }

  throw new RetryablePublishError(
    "Facebook is still processing the selected video. A retry has been scheduled.",
    "facebook_media_processing",
    null,
  );
}

export async function publishFacebookPagePostWithOptionalImage(
  publication: PublishablePublication,
  pageAccessToken: string,
): Promise<PublishResult> {
  const orderedMedia = [...publication.publicationMedia].sort((left, right) => left.sortOrder - right.sortOrder);
  const videoMedia = orderedMedia.filter((media) => media.kind === "video");

  if (videoMedia.length > 0) {
    if (orderedMedia.length !== 1 || videoMedia.length !== 1) {
      throw new PermanentPublishError(
        "Facebook publishing currently supports exactly one attached video or multiple attached images per post.",
        "facebook_video_count_unsupported",
      );
    }

    const [video] = videoMedia;

    if (!video || !video.mimeType.startsWith("video/") || (video.mimeType !== "video/mp4" && video.mimeType !== "video/quicktime")) {
      throw new PermanentPublishError(
        "Facebook publishing currently supports MP4 or MOV video attachments only.",
        "facebook_video_kind_unsupported",
      );
    }

    const createReelResult = await createFacebookReelUploadSession({
      publication,
      pageAccessToken,
    });
    const uploadHostedReelResult = await uploadHostedFacebookReel({
      publication,
      pageAccessToken,
      uploadUrl: createReelResult.uploadUrl,
      publicationMediaId: video.id,
    });
    const publishReelResult = await publishFacebookReel({
      publication,
      pageAccessToken,
      videoId: createReelResult.videoId,
    });
    const reelStatus = await waitForFacebookReelPublished({
      publication,
      pageAccessToken,
      videoId: createReelResult.videoId,
    });

    return {
      externalPostId: publishReelResult.post_id?.trim() || createReelResult.videoId,
      platformResponse: {
        createReel: createReelResult.payload as Record<string, unknown> | null,
        uploadHostedReel: (uploadHostedReelResult ?? null) as Record<string, unknown> | null,
        publishReel: (publishReelResult ?? null) as Record<string, unknown> | null,
        reelStatus: reelStatus as Record<string, unknown> | null,
      },
    };
  }

  for (const image of orderedMedia) {
    if (image.kind !== "image" || !image.mimeType.startsWith("image/")) {
      throw new PermanentPublishError(
        "Facebook image publishing currently supports image attachments only.",
        "facebook_image_kind_unsupported",
      );
    }
  }

  if (orderedMedia.length === 1) {
    const [image] = orderedMedia;
    const result = await uploadFacebookPhoto({
      publication,
      pageAccessToken,
      publicationMediaId: image.id,
      caption: publication.variantBody,
    });

    return {
      externalPostId: result.postId || result.photoId || "",
      platformResponse: (result.payload ?? null) as Record<string, unknown> | null,
    };
  }

  const endpoint = new URL(
    `${META_GRAPH_BASE}/${getMetaApiVersion()}/${publication.connectedAccountPlatformAccountId}/feed`,
  );
  const body = new URLSearchParams({
    access_token: pageAccessToken,
    message: publication.variantBody,
  });

  let uploadedPhotos: Array<Record<string, unknown>> = [];

  if (orderedMedia.length > 1) {
    uploadedPhotos = (
      await Promise.all(
        orderedMedia.map(async (image, index) => {
          const uploadedPhoto = await uploadFacebookPhoto({
            publication,
            pageAccessToken,
            publicationMediaId: image.id,
            published: false,
          });

          if (!uploadedPhoto.photoId) {
            throw new PermanentPublishError(
              "Facebook accepted the photo upload but did not return a reusable media ID for the post.",
              "facebook_publish_rejected",
              uploadedPhoto.payload as Record<string, unknown> | null,
            );
          }

          body.set(
            `attached_media[${index}]`,
            JSON.stringify({ media_fbid: uploadedPhoto.photoId }),
          );

          return uploadedPhoto.payload as Record<string, unknown>;
        }),
      )
    );
  }

  let response: Response;

  try {
    response = await fetch(endpoint.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    });
  } catch {
    throw new RetryablePublishError(
      "The Facebook publishing endpoint could not be reached. A retry has been scheduled.",
      "facebook_publish_network_error",
      null,
    );
  }

  const payload = (await response.json().catch(() => null)) as FacebookCreatePostResponse | null;
  const externalPostId = payload?.id || payload?.post_id || null;
  const errorCode = payload?.error?.code;

  if (response.ok && externalPostId) {
    return {
      externalPostId,
      platformResponse:
        uploadedPhotos.length > 0
          ? {
              uploadedPhotos,
              post: payload as Record<string, unknown> | null,
            }
          : (payload as Record<string, unknown> | null),
    };
  }

  if (response.status === 401 || errorCode === 102 || errorCode === 190) {
    await markMetaReconnectRequired(publication, "expired");

    throw new ReconnectRequiredError(
      buildMetaErrorMessage(
        "Facebook rejected the current Page access token. Reconnect the Meta account to continue publishing.",
        payload as Record<string, unknown> | null,
      ),
      "facebook_page_access_token_rejected",
      payload as Record<string, unknown> | null,
    );
  }

  if (response.status === 429 || response.status >= 500) {
    throw new RetryablePublishError(
      buildMetaErrorMessage(
        "Facebook publishing is temporarily unavailable. A retry has been scheduled.",
        payload as Record<string, unknown> | null,
      ),
      response.status === 429 ? "facebook_rate_limited" : "facebook_publish_retryable",
      payload as Record<string, unknown> | null,
    );
  }

  throw new PermanentPublishError(
    buildMetaErrorMessage(
      "Facebook rejected the Page post payload.",
      payload as Record<string, unknown> | null,
    ),
    "facebook_publish_rejected",
    payload as Record<string, unknown> | null,
  );
}

function hasFacebookVideoMedia(publication: PublishablePublication) {
  return publication.publicationMedia.some((media) => media.kind === "video");
}

function isFacebookPreparationState(
  value: Record<string, unknown> | null | undefined,
): value is FacebookPreparationState {
  return (
    !!value
    && value.mode === "prepared_video"
    && typeof value.videoId === "string"
    && value.videoId.trim().length > 0
    && (value.createReel === null
      || (typeof value.createReel === "object" && !Array.isArray(value.createReel)))
    && (value.uploadHostedReel === null
      || (typeof value.uploadHostedReel === "object" && !Array.isArray(value.uploadHostedReel)))
  );
}

export async function prepareFacebookVideoPost(
  publication: PublishablePublication,
  pageAccessToken: string,
): Promise<PublishPreparationResult> {
  const orderedMedia = [...publication.publicationMedia].sort((left, right) => left.sortOrder - right.sortOrder);
  const videoMedia = orderedMedia.filter((media) => media.kind === "video");

  if (orderedMedia.length !== 1 || videoMedia.length !== 1) {
    throw new PermanentPublishError(
      "Facebook early preparation currently supports exactly one attached video.",
      "facebook_preparation_not_supported",
    );
  }

  const [video] = videoMedia;

  if (!video || !video.mimeType.startsWith("video/") || (video.mimeType !== "video/mp4" && video.mimeType !== "video/quicktime")) {
    throw new PermanentPublishError(
      "Facebook publishing currently supports MP4 or MOV video attachments only.",
      "facebook_video_kind_unsupported",
    );
  }

  const createReelResult = await createFacebookReelUploadSession({
    publication,
    pageAccessToken,
  });
  const uploadHostedReelResult = await uploadHostedFacebookReel({
    publication,
    pageAccessToken,
    uploadUrl: createReelResult.uploadUrl,
    publicationMediaId: video.id,
  });

  return {
    preparationState: {
      mode: "prepared_video",
      videoId: createReelResult.videoId,
      createReel: createReelResult.payload as Record<string, unknown> | null,
      uploadHostedReel: (uploadHostedReelResult ?? null) as Record<string, unknown> | null,
    },
  };
}

export async function publishPreparedFacebookVideoPost(
  publication: PublishablePublication,
  pageAccessToken: string,
): Promise<PublishResult> {
  const preparationState = publication.publicationPreparation ?? null;

  if (!isFacebookPreparationState(preparationState)) {
    throw new PermanentPublishError(
      "Facebook media preparation is missing or invalid for this scheduled post.",
      "facebook_preparation_missing",
    );
  }

  const publishReelResult = await publishFacebookReel({
    publication,
    pageAccessToken,
    videoId: preparationState.videoId,
  });
  const reelStatus = await waitForFacebookReelPublished({
    publication,
    pageAccessToken,
    videoId: preparationState.videoId,
  });

  return {
    externalPostId: publishReelResult.post_id?.trim() || preparationState.videoId,
    platformResponse: {
      createReel: preparationState.createReel,
      uploadHostedReel: preparationState.uploadHostedReel,
      publishReel: (publishReelResult ?? null) as Record<string, unknown> | null,
      reelStatus: reelStatus as Record<string, unknown> | null,
    },
  };
}

export class FacebookPublishingAdapter implements PublishingAdapter {
  canPrepareBeforeScheduledTime(publication: PublishablePublication) {
    return hasFacebookVideoMedia(publication);
  }

  async prepare(publication: PublishablePublication): Promise<PublishPreparationResult> {
    if (!publication.variantBody.trim()) {
      throw new PermanentPublishError(
        "Facebook Page posts require text content.",
        "facebook_text_missing",
      );
    }

    const pageAccessToken = getPageAccessToken(publication);

    if (!pageAccessToken) {
      await markMetaReconnectRequired(publication, "expired");

      throw new ReconnectRequiredError(
        "The connected Facebook Page no longer has a usable Page access token. Reconnect Meta to continue publishing.",
        "facebook_page_access_token_missing",
      );
    }

    return prepareFacebookVideoPost(publication, pageAccessToken);
  }

  async publishPrepared(publication: PublishablePublication): Promise<PublishResult> {
    if (!publication.variantBody.trim()) {
      throw new PermanentPublishError(
        "Facebook Page posts require text content.",
        "facebook_text_missing",
      );
    }

    const pageAccessToken = getPageAccessToken(publication);

    if (!pageAccessToken) {
      await markMetaReconnectRequired(publication, "expired");

      throw new ReconnectRequiredError(
        "The connected Facebook Page no longer has a usable Page access token. Reconnect Meta to continue publishing.",
        "facebook_page_access_token_missing",
      );
    }

    const result = await publishPreparedFacebookVideoPost(publication, pageAccessToken);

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

  async publish(publication: PublishablePublication): Promise<PublishResult> {
    if (!publication.variantBody.trim()) {
      throw new PermanentPublishError(
        "Facebook Page posts require text content.",
        "facebook_text_missing",
      );
    }

    const pageAccessToken = getPageAccessToken(publication);

    if (!pageAccessToken) {
      await markMetaReconnectRequired(publication, "expired");

      throw new ReconnectRequiredError(
        "The connected Facebook Page no longer has a usable Page access token. Reconnect Meta to continue publishing.",
        "facebook_page_access_token_missing",
      );
    }

    const result = await publishFacebookPagePostWithOptionalImage(publication, pageAccessToken);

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
