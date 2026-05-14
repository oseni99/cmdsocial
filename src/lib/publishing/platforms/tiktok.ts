import { eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { connectedAccounts, providerAuthorizations } from "@/lib/db/schema";
import {
  buildSignedPublicationMediaUrl,
  buildSignedTikTokPublicationPhotoUrl,
} from "@/lib/media/publication-media";
import {
  isTikTokPhotoAutoAddMusicEnabled,
  normalizeVariantSettings,
} from "@/lib/content/variant-settings";
import { getMediaStorage } from "@/lib/media/storage";
import { normalizeTikTokVideoForUpload } from "@/lib/media/video-normalization";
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

const TIKTOK_TOKEN_ENDPOINT = "https://open.tiktokapis.com/v2/oauth/token/";
const TIKTOK_CREATOR_INFO_ENDPOINT = "https://open.tiktokapis.com/v2/post/publish/creator_info/query/";
const TIKTOK_VIDEO_INIT_ENDPOINT = "https://open.tiktokapis.com/v2/post/publish/video/init/";
const TIKTOK_CONTENT_INIT_ENDPOINT = "https://open.tiktokapis.com/v2/post/publish/content/init/";
const TIKTOK_STATUS_FETCH_ENDPOINT = "https://open.tiktokapis.com/v2/post/publish/status/fetch/";
const TIKTOK_TOKEN_REFRESH_SKEW_MS = 5 * 60 * 1000;
const TIKTOK_MAX_CAPTION_LENGTH = 2200;
const TIKTOK_MAX_PHOTO_DESCRIPTION_LENGTH = 4_000;
const TIKTOK_MAX_PHOTO_TITLE_LENGTH = 90;
const TIKTOK_MAX_PHOTO_COUNT = 35;
const TIKTOK_MAX_PHOTO_BYTE_SIZE = 20 * 1024 * 1024;
const TIKTOK_STATUS_POLL_INTERVAL_MS = 2_000;
const TIKTOK_STATUS_POLL_TIMEOUT_MS = 2 * 60 * 1000;

type TikTokTokenResponse = {
  access_token?: string;
  expires_in?: number;
  open_id?: string;
  refresh_expires_in?: number;
  refresh_token?: string;
  scope?: string;
  token_type?: string;
  error?: string;
  error_description?: string;
  log_id?: string;
};

type TikTokApiError = {
  code?: string;
  message?: string;
  log_id?: string;
};

type TikTokCreatorInfoResponse = {
  data?: {
    creator_avatar_url?: string;
    creator_username?: string;
    creator_nickname?: string;
    privacy_level_options?: string[];
    comment_disabled?: boolean;
    duet_disabled?: boolean;
    stitch_disabled?: boolean;
    max_video_post_duration_sec?: number;
  };
  error?: TikTokApiError;
};

type TikTokVideoInitResponse = {
  data?: {
    post_id?: string;
    publish_id?: string;
    upload_url?: string;
    need_chunked_upload?: boolean;
  };
  error?: TikTokApiError;
};

type TikTokPhotoInitResponse = {
  data?: {
    publish_id?: string;
  };
  error?: TikTokApiError;
};

type TikTokUploadResponse = {
  data?: {
    publish_id?: string;
    upload_url?: string;
  };
  error?: TikTokApiError;
};

type TikTokStatusFetchResponse = {
  data?: {
    status?:
      | "PROCESSING_UPLOAD"
      | "PROCESSING_DOWNLOAD"
      | "SEND_TO_USER_INBOX"
      | "PUBLISH_COMPLETE"
      | "FAILED";
    fail_reason?: string;
    publicaly_available_post_id?: Array<string | number>;
    uploaded_bytes?: number;
    downloaded_bytes?: number;
  };
  error?: TikTokApiError;
};

type TikTokCreatorInfo = NonNullable<TikTokCreatorInfoResponse["data"]>;

function getTikTokClientConfig() {
  return {
    clientKey: process.env.TIKTOK_CLIENT_KEY?.trim() || null,
    clientSecret: process.env.TIKTOK_CLIENT_SECRET?.trim() || null,
  };
}

function buildTikTokErrorMessage(
  fallback: string,
  payload?:
    | TikTokTokenResponse
    | TikTokCreatorInfoResponse
    | TikTokVideoInitResponse
    | TikTokUploadResponse
    | TikTokStatusFetchResponse
    | null,
) {
  if (
    payload &&
    "error_description" in payload &&
    typeof payload.error_description === "string" &&
    payload.error_description.trim()
  ) {
    return payload.error_description;
  }

  if (
    payload?.error &&
    typeof payload.error === "object" &&
    typeof payload.error.message === "string" &&
    payload.error.message.trim()
  ) {
    return payload.error.message;
  }

  return fallback;
}

function getTikTokErrorCode(
  payload?:
    | TikTokTokenResponse
    | TikTokCreatorInfoResponse
    | TikTokVideoInitResponse
    | TikTokUploadResponse
    | TikTokStatusFetchResponse
    | null,
) {
  if (!payload) {
    return null;
  }

  if ("error" in payload && typeof payload.error === "string" && payload.error.trim()) {
    return payload.error;
  }

  if (
    payload.error &&
    typeof payload.error === "object" &&
    typeof payload.error.code === "string" &&
    payload.error.code.trim()
  ) {
    return payload.error.code;
  }

  return null;
}

function sleep(ms: number) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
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

async function markTikTokReconnectRequired(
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

function shouldRefreshAccessToken(publication: PublishablePublication) {
  if (!publication.accessToken) {
    return true;
  }

  if (!publication.tokenExpiresAt) {
    return false;
  }

  return publication.tokenExpiresAt.getTime() <= Date.now() + TIKTOK_TOKEN_REFRESH_SKEW_MS;
}

async function refreshTikTokAccessToken(publication: PublishablePublication) {
  const refreshToken = publication.refreshToken?.trim();

  if (!refreshToken) {
    await markTikTokReconnectRequired(publication, "expired");

    throw new ReconnectRequiredError(
      "The TikTok connection does not have a refresh token. Reconnect the account to continue publishing.",
      "tiktok_refresh_token_missing",
    );
  }

  const { clientKey, clientSecret } = getTikTokClientConfig();

  if (!clientKey || !clientSecret) {
    throw new ReconnectRequiredError(
      "TikTok client credentials are missing. Add TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET before publishing.",
      "tiktok_client_credentials_missing",
    );
  }

  const body = new URLSearchParams({
    client_key: clientKey,
    client_secret: clientSecret,
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  });

  let response: Response;

  try {
    response = await fetch(TIKTOK_TOKEN_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "Cache-Control": "no-cache",
      },
      body,
    });
  } catch {
    throw new RetryablePublishError(
      "The TikTok token endpoint could not be reached. A retry has been scheduled.",
      "tiktok_token_endpoint_unreachable",
      null,
    );
  }

  const payload = (await response.json().catch(() => null)) as TikTokTokenResponse | null;

  if (!response.ok || !payload?.access_token) {
    if (response.status === 400 || response.status === 401) {
      await markTikTokReconnectRequired(publication, "revoked");

      throw new ReconnectRequiredError(
        buildTikTokErrorMessage(
          "TikTok rejected the refresh token. Reconnect the account to continue publishing.",
          payload,
        ),
        "tiktok_refresh_rejected",
        payload as Record<string, unknown> | null,
      );
    }

    if (response.status === 429 || response.status >= 500) {
      throw new RetryablePublishError(
        buildTikTokErrorMessage(
          "TikTok token refresh is temporarily unavailable. A retry has been scheduled.",
          payload,
        ),
        "tiktok_token_refresh_retryable",
        payload as Record<string, unknown> | null,
      );
    }

    throw new PermanentPublishError(
      buildTikTokErrorMessage("TikTok token refresh failed unexpectedly.", payload),
      "tiktok_token_refresh_failed",
      payload as Record<string, unknown> | null,
    );
  }

  const nextTokenExpiresAt =
    typeof payload.expires_in === "number" && Number.isFinite(payload.expires_in)
      ? new Date(Date.now() + payload.expires_in * 1000)
      : null;

  await updateAuthorization(publication.authorizationId, {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token ?? refreshToken,
    tokenExpiresAt: nextTokenExpiresAt,
    scopes: payload.scope ? payload.scope.split(",").map((value) => value.trim()).filter(Boolean) : [],
    status: "active",
    lastValidatedAt: new Date(),
  });

  await updateConnectedAccount(publication.connectedAccountId, {
    status: "active",
    lastValidatedAt: new Date(),
  });

  return payload.access_token;
}

async function getTikTokAccessToken(publication: PublishablePublication) {
  if (!shouldRefreshAccessToken(publication) && publication.accessToken?.trim()) {
    return publication.accessToken.trim();
  }

  return refreshTikTokAccessToken(publication);
}

async function fetchTikTokCreatorInfo(
  publication: PublishablePublication,
  accessToken: string,
) {
  let response: Response;

  try {
    response = await fetch(TIKTOK_CREATOR_INFO_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
      },
    });
  } catch {
    throw new RetryablePublishError(
      "TikTok creator info could not be loaded. A retry has been scheduled.",
      "tiktok_creator_info_unreachable",
      null,
    );
  }

  const payload = (await response.json().catch(() => null)) as TikTokCreatorInfoResponse | null;
  const errorCode = getTikTokErrorCode(payload);

  if (response.ok && payload?.data) {
    return {
      creatorInfo: payload.data,
      payload,
    };
  }

  if (
    response.status === 401
    || errorCode === "access_token_invalid"
    || errorCode === "scope_not_authorized"
  ) {
    await markTikTokReconnectRequired(publication, "expired");

    throw new ReconnectRequiredError(
      buildTikTokErrorMessage(
        "TikTok rejected the current access token. Reconnect the account to continue publishing.",
        payload,
      ),
      "tiktok_access_token_rejected",
      payload as Record<string, unknown> | null,
    );
  }

  if (response.status === 429 || response.status >= 500) {
    throw new RetryablePublishError(
      buildTikTokErrorMessage(
        "TikTok creator info is temporarily unavailable. A retry has been scheduled.",
        payload,
      ),
      "tiktok_creator_info_retryable",
      payload as Record<string, unknown> | null,
    );
  }

  throw new PermanentPublishError(
    buildTikTokErrorMessage("TikTok rejected the creator info request.", payload),
    "tiktok_creator_info_rejected",
    payload as Record<string, unknown> | null,
  );
}

function pickTikTokPrivacyLevel(
  creatorInfo: TikTokCreatorInfo,
  savedPrivacyLevel?: string | null,
) {
  const options = Array.isArray(creatorInfo.privacy_level_options)
    ? creatorInfo.privacy_level_options.filter((value): value is string => typeof value === "string")
    : [];

  if (savedPrivacyLevel && options.includes(savedPrivacyLevel)) {
    return savedPrivacyLevel;
  }

  if (options.includes("PUBLIC_TO_EVERYONE")) {
    return "PUBLIC_TO_EVERYONE";
  }

  if (options[0]) {
    return options[0];
  }

  throw new PermanentPublishError(
    "TikTok did not return any usable privacy options for this creator account.",
    "tiktok_privacy_options_missing",
    creatorInfo as Record<string, unknown>,
  );
}

function getSingleTikTokVideo(publication: PublishablePublication) {
  if (publication.publicationMedia.length !== 1 || publication.publicationMedia[0]?.kind !== "video") {
    throw new PermanentPublishError(
      "TikTok direct posting currently supports exactly one attached video per publication.",
      "tiktok_media_selection_invalid",
    );
  }

  const media = publication.publicationMedia[0];

  if (!["video/mp4", "video/quicktime", "video/webm"].includes(media.mimeType)) {
    throw new PermanentPublishError(
      "TikTok direct posting currently supports MP4, MOV, or WEBM video attachments only.",
      "tiktok_video_mime_unsupported",
    );
  }

  return media;
}

function getTikTokPhotos(publication: PublishablePublication) {
  const images = publication.publicationMedia.filter((media) => media.kind === "image");
  const videos = publication.publicationMedia.filter((media) => media.kind === "video");

  if (videos.length > 0 || images.length === 0 || images.length > TIKTOK_MAX_PHOTO_COUNT) {
    throw new PermanentPublishError(
      "TikTok direct posting currently supports 1 to 35 attached photos per publication, with no mixed image-and-video media.",
      "tiktok_media_selection_invalid",
    );
  }

  if (
    images.some(
      (media) =>
        media.mimeType !== "image/jpeg"
        && media.mimeType !== "image/webp"
        && media.mimeType !== "image/png"
        && media.mimeType !== "image/heic"
        && media.mimeType !== "image/heif",
    )
  ) {
    throw new PermanentPublishError(
      "TikTok photo posts currently support JPEG, WEBP, PNG, HEIC, or HEIF image attachments in this build.",
      "tiktok_photo_mime_unsupported",
    );
  }

  if (
    images.some((media) => typeof media.byteSize === "number" && media.byteSize > TIKTOK_MAX_PHOTO_BYTE_SIZE)
  ) {
    throw new PermanentPublishError(
      "TikTok photo posts currently support images up to 20MB each.",
      "tiktok_photo_too_large",
    );
  }

  return images;
}

function assertTikTokPhotoUrlIsSecure(imageUrl: string) {
  const parsedImageUrl = new URL(imageUrl);

  if (parsedImageUrl.protocol !== "https:") {
    throw new PermanentPublishError(
      "TikTok photo publishing requires an HTTPS TIKTOK_APP_URL or APP_URL so TikTok can fetch the scheduled image snapshot.",
      "tiktok_photo_url_insecure",
    );
  }

  return imageUrl;
}

function buildTikTokPostInfo(
  publication: PublishablePublication,
  creatorInfo: TikTokCreatorInfo,
) {
  const title = publication.variantBody.trim();

  if (!title) {
    throw new PermanentPublishError(
      "TikTok direct posts need text content before they can be published.",
      "tiktok_caption_missing",
    );
  }

  if (title.length > TIKTOK_MAX_CAPTION_LENGTH) {
    throw new PermanentPublishError(
      "TikTok captions in this build must fit within the current 2200-character limit.",
      "tiktok_caption_too_long",
    );
  }

  const settings = normalizeVariantSettings(publication.variantSettings);
  const disableComment =
    settings.tiktokCommentsEnabled === false
      ? true
      : creatorInfo.comment_disabled === true;

  return {
    title,
    privacy_level: pickTikTokPrivacyLevel(creatorInfo, settings.tiktokPrivacyLevel),
    disable_comment: disableComment,
    disable_duet: creatorInfo.duet_disabled === true,
    disable_stitch: creatorInfo.stitch_disabled === true,
    brand_content_toggle: false,
    brand_organic_toggle: false,
    is_aigc: false,
  };
}

function buildTikTokPhotoPostInfo(
  publication: PublishablePublication,
  creatorInfo: TikTokCreatorInfo,
) {
  const description = publication.variantBody.trim();

  if (!description) {
    throw new PermanentPublishError(
      "TikTok photo posts need text content before they can be published.",
      "tiktok_caption_missing",
    );
  }

  if (description.length > TIKTOK_MAX_PHOTO_DESCRIPTION_LENGTH) {
    throw new PermanentPublishError(
      "TikTok photo descriptions in this build must fit within the current 4000-character limit.",
      "tiktok_photo_description_too_long",
    );
  }

  const titleSource = publication.variantTitle?.trim() || publication.contentItemTitle?.trim() || null;
  const title = titleSource ? titleSource.slice(0, TIKTOK_MAX_PHOTO_TITLE_LENGTH) : undefined;
  const settings = normalizeVariantSettings(publication.variantSettings);
  const disableComment =
    settings.tiktokCommentsEnabled === false
      ? true
      : creatorInfo.comment_disabled === true;

  return {
    ...(title ? { title } : {}),
    description,
    privacy_level: pickTikTokPrivacyLevel(creatorInfo, settings.tiktokPrivacyLevel),
    disable_comment: disableComment,
    auto_add_music: isTikTokPhotoAutoAddMusicEnabled(publication.variantSettings),
    brand_content_toggle: false,
    brand_organic_toggle: false,
  };
}

async function initializeTikTokVideoPost(params: {
  publication: PublishablePublication;
  accessToken: string;
  creatorInfo: TikTokCreatorInfo;
  videoByteSize: number;
}) {
  const body = {
    post_info: buildTikTokPostInfo(params.publication, params.creatorInfo),
    source_info: {
      source: "FILE_UPLOAD",
      video_size: params.videoByteSize,
      chunk_size: params.videoByteSize,
      total_chunk_count: 1,
    },
  };

  let response: Response;

  try {
    response = await fetch(TIKTOK_VIDEO_INIT_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new RetryablePublishError(
      "TikTok direct post initialization could not be reached. A retry has been scheduled.",
      "tiktok_video_init_unreachable",
      null,
    );
  }

  const payload = (await response.json().catch(() => null)) as TikTokVideoInitResponse | null;
  const errorCode = getTikTokErrorCode(payload);

  if (response.ok && payload?.data?.upload_url) {
    return {
      payload,
      uploadUrl: payload.data.upload_url,
      postId: payload.data.post_id?.trim() || null,
      publishId: payload.data.publish_id?.trim() || null,
    };
  }

  if (
    response.status === 401
    || errorCode === "access_token_invalid"
    || errorCode === "scope_not_authorized"
  ) {
    await markTikTokReconnectRequired(params.publication, "expired");

    throw new ReconnectRequiredError(
      buildTikTokErrorMessage(
        "TikTok rejected the current access token. Reconnect the account to continue publishing.",
        payload,
      ),
      "tiktok_access_token_rejected",
      payload as Record<string, unknown> | null,
    );
  }

  if (response.status === 429 || response.status >= 500) {
    throw new RetryablePublishError(
      buildTikTokErrorMessage(
        "TikTok direct post initialization is temporarily unavailable. A retry has been scheduled.",
        payload,
      ),
      response.status === 429 ? "tiktok_rate_limited" : "tiktok_video_init_retryable",
      payload as Record<string, unknown> | null,
    );
  }

  throw new PermanentPublishError(
    buildTikTokErrorMessage("TikTok rejected the direct post initialization request.", payload),
    errorCode ?? "tiktok_video_init_rejected",
    payload as Record<string, unknown> | null,
  );
}

async function initializeTikTokPhotoPost(params: {
  publication: PublishablePublication;
  accessToken: string;
  creatorInfo: TikTokCreatorInfo;
  photoUrls: string[];
}) {
  const body = {
    post_info: buildTikTokPhotoPostInfo(params.publication, params.creatorInfo),
    source_info: {
      source: "PULL_FROM_URL",
      photo_cover_index: 1,
      photo_images: params.photoUrls,
    },
    post_mode: "DIRECT_POST",
    media_type: "PHOTO",
  };

  let response: Response;

  try {
    response = await fetch(TIKTOK_CONTENT_INIT_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new RetryablePublishError(
      "TikTok photo post initialization could not be reached. A retry has been scheduled.",
      "tiktok_photo_init_unreachable",
      null,
    );
  }

  const payload = (await response.json().catch(() => null)) as TikTokPhotoInitResponse | null;
  const errorCode = getTikTokErrorCode(payload);

  if (response.ok && payload?.data?.publish_id?.trim()) {
    return {
      payload,
      publishId: payload.data.publish_id.trim(),
    };
  }

  if (
    response.status === 401
    || errorCode === "access_token_invalid"
    || errorCode === "scope_not_authorized"
  ) {
    await markTikTokReconnectRequired(params.publication, "expired");

    throw new ReconnectRequiredError(
      buildTikTokErrorMessage(
        "TikTok rejected the current access token. Reconnect the account to continue publishing photos.",
        payload,
      ),
      "tiktok_access_token_rejected",
      payload as Record<string, unknown> | null,
    );
  }

  if (response.status === 429 || response.status >= 500) {
    throw new RetryablePublishError(
      buildTikTokErrorMessage(
        "TikTok photo post initialization is temporarily unavailable. A retry has been scheduled.",
        payload,
      ),
      response.status === 429 ? "tiktok_rate_limited" : "tiktok_photo_init_retryable",
      payload as Record<string, unknown> | null,
    );
  }

  throw new PermanentPublishError(
    buildTikTokErrorMessage("TikTok rejected the direct photo-post initialization request.", payload),
    errorCode ?? "tiktok_photo_init_rejected",
    payload as Record<string, unknown> | null,
  );
}

async function uploadTikTokVideo(params: {
  uploadUrl: string;
  bytes: Buffer;
  mimeType: string;
}) {
  let response: Response;

  try {
    response = await fetch(params.uploadUrl, {
      method: "PUT",
      headers: {
        "Content-Type": params.mimeType,
        "Content-Length": String(params.bytes.byteLength),
        "Content-Range": `bytes 0-${params.bytes.byteLength - 1}/${params.bytes.byteLength}`,
      },
      body: new Uint8Array(params.bytes),
    });
  } catch {
    throw new RetryablePublishError(
      "TikTok video upload could not be reached. A retry has been scheduled.",
      "tiktok_video_upload_unreachable",
      null,
    );
  }

  const payload = (await response.json().catch(() => null)) as TikTokUploadResponse | null;
  const errorCode = getTikTokErrorCode(payload);

  if (response.ok) {
    return {
      payload,
      publishId: payload?.data?.publish_id?.trim() || null,
    };
  }

  if (response.status === 429 || response.status >= 500) {
    throw new RetryablePublishError(
      buildTikTokErrorMessage(
        "TikTok video upload is temporarily unavailable. A retry has been scheduled.",
        payload,
      ),
      response.status === 429 ? "tiktok_rate_limited" : "tiktok_video_upload_retryable",
      payload as Record<string, unknown> | null,
    );
  }

  throw new PermanentPublishError(
    buildTikTokErrorMessage("TikTok rejected the uploaded video.", payload),
    errorCode ?? "tiktok_video_upload_rejected",
    payload as Record<string, unknown> | null,
  );
}

async function fetchTikTokPublishStatus(params: {
  publication: PublishablePublication;
  accessToken: string;
  publishId: string;
}) {
  let response: Response;

  try {
    response = await fetch(TIKTOK_STATUS_FETCH_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
      },
      body: JSON.stringify({
        publish_id: params.publishId,
      }),
    });
  } catch {
    throw new RetryablePublishError(
      "TikTok post status could not be checked. A retry has been scheduled.",
      "tiktok_status_fetch_unreachable",
      null,
    );
  }

  const payload = (await response.json().catch(() => null)) as TikTokStatusFetchResponse | null;
  const errorCode = getTikTokErrorCode(payload);

  if (response.ok && payload?.data?.status) {
    return {
      payload,
      status: payload.data.status,
      failReason: payload.data.fail_reason?.trim() || null,
      publiclyAvailablePostIds: Array.isArray(payload.data.publicaly_available_post_id)
        ? payload.data.publicaly_available_post_id.map((value) => String(value))
        : [],
    };
  }

  if (
    response.status === 401
    || errorCode === "access_token_invalid"
    || errorCode === "scope_not_authorized"
  ) {
    await markTikTokReconnectRequired(params.publication, "expired");

    throw new ReconnectRequiredError(
      buildTikTokErrorMessage(
        "TikTok rejected the current access token while checking publish status. Reconnect the account to continue publishing.",
        payload,
      ),
      "tiktok_access_token_rejected",
      payload as Record<string, unknown> | null,
    );
  }

  if (response.status === 429 || response.status >= 500) {
    throw new RetryablePublishError(
      buildTikTokErrorMessage(
        "TikTok post status is temporarily unavailable. A retry has been scheduled.",
        payload,
      ),
      response.status === 429 ? "tiktok_rate_limited" : "tiktok_status_fetch_retryable",
      payload as Record<string, unknown> | null,
    );
  }

  throw new PermanentPublishError(
    buildTikTokErrorMessage("TikTok rejected the publish-status request.", payload),
    errorCode ?? "tiktok_status_fetch_rejected",
    payload as Record<string, unknown> | null,
  );
}

async function waitForTikTokPublishCompletion(params: {
  publication: PublishablePublication;
  accessToken: string;
  publishId: string;
}) {
  const startedAt = Date.now();

  while (Date.now() - startedAt < TIKTOK_STATUS_POLL_TIMEOUT_MS) {
    const statusResult = await fetchTikTokPublishStatus(params);

    if (statusResult.status === "PUBLISH_COMPLETE") {
      return {
        externalPostId: statusResult.publiclyAvailablePostIds[0] ?? params.publishId,
        payload: statusResult.payload,
      };
    }

    if (statusResult.status === "FAILED") {
      throw new PermanentPublishError(
        statusResult.failReason
          ? `TikTok failed the direct post: ${statusResult.failReason}.`
          : "TikTok failed the direct post after accepting the upload.",
        "tiktok_publish_failed",
        statusResult.payload as Record<string, unknown> | null,
      );
    }

    if (statusResult.status === "SEND_TO_USER_INBOX") {
      throw new PermanentPublishError(
        "TikTok delivered the uploaded content to the creator inbox instead of completing a direct post. Finish the post in TikTok or review the app's Direct Post configuration.",
        "tiktok_sent_to_inbox",
        statusResult.payload as Record<string, unknown> | null,
      );
    }

    await sleep(TIKTOK_STATUS_POLL_INTERVAL_MS);
  }

  throw new RetryablePublishError(
    "TikTok is still processing the uploaded video. A retry has been scheduled to check again.",
    "tiktok_publish_processing",
    {
      publishId: params.publishId,
    },
  );
}

export class TikTokPublishingAdapter implements PublishingAdapter {
  constructor(
    private readonly options?: {
      normalizeVideoForUpload?: typeof normalizeTikTokVideoForUpload;
      buildPublicationMediaUrl?: typeof buildSignedPublicationMediaUrl;
    },
  ) {}

  async publish(publication: PublishablePublication): Promise<PublishResult> {
    const accessToken = await getTikTokAccessToken(publication);
    const { creatorInfo, payload: creatorInfoPayload } = await fetchTikTokCreatorInfo(
      publication,
      accessToken,
    );

    const hasVideo = publication.publicationMedia.some((media) => media.kind === "video");

    if (!hasVideo) {
      const photos = getTikTokPhotos(publication);
      const photoUrls = photos.map((photo) =>
        assertTikTokPhotoUrlIsSecure(
          (this.options?.buildPublicationMediaUrl ?? buildSignedTikTokPublicationPhotoUrl)(photo.id),
        )
      );

      const { payload: initPayload, publishId } = await initializeTikTokPhotoPost({
        publication,
        accessToken,
        creatorInfo,
        photoUrls,
      });

      const completed = await waitForTikTokPublishCompletion({
        publication,
        accessToken,
        publishId,
      });

      return {
        externalPostId: completed.externalPostId,
        platformResponse: {
          creatorInfo: creatorInfoPayload,
          init: initPayload,
          status: completed.payload,
          photoUrls,
        },
      };
    }

    const video = getSingleTikTokVideo(publication);

    if (
      typeof creatorInfo.max_video_post_duration_sec === "number"
      && typeof video.durationSeconds === "number"
      && video.durationSeconds > creatorInfo.max_video_post_duration_sec
    ) {
      throw new PermanentPublishError(
        `TikTok currently allows videos up to ${creatorInfo.max_video_post_duration_sec} seconds for this creator account.`,
        "tiktok_video_duration_exceeded",
        creatorInfo as Record<string, unknown>,
      );
    }

    const videoBytes = await getMediaStorage().read(video.storageKey);

    if (!videoBytes || videoBytes.byteLength === 0) {
      throw new PermanentPublishError(
        "TikTok could not read the scheduled video bytes from storage.",
        "tiktok_video_missing_from_storage",
      );
    }

    let uploadVideo = {
      bytes: videoBytes,
      mimeType: video.mimeType,
      originalFilename: video.originalFilename,
      normalized: false,
    };

    try {
      uploadVideo = await (this.options?.normalizeVideoForUpload ?? normalizeTikTokVideoForUpload)({
        bytes: videoBytes,
        mimeType: video.mimeType,
        originalFilename: video.originalFilename,
        frameRate:
          typeof video.metadata?.frameRate === "number" && Number.isFinite(video.metadata.frameRate)
            ? video.metadata.frameRate
            : null,
      });
    } catch (error) {
      throw new PermanentPublishError(
        "CMD Social could not prepare this video for TikTok's direct publishing requirements. Try a different file or re-export it as an MP4 video.",
        "tiktok_video_normalization_failed",
        {
          error: error instanceof Error ? error.message : String(error),
          originalFilename: video.originalFilename,
          mimeType: video.mimeType,
        },
      );
    }

    const {
      payload: initPayload,
      uploadUrl,
      postId,
      publishId: initPublishId,
    } = await initializeTikTokVideoPost({
      publication,
      accessToken,
      creatorInfo,
      videoByteSize: uploadVideo.bytes.byteLength,
    });

    const {
      payload: uploadPayload,
      publishId: uploadPublishId,
    } = await uploadTikTokVideo({
      uploadUrl,
      bytes: uploadVideo.bytes,
      mimeType: uploadVideo.mimeType,
    });

    const publishId = uploadPublishId || initPublishId;

    if (!publishId) {
      throw new PermanentPublishError(
        "TikTok accepted the upload but did not return a publish identifier.",
        "tiktok_post_id_missing",
        {
          creatorInfo: creatorInfoPayload,
          init: initPayload,
          upload: uploadPayload,
        },
      );
    }

    const completed = await waitForTikTokPublishCompletion({
      publication,
      accessToken,
      publishId,
    });

    return {
      externalPostId: postId || completed.externalPostId,
      platformResponse: {
        creatorInfo: creatorInfoPayload,
        init: initPayload,
        upload: uploadPayload,
        status: completed.payload,
        normalizedUpload: uploadVideo.normalized
          ? {
              mimeType: uploadVideo.mimeType,
              originalFilename: uploadVideo.originalFilename,
              byteSize: uploadVideo.bytes.byteLength,
            }
          : null,
      },
    };
  }
}
