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

const INSTAGRAM_GRAPH_BASE = "https://graph.instagram.com";
const DEFAULT_META_API_VERSION = "v23.0";
const INSTAGRAM_IMAGE_CONTAINER_STATUS_MAX_ATTEMPTS = 10;
const INSTAGRAM_IMAGE_CONTAINER_STATUS_POLL_MS = 1000;
const INSTAGRAM_VIDEO_CONTAINER_STATUS_MAX_ATTEMPTS = 30;
const INSTAGRAM_VIDEO_CONTAINER_STATUS_POLL_MS = 2000;

type InstagramGraphErrorPayload = {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    fbtrace_id?: string;
  };
};

type InstagramCreateContainerResponse = InstagramGraphErrorPayload & {
  id?: string;
};

type InstagramPublishContainerResponse = InstagramGraphErrorPayload & {
  id?: string;
};

type InstagramContainerStatusResponse = InstagramGraphErrorPayload & {
  id?: string;
  status_code?: string;
};

type InstagramPreparationState = {
  mode: "prepared_container";
  creationId: string;
  createContainer: Record<string, unknown> | null;
};

function getMetaApiVersion() {
  return process.env.META_API_VERSION?.trim() || DEFAULT_META_API_VERSION;
}

function buildInstagramErrorMessage(
  fallback: string,
  payload?:
    | InstagramCreateContainerResponse
    | InstagramPublishContainerResponse
    | Record<string, unknown>
    | null,
) {
  if (!payload) {
    return fallback;
  }

  const graphPayload = payload as InstagramGraphErrorPayload;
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

function buildInstagramHostedMediaUrl(publicationMediaId: number) {
  const mediaUrl = buildSignedPublicationMediaUrl(publicationMediaId);
  const parsedMediaUrl = new URL(mediaUrl);

  if (parsedMediaUrl.protocol !== "https:") {
    throw new PermanentPublishError(
      "Instagram publishing requires an HTTPS META_APP_URL or APP_URL so Instagram can fetch the scheduled media snapshot.",
      "instagram_media_url_insecure",
    );
  }

  return mediaUrl;
}

function sleep(ms: number) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function getInstagramContainerPollingConfig(kind: "image" | "video") {
  return kind === "video"
    ? {
        maxAttempts: INSTAGRAM_VIDEO_CONTAINER_STATUS_MAX_ATTEMPTS,
        pollMs: INSTAGRAM_VIDEO_CONTAINER_STATUS_POLL_MS,
      }
    : {
        maxAttempts: INSTAGRAM_IMAGE_CONTAINER_STATUS_MAX_ATTEMPTS,
        pollMs: INSTAGRAM_IMAGE_CONTAINER_STATUS_POLL_MS,
      };
}

async function createInstagramContainer(params: {
  publication: PublishablePublication;
  body: URLSearchParams;
  fallbackRejectedMessage: string;
}) {
  const createContainerUrl = new URL(
    `${INSTAGRAM_GRAPH_BASE}/${getMetaApiVersion()}/${params.publication.connectedAccountPlatformAccountId}/media`,
  );

  let createContainerResponse: Response;

  try {
    createContainerResponse = await fetch(createContainerUrl.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params.body,
    });
  } catch {
    throw new RetryablePublishError(
      "The Instagram media container endpoint could not be reached. A retry has been scheduled.",
      "instagram_publish_network_error",
      null,
    );
  }

  const createContainerPayload =
    (await createContainerResponse.json().catch(() => null)) as InstagramCreateContainerResponse | null;
  const creationId = createContainerPayload?.id?.trim();
  const createContainerErrorCode = createContainerPayload?.error?.code;

  if (
    createContainerResponse.status === 401
    || createContainerErrorCode === 102
    || createContainerErrorCode === 190
  ) {
    await markMetaReconnectRequired(params.publication, "expired");

    throw new ReconnectRequiredError(
      buildInstagramErrorMessage(
        "Instagram did not accept the current access token. Reconnect the Meta account to continue publishing.",
        createContainerPayload as Record<string, unknown> | null,
      ),
      "instagram_access_token_rejected",
      createContainerPayload as Record<string, unknown> | null,
    );
  }

  if (!createContainerResponse.ok || !creationId) {
    if (createContainerResponse.status === 429 || createContainerResponse.status >= 500) {
      throw new RetryablePublishError(
        buildInstagramErrorMessage(
          "Instagram media container creation is temporarily unavailable. A retry has been scheduled.",
          createContainerPayload as Record<string, unknown> | null,
        ),
        createContainerResponse.status === 429
          ? "instagram_rate_limited"
          : "instagram_publish_retryable",
        createContainerPayload as Record<string, unknown> | null,
      );
    }

    throw new PermanentPublishError(
      buildInstagramErrorMessage(
        params.fallbackRejectedMessage,
        createContainerPayload as Record<string, unknown> | null,
      ),
      "instagram_publish_rejected",
      createContainerPayload as Record<string, unknown> | null,
    );
  }

  return {
    creationId,
    payload: createContainerPayload,
  };
}

async function waitForInstagramContainerReady(params: {
  publication: PublishablePublication;
  accessToken: string;
  creationId: string;
  maxAttempts?: number;
  pollMs?: number;
}) {
  const maxAttempts = params.maxAttempts ?? INSTAGRAM_IMAGE_CONTAINER_STATUS_MAX_ATTEMPTS;
  const pollMs = params.pollMs ?? INSTAGRAM_IMAGE_CONTAINER_STATUS_POLL_MS;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const statusUrl = new URL(
      `${INSTAGRAM_GRAPH_BASE}/${getMetaApiVersion()}/${params.creationId}`,
    );
    statusUrl.searchParams.set("fields", "status_code");
    statusUrl.searchParams.set("access_token", params.accessToken);

    let statusResponse: Response;

    try {
      statusResponse = await fetch(statusUrl.toString(), {
        method: "GET",
      });
    } catch {
      throw new RetryablePublishError(
        "The Instagram container status endpoint could not be reached. A retry has been scheduled.",
        "instagram_publish_network_error",
        null,
      );
    }

    const statusPayload =
      (await statusResponse.json().catch(() => null)) as InstagramContainerStatusResponse | null;
    const statusCode = statusPayload?.status_code?.trim().toUpperCase() ?? null;
    const statusErrorCode = statusPayload?.error?.code;

    if (
      statusResponse.status === 401
      || statusErrorCode === 102
      || statusErrorCode === 190
    ) {
      await markMetaReconnectRequired(params.publication, "expired");

      throw new ReconnectRequiredError(
        buildInstagramErrorMessage(
          "Instagram did not accept the current access token. Reconnect the Meta account to continue publishing.",
          statusPayload as Record<string, unknown> | null,
        ),
        "instagram_access_token_rejected",
        statusPayload as Record<string, unknown> | null,
      );
    }

    if (!statusResponse.ok) {
      if (statusResponse.status === 429 || statusResponse.status >= 500) {
        throw new RetryablePublishError(
          buildInstagramErrorMessage(
            "Instagram media processing is temporarily unavailable. A retry has been scheduled.",
            statusPayload as Record<string, unknown> | null,
          ),
          statusResponse.status === 429
            ? "instagram_rate_limited"
            : "instagram_publish_retryable",
          statusPayload as Record<string, unknown> | null,
        );
      }

      throw new PermanentPublishError(
        buildInstagramErrorMessage(
          "Instagram rejected the media container status request.",
          statusPayload as Record<string, unknown> | null,
        ),
        "instagram_publish_rejected",
        statusPayload as Record<string, unknown> | null,
      );
    }

    if (statusCode === "FINISHED" || statusCode === "PUBLISHED") {
      return;
    }

    if (statusCode === "ERROR" || statusCode === "EXPIRED") {
      throw new PermanentPublishError(
        buildInstagramErrorMessage(
          "Instagram reported that the media container could not be prepared for publishing.",
          statusPayload as Record<string, unknown> | null,
        ),
        "instagram_publish_rejected",
        statusPayload as Record<string, unknown> | null,
      );
    }

    if (attempt < maxAttempts - 1) {
      await sleep(pollMs);
    }
  }

  throw new RetryablePublishError(
    "Instagram is still processing the selected media. A retry has been scheduled.",
    "instagram_media_processing",
    {
      creationId: params.creationId,
    },
  );
}

async function publishInstagramContainer(params: {
  publication: PublishablePublication;
  accessToken: string;
  creationId: string;
}) {
  const publishContainerUrl = new URL(
    `${INSTAGRAM_GRAPH_BASE}/${getMetaApiVersion()}/${params.publication.connectedAccountPlatformAccountId}/media_publish`,
  );
  const publishContainerBody = new URLSearchParams({
    access_token: params.accessToken,
    creation_id: params.creationId,
  });

  let publishContainerResponse: Response;

  try {
    publishContainerResponse = await fetch(publishContainerUrl.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: publishContainerBody,
    });
  } catch {
    throw new RetryablePublishError(
      "The Instagram publish endpoint could not be reached. A retry has been scheduled.",
      "instagram_publish_network_error",
      null,
    );
  }

  const publishContainerPayload =
    (await publishContainerResponse.json().catch(() => null)) as InstagramPublishContainerResponse | null;
  const externalPostId = publishContainerPayload?.id?.trim() || null;
  const publishContainerErrorCode = publishContainerPayload?.error?.code;

  if (
    publishContainerResponse.status === 401
    || publishContainerErrorCode === 102
    || publishContainerErrorCode === 190
  ) {
    await markMetaReconnectRequired(params.publication, "expired");

    throw new ReconnectRequiredError(
      buildInstagramErrorMessage(
        "Instagram did not accept the current access token. Reconnect the Meta account to continue publishing.",
        publishContainerPayload as Record<string, unknown> | null,
      ),
      "instagram_access_token_rejected",
      publishContainerPayload as Record<string, unknown> | null,
    );
  }

  if (!publishContainerResponse.ok || !externalPostId) {
    if (publishContainerResponse.status === 429 || publishContainerResponse.status >= 500) {
      throw new RetryablePublishError(
        buildInstagramErrorMessage(
          "Instagram publishing is temporarily unavailable. A retry has been scheduled.",
          publishContainerPayload as Record<string, unknown> | null,
        ),
        publishContainerResponse.status === 429
          ? "instagram_rate_limited"
          : "instagram_publish_retryable",
        publishContainerPayload as Record<string, unknown> | null,
      );
    }

    throw new PermanentPublishError(
      buildInstagramErrorMessage(
        "Instagram rejected the publish request.",
        publishContainerPayload as Record<string, unknown> | null,
      ),
      "instagram_publish_rejected",
      publishContainerPayload as Record<string, unknown> | null,
    );
  }

  return {
    externalPostId,
    publishContainerPayload,
  };
}

function hasInstagramVideoMedia(publication: PublishablePublication) {
  return publication.publicationMedia.some((media) => media.kind === "video");
}

function getInstagramAccessToken(publication: PublishablePublication) {
  const accessToken =
    typeof publication.accessToken === "string" && publication.accessToken.trim()
      ? publication.accessToken.trim()
      : null;

  if (!accessToken) {
    throw new ReconnectRequiredError(
      "The connected Instagram account no longer has a usable Meta access token. Reconnect Meta to continue publishing.",
      "instagram_access_token_missing",
    );
  }

  return accessToken;
}

function isInstagramPreparationState(
  value: Record<string, unknown> | null | undefined,
): value is InstagramPreparationState {
  return (
    !!value
    && value.mode === "prepared_container"
    && typeof value.creationId === "string"
    && value.creationId.trim().length > 0
    && (value.createContainer === null
      || (typeof value.createContainer === "object" && !Array.isArray(value.createContainer)))
  );
}

export async function prepareInstagramPostWithOptionalMedia(
  publication: PublishablePublication,
  accessToken: string,
): Promise<PublishPreparationResult> {
  const orderedMedia = [...publication.publicationMedia].sort((left, right) => left.sortOrder - right.sortOrder);

  if (orderedMedia.length === 0 || !hasInstagramVideoMedia(publication)) {
    throw new PermanentPublishError(
      "Instagram early preparation currently requires at least one attached video.",
      "instagram_preparation_not_supported",
    );
  }

  const videoMedia = orderedMedia.filter((media) => media.kind === "video");
  const imageMedia = orderedMedia.filter((media) => media.kind === "image");

  if (videoMedia.length === 1 && imageMedia.length === 0 && orderedMedia.length === 1) {
    const [video] = videoMedia;

    if (
      !video
      || !video.mimeType.startsWith("video/")
      || (video.mimeType !== "video/mp4" && video.mimeType !== "video/quicktime")
    ) {
      throw new PermanentPublishError(
        "Instagram publishing currently supports MP4 or MOV video attachments only.",
        "instagram_video_kind_unsupported",
      );
    }

    const singleVideoContainer = await createInstagramContainer({
      publication,
      body: new URLSearchParams({
        access_token: accessToken,
        media_type: "REELS",
        video_url: buildInstagramHostedMediaUrl(video.id),
        caption: publication.variantBody,
      }),
      fallbackRejectedMessage: "Instagram rejected the video container payload.",
    });

    const videoPollingConfig = getInstagramContainerPollingConfig("video");
    await waitForInstagramContainerReady({
      publication,
      accessToken,
      creationId: singleVideoContainer.creationId,
      maxAttempts: videoPollingConfig.maxAttempts,
      pollMs: videoPollingConfig.pollMs,
    });

    return {
      preparationState: {
        mode: "prepared_container",
        creationId: singleVideoContainer.creationId,
        createContainer: singleVideoContainer.payload as Record<string, unknown> | null,
      },
    };
  }

  for (const media of orderedMedia) {
    if (media.kind === "image" && media.mimeType.startsWith("image/")) {
      continue;
    }

    if (
      media.kind === "video"
      && media.mimeType.startsWith("video/")
      && (media.mimeType === "video/mp4" || media.mimeType === "video/quicktime")
    ) {
      continue;
    }

    throw new PermanentPublishError(
      media.kind === "video"
        ? "Instagram publishing currently supports MP4 or MOV video attachments only."
        : "Instagram publishing currently supports image attachments or MP4/MOV video attachments only.",
      media.kind === "video"
        ? "instagram_video_kind_unsupported"
        : "instagram_image_kind_unsupported",
    );
  }

  const childContainerIds: string[] = [];
  const childContainerPayloads: Record<string, unknown>[] = [];

  for (const media of orderedMedia) {
    const childContainer = await createInstagramContainer({
      publication,
      body:
        media.kind === "video"
          ? new URLSearchParams({
              access_token: accessToken,
              media_type: "VIDEO",
              video_url: buildInstagramHostedMediaUrl(media.id),
              is_carousel_item: "true",
            })
          : new URLSearchParams({
              access_token: accessToken,
              image_url: buildInstagramHostedMediaUrl(media.id),
              is_carousel_item: "true",
            }),
      fallbackRejectedMessage:
        media.kind === "video"
          ? "Instagram rejected one of the carousel video containers."
          : "Instagram rejected one of the carousel image containers.",
    });

    const childPollingConfig = getInstagramContainerPollingConfig(media.kind);
    await waitForInstagramContainerReady({
      publication,
      accessToken,
      creationId: childContainer.creationId,
      maxAttempts: childPollingConfig.maxAttempts,
      pollMs: childPollingConfig.pollMs,
    });

    childContainerIds.push(childContainer.creationId);
    childContainerPayloads.push(childContainer.payload as Record<string, unknown>);
  }

  const carouselContainer = await createInstagramContainer({
    publication,
    body: new URLSearchParams({
      access_token: accessToken,
      media_type: "CAROUSEL",
      children: childContainerIds.join(","),
      caption: publication.variantBody,
    }),
    fallbackRejectedMessage: "Instagram rejected the carousel container payload.",
  });

  const containerPollingConfig = getInstagramContainerPollingConfig("video");
  await waitForInstagramContainerReady({
    publication,
    accessToken,
    creationId: carouselContainer.creationId,
    maxAttempts: containerPollingConfig.maxAttempts,
    pollMs: containerPollingConfig.pollMs,
  });

  return {
    preparationState: {
      mode: "prepared_container",
      creationId: carouselContainer.creationId,
      createContainer: {
        children: childContainerPayloads,
        carousel: carouselContainer.payload,
      },
    },
  };
}

export async function publishPreparedInstagramPost(
  publication: PublishablePublication,
  accessToken: string,
): Promise<PublishResult> {
  const preparationState = publication.publicationPreparation ?? null;

  if (!isInstagramPreparationState(preparationState)) {
    throw new PermanentPublishError(
      "Instagram media preparation is missing or invalid for this scheduled post.",
      "instagram_preparation_missing",
    );
  }

  const publishResult = await publishInstagramContainer({
    publication,
    accessToken,
    creationId: preparationState.creationId,
  });

  return {
    externalPostId: publishResult.externalPostId,
    platformResponse: {
      createContainer: preparationState.createContainer,
      publishContainer: publishResult.publishContainerPayload,
    },
  };
}

export async function publishInstagramPostWithOptionalMedia(
  publication: PublishablePublication,
  accessToken: string,
): Promise<PublishResult> {
  const orderedMedia = [...publication.publicationMedia].sort((left, right) => left.sortOrder - right.sortOrder);

  if (publication.publicationMedia.length === 0) {
    throw new PermanentPublishError(
      "Instagram publishing currently requires at least one attached image or video per post.",
      "instagram_media_required",
    );
  }

  const videoMedia = orderedMedia.filter((media) => media.kind === "video");
  const imageMedia = orderedMedia.filter((media) => media.kind === "image");

  if (orderedMedia.length > 10) {
    throw new PermanentPublishError(
      "Instagram publishing currently supports up to 10 attached images, videos, or mixed carousel items per post.",
      "instagram_media_count_unsupported",
    );
  }

  if (videoMedia.length === 1 && imageMedia.length === 0 && orderedMedia.length === 1) {

    const [video] = videoMedia;

    if (
      !video
      || !video.mimeType.startsWith("video/")
      || (video.mimeType !== "video/mp4" && video.mimeType !== "video/quicktime")
    ) {
      throw new PermanentPublishError(
        "Instagram publishing currently supports MP4 or MOV video attachments only.",
        "instagram_video_kind_unsupported",
      );
    }

    const singleVideoContainer = await createInstagramContainer({
      publication,
      body: new URLSearchParams({
        access_token: accessToken,
        media_type: "REELS",
        video_url: buildInstagramHostedMediaUrl(video.id),
        caption: publication.variantBody,
      }),
      fallbackRejectedMessage: "Instagram rejected the video container payload.",
    });

    const videoPollingConfig = getInstagramContainerPollingConfig("video");
    await waitForInstagramContainerReady({
      publication,
      accessToken,
      creationId: singleVideoContainer.creationId,
      maxAttempts: videoPollingConfig.maxAttempts,
      pollMs: videoPollingConfig.pollMs,
    });
    const publishResult = await publishInstagramContainer({
      publication,
      accessToken,
      creationId: singleVideoContainer.creationId,
    });

    return {
      externalPostId: publishResult.externalPostId,
      platformResponse: {
        createContainer: singleVideoContainer.payload,
        publishContainer: publishResult.publishContainerPayload,
      },
    };
  }

  for (const media of orderedMedia) {
    if (media.kind === "image" && media.mimeType.startsWith("image/")) {
      continue;
    }

    if (
      media.kind === "video"
      && media.mimeType.startsWith("video/")
      && (media.mimeType === "video/mp4" || media.mimeType === "video/quicktime")
    ) {
      continue;
    }

    throw new PermanentPublishError(
      media.kind === "video"
        ? "Instagram publishing currently supports MP4 or MOV video attachments only."
        : "Instagram publishing currently supports image attachments or MP4/MOV video attachments only.",
      media.kind === "video"
        ? "instagram_video_kind_unsupported"
        : "instagram_image_kind_unsupported",
    );
  }

  let creationId: string;
  let createContainerPayload: Record<string, unknown> | null;

  if (orderedMedia.length === 1) {
    const [media] = orderedMedia;
    const singleContainer = await createInstagramContainer({
      publication,
      body:
        media.kind === "video"
          ? new URLSearchParams({
              access_token: accessToken,
              media_type: "REELS",
              video_url: buildInstagramHostedMediaUrl(media.id),
              caption: publication.variantBody,
            })
          : new URLSearchParams({
              access_token: accessToken,
              image_url: buildInstagramHostedMediaUrl(media.id),
              caption: publication.variantBody,
            }),
      fallbackRejectedMessage:
        media.kind === "video"
          ? "Instagram rejected the video container payload."
          : "Instagram rejected the image container payload.",
    });

    creationId = singleContainer.creationId;
    createContainerPayload = singleContainer.payload as Record<string, unknown> | null;
  } else {
    const childContainerIds: string[] = [];
    const childContainerPayloads: Record<string, unknown>[] = [];

    for (const media of orderedMedia) {
      const childContainer = await createInstagramContainer({
        publication,
        body:
          media.kind === "video"
            ? new URLSearchParams({
                access_token: accessToken,
                media_type: "VIDEO",
                video_url: buildInstagramHostedMediaUrl(media.id),
                is_carousel_item: "true",
              })
            : new URLSearchParams({
                access_token: accessToken,
                image_url: buildInstagramHostedMediaUrl(media.id),
                is_carousel_item: "true",
              }),
        fallbackRejectedMessage:
          media.kind === "video"
            ? "Instagram rejected one of the carousel video containers."
            : "Instagram rejected one of the carousel image containers.",
      });

      const childPollingConfig = getInstagramContainerPollingConfig(media.kind);
      await waitForInstagramContainerReady({
        publication,
        accessToken,
        creationId: childContainer.creationId,
        maxAttempts: childPollingConfig.maxAttempts,
        pollMs: childPollingConfig.pollMs,
      });

      childContainerIds.push(childContainer.creationId);
      childContainerPayloads.push(childContainer.payload as Record<string, unknown>);
    }

    const carouselContainer = await createInstagramContainer({
      publication,
      body: new URLSearchParams({
        access_token: accessToken,
        media_type: "CAROUSEL",
        children: childContainerIds.join(","),
        caption: publication.variantBody,
      }),
      fallbackRejectedMessage: "Instagram rejected the carousel container payload.",
    });

    creationId = carouselContainer.creationId;
    createContainerPayload = {
      children: childContainerPayloads,
      carousel: carouselContainer.payload,
    };
  }

  const containerPollingConfig = getInstagramContainerPollingConfig(
    orderedMedia.some((media) => media.kind === "video") ? "video" : "image",
  );
  await waitForInstagramContainerReady({
    publication,
    accessToken,
    creationId,
    maxAttempts: containerPollingConfig.maxAttempts,
    pollMs: containerPollingConfig.pollMs,
  });
  const publishResult = await publishInstagramContainer({
    publication,
    accessToken,
    creationId,
  });

  return {
    externalPostId: publishResult.externalPostId,
    platformResponse: {
      createContainer: createContainerPayload,
      publishContainer: publishResult.publishContainerPayload,
    },
  };
}

export class InstagramPublishingAdapter implements PublishingAdapter {
  canPrepareBeforeScheduledTime(publication: PublishablePublication) {
    return hasInstagramVideoMedia(publication);
  }

  async prepare(publication: PublishablePublication): Promise<PublishPreparationResult> {
    if (!publication.variantBody.trim()) {
      throw new PermanentPublishError(
        "Instagram posts require text content in this build.",
        "instagram_text_missing",
      );
    }

    let accessToken: string;

    try {
      accessToken = getInstagramAccessToken(publication);
    } catch (error) {
      await markMetaReconnectRequired(publication, "expired");
      throw error;
    }

    return prepareInstagramPostWithOptionalMedia(publication, accessToken);
  }

  async publishPrepared(publication: PublishablePublication): Promise<PublishResult> {
    if (!publication.variantBody.trim()) {
      throw new PermanentPublishError(
        "Instagram posts require text content in this build.",
        "instagram_text_missing",
      );
    }

    let accessToken: string;

    try {
      accessToken = getInstagramAccessToken(publication);
    } catch (error) {
      await markMetaReconnectRequired(publication, "expired");
      throw error;
    }

    const result = await publishPreparedInstagramPost(publication, accessToken);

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
        "Instagram posts require text content in this build.",
        "instagram_text_missing",
      );
    }

    let accessToken: string;

    try {
      accessToken = getInstagramAccessToken(publication);
    } catch (error) {
      await markMetaReconnectRequired(publication, "expired");
      throw error;
    }

    const result = await publishInstagramPostWithOptionalMedia(publication, accessToken);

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
