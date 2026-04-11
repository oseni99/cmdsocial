import { setTimeout as delay } from "node:timers/promises";

import { eq } from "drizzle-orm";
import sharp from "sharp";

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

const X_POST_ENDPOINT = "https://api.x.com/2/tweets";
const X_TOKEN_ENDPOINT = "https://api.x.com/2/oauth2/token";
const X_MEDIA_UPLOAD_ROOT_ENDPOINT = "https://api.x.com/2/media/upload";
const X_MEDIA_UPLOAD_INITIALIZE_ENDPOINT = "https://api.x.com/2/media/upload/initialize";
const TOKEN_REFRESH_SKEW_MS = 5 * 60 * 1000;
const X_MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const X_MAX_MEDIA_COUNT = 4;
const X_IMAGE_COMPRESSION_QUALITIES = [82, 72, 62, 52, 42];
const X_IMAGE_COMPRESSION_SCALES = [1, 0.85, 0.7, 0.55];
const DEFAULT_X_MEDIA_STATUS_POLL_INTERVAL_MS = 1_000;
const DEFAULT_X_MEDIA_STATUS_TIMEOUT_MS = 30_000;

type XTokenResponse = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  token_type?: string;
  scope?: string;
  error?: string;
  error_description?: string;
};

type XCreatePostResponse = {
  data?: {
    id?: string;
    text?: string;
  };
  errors?: Array<{
    title?: string;
    type?: string;
    detail?: string;
    status?: number;
  }>;
};

type XMediaUploadResponse = {
  data?: {
    id?: string;
    media_key?: string;
    size?: number;
    expires_after_secs?: number;
    processing_info?: {
      state?: string;
      check_after_secs?: number;
      progress_percent?: number;
    };
  };
  errors?: Array<{
    title?: string;
    type?: string;
    detail?: string;
    status?: number;
  }>;
};

type XMediaAppendResponse = {
  data?: {
    expires_at?: number;
  };
  errors?: Array<{
    title?: string;
    type?: string;
    detail?: string;
    status?: number;
  }>;
};

function getXClientConfig() {
  return {
    clientId: process.env.X_CLIENT_ID?.trim() || null,
    clientSecret: process.env.X_CLIENT_SECRET?.trim() || null,
  };
}

function buildErrorMessage(
  fallback: string,
  payload?:
    | XTokenResponse
    | XCreatePostResponse
    | XMediaUploadResponse
    | XMediaAppendResponse
    | null,
) {
  if (!payload) {
    return fallback;
  }

  if ("errors" in payload && Array.isArray(payload.errors) && payload.errors[0]) {
    return payload.errors[0].detail || payload.errors[0].title || fallback;
  }

  if ("error_description" in payload && payload.error_description) {
    return payload.error_description;
  }

  if ("error" in payload && payload.error) {
    return payload.error;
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

async function markAuthorizationReconnectRequired(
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
      updatedAt: now,
    })
    .where(eq(connectedAccounts.providerAuthorizationId, publication.authorizationId));
}

async function refreshXAccessToken(publication: PublishablePublication) {
  const refreshToken = publication.refreshToken?.trim();

  if (!refreshToken) {
    await markAuthorizationReconnectRequired(publication, "expired");

    throw new ReconnectRequiredError(
      "The X connection does not have a refresh token. Reconnect the account to continue publishing.",
      "x_refresh_token_missing",
    );
  }

  const { clientId, clientSecret } = getXClientConfig();

  if (!clientId) {
    throw new ReconnectRequiredError(
      "X_CLIENT_ID is missing. Add it before attempting to refresh X access tokens.",
      "x_client_id_missing",
    );
  }

  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  });

  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
  };

  if (clientSecret) {
    const basicToken = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
    headers.Authorization = `Basic ${basicToken}`;
  } else {
    body.set("client_id", clientId);
  }

  let response: Response;

  try {
    response = await fetch(X_TOKEN_ENDPOINT, {
      method: "POST",
      headers,
      body,
    });
  } catch {
    throw new RetryablePublishError(
      "The X token endpoint could not be reached. A retry will be attempted.",
      "x_token_endpoint_unreachable",
      null,
    );
  }

  const payload = (await response.json().catch(() => null)) as XTokenResponse | null;

  if (!response.ok || !payload?.access_token) {
    if (response.status === 400 || response.status === 401) {
      await markAuthorizationReconnectRequired(publication, "revoked");

      throw new ReconnectRequiredError(
        buildErrorMessage(
          "X rejected the refresh token. Reconnect the account to continue publishing.",
          payload,
        ),
        "x_refresh_rejected",
        payload as Record<string, unknown> | null,
      );
    }

    if (response.status === 429 || response.status >= 500) {
      throw new RetryablePublishError(
        buildErrorMessage(
          "The X token endpoint is temporarily unavailable. A retry has been scheduled.",
          payload,
        ),
        "x_token_refresh_retryable",
        payload as Record<string, unknown> | null,
      );
    }

    throw new PermanentPublishError(
      buildErrorMessage("X token refresh failed unexpectedly.", payload),
      "x_token_refresh_failed",
      payload as Record<string, unknown> | null,
    );
  }

  const tokenExpiresAt =
    typeof payload.expires_in === "number"
      ? new Date(Date.now() + payload.expires_in * 1000)
      : publication.tokenExpiresAt;

  await updateAuthorization(publication.authorizationId, {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token ?? refreshToken,
    tokenExpiresAt,
    status: "active",
    lastValidatedAt: new Date(),
  });

  await updateConnectedAccount(publication.connectedAccountId, {
    status: "active",
    lastValidatedAt: new Date(),
  });

  return payload.access_token;
}

async function uploadSingleXMedia(
  publication: PublishablePublication,
  accessToken: string,
  media: PublishablePublication["publicationMedia"][number],
  options?: {
    statusPollIntervalMs?: number;
    statusTimeoutMs?: number;
  },
) {
  async function compressImageForX(bytes: Buffer) {
    let metadata: sharp.Metadata;

    try {
      metadata = await sharp(bytes, { animated: false }).metadata();
    } catch {
      return null;
    }

    const baseWidth = metadata.width ?? null;
    const baseHeight = metadata.height ?? null;
    const shouldFlatten = metadata.hasAlpha === true;

    for (const scale of X_IMAGE_COMPRESSION_SCALES) {
      const targetWidth =
        baseWidth && baseHeight
          ? Math.max(1, Math.round(baseWidth * scale))
          : null;

      for (const quality of X_IMAGE_COMPRESSION_QUALITIES) {
        let pipeline = sharp(bytes, { animated: false }).rotate();

        if (targetWidth && targetWidth < (baseWidth ?? targetWidth)) {
          pipeline = pipeline.resize({
            width: targetWidth,
            withoutEnlargement: true,
          });
        }

        if (shouldFlatten) {
          pipeline = pipeline.flatten({ background: "#ffffff" });
        }

        const compressedBytes = await pipeline
          .jpeg({
            quality,
            mozjpeg: true,
          })
          .toBuffer();

        if (compressedBytes.byteLength <= X_MAX_IMAGE_BYTES) {
          return {
            bytes: compressedBytes,
            mimeType: "image/jpeg" as const,
          };
        }
      }
    }

    return null;
  }

  const mediaKindLabel =
    media.kind === "video" && media.mimeType === "video/mp4"
      ? "video"
      : media.kind === "image" && media.mimeType.startsWith("image/")
        ? "image"
        : null;

  if (!mediaKindLabel) {
    throw new PermanentPublishError(
      "X publishing currently supports image attachments and MP4 video attachments only.",
      media.kind === "video" ? "x_video_kind_unsupported" : "x_image_kind_unsupported",
    );
  }

  const mediaCategory = mediaKindLabel === "video" ? "tweet_video" : "tweet_image";
  const originalBytes = await getMediaStorage().read(media.storageKey);

  if (!originalBytes) {
    throw new PermanentPublishError(
      `The scheduled X ${mediaKindLabel} snapshot could not be found. Re-upload the ${mediaKindLabel} and schedule the post again.`,
      "x_media_snapshot_missing",
    );
  }

  let bytes = originalBytes;
  let uploadMimeType = media.mimeType;

  if (mediaKindLabel === "image" && bytes.byteLength > X_MAX_IMAGE_BYTES) {
    const compressedImage = await compressImageForX(bytes);

    if (!compressedImage) {
      throw new PermanentPublishError(
        "X could not compress one of the selected images under the 5MB upload limit. Resize or compress the image and try again.",
        "x_image_too_large",
      );
    }

    bytes = compressedImage.bytes;
    uploadMimeType = compressedImage.mimeType;
  }

  let initializeResponse: Response;

  try {
    initializeResponse = await fetch(X_MEDIA_UPLOAD_INITIALIZE_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        media_category: mediaCategory,
        media_type: uploadMimeType,
        total_bytes: bytes.byteLength,
      }),
    });
  } catch {
    throw new RetryablePublishError(
      "The X media initialize endpoint could not be reached. A retry has been scheduled.",
      "x_media_upload_network_error",
      null,
    );
  }

  const initializePayload = (await initializeResponse.json().catch(() => null)) as XMediaUploadResponse | null;
  const mediaId = initializePayload?.data?.id ?? null;

  if (initializeResponse.status === 401) {
    await markAuthorizationReconnectRequired(publication, "expired");

    throw new ReconnectRequiredError(
      buildErrorMessage(
        "X rejected the current access token during media upload initialization. Reconnect the account and retry the post.",
        initializePayload,
      ),
      "x_media_access_token_rejected",
      initializePayload as Record<string, unknown> | null,
    );
  }

  if (initializeResponse.status === 429 || initializeResponse.status >= 500) {
    throw new RetryablePublishError(
      buildErrorMessage(
        "X media upload initialization is temporarily unavailable. A retry has been scheduled.",
        initializePayload,
      ),
      initializeResponse.status === 429 ? "x_rate_limited" : "x_media_upload_retryable",
      initializePayload as Record<string, unknown> | null,
    );
  }

  if (!initializeResponse.ok || !mediaId) {
    throw new PermanentPublishError(
      buildErrorMessage(`X rejected the ${mediaKindLabel} upload initialization payload.`, initializePayload),
      "x_media_upload_rejected",
      initializePayload as Record<string, unknown> | null,
    );
  }

  let appendResponse: Response;

  try {
    appendResponse = await fetch(`${X_MEDIA_UPLOAD_ROOT_ENDPOINT}/${encodeURIComponent(mediaId)}/append`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        media: bytes.toString("base64"),
        segment_index: 0,
      }),
    });
  } catch {
    throw new RetryablePublishError(
      "The X media append endpoint could not be reached. A retry has been scheduled.",
      "x_media_upload_network_error",
      null,
    );
  }

  const appendPayload = (await appendResponse.json().catch(() => null)) as XMediaAppendResponse | null;

  if (appendResponse.status === 401) {
    await markAuthorizationReconnectRequired(publication, "expired");

    throw new ReconnectRequiredError(
      buildErrorMessage(
        "X rejected the current access token during media upload append. Reconnect the account and retry the post.",
        appendPayload,
      ),
      "x_media_access_token_rejected",
      appendPayload as Record<string, unknown> | null,
    );
  }

  if (appendResponse.status === 429 || appendResponse.status >= 500) {
    throw new RetryablePublishError(
      buildErrorMessage(
        "X media upload append is temporarily unavailable. A retry has been scheduled.",
        appendPayload,
      ),
      appendResponse.status === 429 ? "x_rate_limited" : "x_media_upload_retryable",
      appendPayload as Record<string, unknown> | null,
    );
  }

  if (!appendResponse.ok) {
    throw new PermanentPublishError(
      buildErrorMessage(`X rejected the ${mediaKindLabel} upload append payload.`, appendPayload),
      "x_media_upload_rejected",
      appendPayload as Record<string, unknown> | null,
    );
  }

  let finalizeResponse: Response;

  try {
    finalizeResponse = await fetch(`${X_MEDIA_UPLOAD_ROOT_ENDPOINT}/${encodeURIComponent(mediaId)}/finalize`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch {
    throw new RetryablePublishError(
      "The X media finalize endpoint could not be reached. A retry has been scheduled.",
      "x_media_upload_network_error",
      null,
    );
  }

  let finalizePayload = (await finalizeResponse.json().catch(() => null)) as XMediaUploadResponse | null;

  if (finalizeResponse.status === 401) {
    await markAuthorizationReconnectRequired(publication, "expired");

    throw new ReconnectRequiredError(
      buildErrorMessage(
        "X rejected the current access token during media upload finalize. Reconnect the account and retry the post.",
        finalizePayload,
      ),
      "x_media_access_token_rejected",
      finalizePayload as Record<string, unknown> | null,
    );
  }

  if (finalizeResponse.status === 429 || finalizeResponse.status >= 500) {
    throw new RetryablePublishError(
      buildErrorMessage(
        "X media finalize is temporarily unavailable. A retry has been scheduled.",
        finalizePayload,
      ),
      finalizeResponse.status === 429 ? "x_rate_limited" : "x_media_upload_retryable",
      finalizePayload as Record<string, unknown> | null,
    );
  }

  if (!finalizeResponse.ok) {
    throw new PermanentPublishError(
      buildErrorMessage(`X rejected the ${mediaKindLabel} upload finalize payload.`, finalizePayload),
      "x_media_upload_rejected",
      finalizePayload as Record<string, unknown> | null,
    );
  }

  const statusPollIntervalMs = options?.statusPollIntervalMs ?? DEFAULT_X_MEDIA_STATUS_POLL_INTERVAL_MS;
  const statusTimeoutMs = options?.statusTimeoutMs ?? DEFAULT_X_MEDIA_STATUS_TIMEOUT_MS;
  const processingInfo = finalizePayload?.data?.processing_info;

  if (processingInfo?.state === "failed") {
    throw new PermanentPublishError(
      `X failed to process the uploaded ${mediaKindLabel}.`,
      "x_media_processing_failed",
      finalizePayload as Record<string, unknown> | null,
    );
  }

  if (processingInfo && processingInfo.state !== "succeeded") {
    const deadline = Date.now() + statusTimeoutMs;

    while (Date.now() < deadline) {
      const waitMs = Math.max(
        statusPollIntervalMs,
        (processingInfo.check_after_secs ?? 0) * 1000,
      );

      if (waitMs > 0) {
        await delay(waitMs);
      }

      let statusResponse: Response;

      try {
        const statusUrl = new URL(X_MEDIA_UPLOAD_ROOT_ENDPOINT);
        statusUrl.searchParams.set("command", "STATUS");
        statusUrl.searchParams.set("media_id", mediaId);

        statusResponse = await fetch(statusUrl.toString(), {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        });
      } catch {
        throw new RetryablePublishError(
          "The X media status endpoint could not be reached. A retry has been scheduled.",
          "x_media_upload_network_error",
          null,
        );
      }

      const statusPayload = (await statusResponse.json().catch(() => null)) as XMediaUploadResponse | null;

      if (statusResponse.status === 401) {
        await markAuthorizationReconnectRequired(publication, "expired");

        throw new ReconnectRequiredError(
          buildErrorMessage(
            "X rejected the current access token during media status polling. Reconnect the account and retry the post.",
            statusPayload,
          ),
          "x_media_access_token_rejected",
          statusPayload as Record<string, unknown> | null,
        );
      }

      if (statusResponse.status === 429 || statusResponse.status >= 500) {
        throw new RetryablePublishError(
          buildErrorMessage(
            "X media status polling is temporarily unavailable. A retry has been scheduled.",
            statusPayload,
          ),
          statusResponse.status === 429 ? "x_rate_limited" : "x_media_upload_retryable",
          statusPayload as Record<string, unknown> | null,
        );
      }

      if (!statusResponse.ok) {
        throw new PermanentPublishError(
          buildErrorMessage("X rejected the media status request.", statusPayload),
          "x_media_upload_rejected",
          statusPayload as Record<string, unknown> | null,
        );
      }

      finalizePayload = statusPayload;

      const state = statusPayload?.data?.processing_info?.state;

      if (!state || state === "succeeded") {
        break;
      }

      if (state === "failed") {
        throw new PermanentPublishError(
          `X failed to process the uploaded ${mediaKindLabel}.`,
          "x_media_processing_failed",
          statusPayload as Record<string, unknown> | null,
        );
      }
    }

    const finalState = finalizePayload?.data?.processing_info?.state;

    if (finalState && finalState !== "succeeded") {
      throw new RetryablePublishError(
        `X is still processing the uploaded ${mediaKindLabel}. A retry has been scheduled.`,
        "x_media_processing_pending",
        finalizePayload as Record<string, unknown> | null,
      );
    }
  }

  return {
    mediaId,
    platformResponse: {
      initialize: initializePayload,
      append: appendPayload,
      finalize: finalizePayload,
    },
  };
}

async function uploadXMedia(
  publication: PublishablePublication,
  accessToken: string,
  options?: {
    statusPollIntervalMs?: number;
    statusTimeoutMs?: number;
  },
) {
  const orderedMedia = [...publication.publicationMedia].sort((left, right) => left.sortOrder - right.sortOrder);

  if (orderedMedia.length === 0) {
    return [];
  }

  if (orderedMedia.length > X_MAX_MEDIA_COUNT) {
    throw new PermanentPublishError(
      "X publishing currently supports up to four total attached media items per post.",
      "x_media_count_unsupported",
    );
  }

  const uploads: Array<Awaited<ReturnType<typeof uploadSingleXMedia>>> = [];

  for (const media of orderedMedia) {
    uploads.push(await uploadSingleXMedia(publication, accessToken, media, options));
  }

  return uploads;
}

async function sendXPost(
  publication: PublishablePublication,
  accessToken: string,
  mediaIds?: string[],
) {
  let response: Response;

  const requestBody: Record<string, unknown> = {
    text: publication.variantBody,
  };

  if (mediaIds?.length) {
    requestBody.media = {
      media_ids: mediaIds,
    };
  }

  try {
    response = await fetch(X_POST_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(requestBody),
    });
  } catch {
    throw new RetryablePublishError(
      "The X publishing endpoint could not be reached. A retry has been scheduled.",
      "x_publish_network_error",
      null,
    );
  }

  const payload = (await response.json().catch(() => null)) as XCreatePostResponse | null;

  if (response.ok && payload?.data?.id) {
    await updateAuthorization(publication.authorizationId, {
      status: "active",
      lastValidatedAt: new Date(),
    });

    await updateConnectedAccount(publication.connectedAccountId, {
      status: "active",
      lastValidatedAt: new Date(),
    });

    return {
      externalPostId: payload.data.id,
      platformResponse: payload as Record<string, unknown>,
    };
  }

  if (response.status === 401) {
    await markAuthorizationReconnectRequired(publication, "expired");

    throw new ReconnectRequiredError(
      buildErrorMessage("X rejected the current access token. Reconnect is required.", payload),
      "x_access_token_rejected",
      payload as Record<string, unknown> | null,
    );
  }

  if (response.status === 429 || response.status >= 500) {
    throw new RetryablePublishError(
      buildErrorMessage(
        "X is temporarily unavailable or rate-limited the request. A retry has been scheduled.",
        payload,
      ),
      response.status === 429 ? "x_rate_limited" : "x_publish_retryable",
      payload as Record<string, unknown> | null,
    );
  }

  throw new PermanentPublishError(
    buildErrorMessage("X rejected the post payload.", payload),
    "x_publish_rejected",
    payload as Record<string, unknown> | null,
  );
}

export async function publishXPostWithOptionalImage(
  publication: PublishablePublication,
  accessToken: string,
  options?: {
    statusPollIntervalMs?: number;
    statusTimeoutMs?: number;
  },
) {
  if (publication.publicationMedia.length === 0) {
    return sendXPost(publication, accessToken);
  }

  const uploads = await uploadXMedia(publication, accessToken, options);
  const post = await sendXPost(
    publication,
    accessToken,
    uploads.map((upload) => upload.mediaId),
  );

  return {
    externalPostId: post.externalPostId,
    platformResponse: {
      uploads: uploads.map((upload) => upload.platformResponse),
      post: post.platformResponse,
    },
  } satisfies PublishResult;
}

export class XPublishingAdapter implements PublishingAdapter {
  async publish(publication: PublishablePublication): Promise<PublishResult> {
    if (!publication.variantBody.trim()) {
      throw new PermanentPublishError("X posts require text content.", "x_text_missing");
    }

    if (
      publication.connectedAccountStatus === "disconnected" ||
      publication.connectedAccountStatus === "error"
    ) {
      throw new ReconnectRequiredError(
        "The X account is not currently available. Reconnect the account to continue publishing.",
        "x_account_unavailable",
      );
    }

    let accessToken = publication.accessToken?.trim() || null;
    const tokenExpiresSoon =
      publication.tokenExpiresAt instanceof Date
        ? publication.tokenExpiresAt.getTime() <= Date.now() + TOKEN_REFRESH_SKEW_MS
        : false;

    if (
      !accessToken ||
      tokenExpiresSoon ||
      publication.authorizationStatus === "expired" ||
      publication.connectedAccountStatus === "reconnect_needed"
    ) {
      accessToken = await refreshXAccessToken(publication);
    }

    if (
      publication.authorizationStatus === "revoked" ||
      publication.authorizationStatus === "error"
    ) {
      throw new ReconnectRequiredError(
        "The X connection has been revoked. Reconnect the account to continue publishing.",
        "x_connection_revoked",
      );
    }

    try {
      return await publishXPostWithOptionalImage(publication, accessToken);
    } catch (error) {
      if (
        error instanceof ReconnectRequiredError &&
        publication.refreshToken &&
        (error.code === "x_access_token_rejected" || error.code === "x_media_access_token_rejected")
      ) {
        const refreshedAccessToken = await refreshXAccessToken(publication);
        return publishXPostWithOptionalImage(publication, refreshedAccessToken);
      }

      throw error;
    }
  }
}
