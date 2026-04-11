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

const THREADS_GRAPH_BASE = "https://graph.threads.net";
const THREADS_TOKEN_REFRESH_SKEW_MS = 5 * 60 * 1000;
const THREADS_IMAGE_CONTAINER_STATUS_MAX_ATTEMPTS = 10;
const THREADS_IMAGE_CONTAINER_STATUS_POLL_MS = 1000;
const THREADS_VIDEO_CONTAINER_STATUS_MAX_ATTEMPTS = 30;
const THREADS_VIDEO_CONTAINER_STATUS_POLL_MS = 2000;

type ThreadsGraphErrorPayload = {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    fbtrace_id?: string;
  };
};

type ThreadsCreateContainerResponse = ThreadsGraphErrorPayload & {
  id?: string;
};

type ThreadsPublishContainerResponse = ThreadsGraphErrorPayload & {
  id?: string;
};

type ThreadsContainerStatusResponse = ThreadsGraphErrorPayload & {
  id?: string;
  status?: string;
  error_message?: string;
};

type ThreadsPreparationState = {
  mode: "prepared_container";
  containerId: string;
  container: Record<string, unknown> | null;
};

const THREADS_CAROUSEL_MAX_ITEMS = 20;

function buildThreadsErrorMessage(
  fallback: string,
  payload?:
    | ThreadsCreateContainerResponse
    | ThreadsPublishContainerResponse
    | ThreadsContainerStatusResponse
    | Record<string, unknown>
    | null,
) {
  if (!payload) {
    return fallback;
  }

  const graphPayload = payload as ThreadsGraphErrorPayload;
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

async function markThreadsReconnectRequired(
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

export function buildThreadsCreateContainerUrl(
  publication: Pick<PublishablePublication, "variantBody" | "publicationMedia">,
) {
  const endpoint = new URL(`${THREADS_GRAPH_BASE}/me/threads`);

  if (publication.publicationMedia.length === 0) {
    endpoint.searchParams.set("media_type", "TEXT");
    endpoint.searchParams.set("text", publication.variantBody);
    return endpoint;
  }

  if (publication.publicationMedia.length !== 1) {
    throw new PermanentPublishError(
      "Threads publishing currently supports exactly one attached video or up to 20 attached images per post.",
      "threads_media_count_unsupported",
    );
  }

  const [media] = publication.publicationMedia;

  if (media.kind === "video") {
    if (
      !media.mimeType.startsWith("video/")
      || (media.mimeType !== "video/mp4" && media.mimeType !== "video/quicktime")
    ) {
      throw new PermanentPublishError(
        "Threads publishing currently supports MP4 or MOV video attachments only.",
        "threads_video_kind_unsupported",
      );
    }

    const videoUrl = buildSignedPublicationMediaUrl(media.id);
    const parsedVideoUrl = new URL(videoUrl);

    if (parsedVideoUrl.protocol !== "https:") {
      throw new PermanentPublishError(
        "Threads video publishing requires an HTTPS THREADS_APP_URL so Threads can fetch the scheduled video snapshot.",
        "threads_video_url_insecure",
      );
    }

    endpoint.searchParams.set("media_type", "VIDEO");
    endpoint.searchParams.set("video_url", videoUrl);
    endpoint.searchParams.set("text", publication.variantBody);

    return endpoint;
  }

  if (media.kind !== "image" || !media.mimeType.startsWith("image/")) {
    throw new PermanentPublishError(
      "Threads image publishing currently supports image attachments only.",
      "threads_image_kind_unsupported",
    );
  }

  const imageUrl = buildSignedPublicationMediaUrl(media.id);
  const parsedImageUrl = new URL(imageUrl);

  if (parsedImageUrl.protocol !== "https:") {
    throw new PermanentPublishError(
      "Threads image publishing requires an HTTPS THREADS_APP_URL so Threads can fetch the scheduled image snapshot.",
      "threads_image_url_insecure",
    );
  }

  endpoint.searchParams.set("media_type", "IMAGE");
  endpoint.searchParams.set("image_url", imageUrl);
  endpoint.searchParams.set("text", publication.variantBody);

  return endpoint;
}

function buildThreadsImageContainerUrl(params: {
  publicationMediaId: number;
  variantBody?: string;
  isCarouselItem?: boolean;
}) {
  const endpoint = new URL(`${THREADS_GRAPH_BASE}/me/threads`);
  const imageUrl = buildSignedPublicationMediaUrl(params.publicationMediaId);
  const parsedImageUrl = new URL(imageUrl);

  if (parsedImageUrl.protocol !== "https:") {
    throw new PermanentPublishError(
      "Threads image publishing requires an HTTPS THREADS_APP_URL so Threads can fetch the scheduled image snapshot.",
      "threads_image_url_insecure",
    );
  }

  endpoint.searchParams.set("media_type", "IMAGE");
  endpoint.searchParams.set("image_url", imageUrl);

  if (typeof params.variantBody === "string" && params.variantBody.trim()) {
    endpoint.searchParams.set("text", params.variantBody);
  }

  if (params.isCarouselItem) {
    endpoint.searchParams.set("is_carousel_item", "true");
  }

  return endpoint;
}

function buildThreadsVideoContainerUrl(params: {
  publicationMediaId: number;
  variantBody?: string;
  isCarouselItem?: boolean;
}) {
  const endpoint = new URL(`${THREADS_GRAPH_BASE}/me/threads`);
  const videoUrl = buildSignedPublicationMediaUrl(params.publicationMediaId);
  const parsedVideoUrl = new URL(videoUrl);

  if (parsedVideoUrl.protocol !== "https:") {
    throw new PermanentPublishError(
      "Threads video publishing requires an HTTPS THREADS_APP_URL so Threads can fetch the scheduled video snapshot.",
      "threads_video_url_insecure",
    );
  }

  endpoint.searchParams.set("media_type", "VIDEO");
  endpoint.searchParams.set("video_url", videoUrl);

  if (typeof params.variantBody === "string" && params.variantBody.trim()) {
    endpoint.searchParams.set("text", params.variantBody);
  }

  if (params.isCarouselItem) {
    endpoint.searchParams.set("is_carousel_item", "true");
  }

  return endpoint;
}

function buildThreadsCarouselContainerUrl(params: {
  variantBody: string;
  children: string[];
}) {
  const endpoint = new URL(`${THREADS_GRAPH_BASE}/me/threads`);
  endpoint.searchParams.set("media_type", "CAROUSEL");
  endpoint.searchParams.set("children", params.children.join(","));
  endpoint.searchParams.set("text", params.variantBody);
  return endpoint;
}

async function createThreadsContainerFromUrl(params: {
  publication: PublishablePublication;
  accessToken: string;
  endpoint: URL;
  fallbackRejectedMessage: string;
}) {
  const endpoint = params.endpoint;

  let response: Response;

  try {
    response = await fetch(endpoint.toString(), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
      },
    });
  } catch {
    throw new RetryablePublishError(
      "The Threads publishing endpoint could not be reached. A retry has been scheduled.",
      "threads_publish_network_error",
      null,
    );
  }

  const payload = (await response.json().catch(() => null)) as ThreadsCreateContainerResponse | null;

  if (response.ok && payload?.id) {
    return {
      containerId: payload.id,
      platformResponse: payload as Record<string, unknown> | null,
    };
  }

  if (response.status === 401) {
    await markThreadsReconnectRequired(params.publication, "expired");

    throw new ReconnectRequiredError(
      buildThreadsErrorMessage(
        "Threads did not accept the access token. Reconnect the account to continue publishing.",
        payload as Record<string, unknown> | null,
      ),
      "threads_access_token_rejected",
      payload as Record<string, unknown> | null,
    );
  }

  if (response.status === 429 || response.status >= 500) {
    throw new RetryablePublishError(
      buildThreadsErrorMessage(
        "Threads publishing is temporarily unavailable. A retry has been scheduled.",
        payload as Record<string, unknown> | null,
      ),
      response.status === 429 ? "threads_rate_limited" : "threads_publish_retryable",
      payload as Record<string, unknown> | null,
    );
  }

  throw new PermanentPublishError(
    buildThreadsErrorMessage(
      params.fallbackRejectedMessage,
      payload as Record<string, unknown> | null,
    ),
    "threads_publish_rejected",
    payload as Record<string, unknown> | null,
  );
}

async function waitForThreadsContainerReady(params: {
  publication: PublishablePublication;
  accessToken: string;
  containerId: string;
  maxAttempts?: number;
  pollMs?: number;
}) {
  const maxAttempts = params.maxAttempts ?? THREADS_IMAGE_CONTAINER_STATUS_MAX_ATTEMPTS;
  const pollMs = params.pollMs ?? THREADS_IMAGE_CONTAINER_STATUS_POLL_MS;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const endpoint = new URL(`${THREADS_GRAPH_BASE}/${params.containerId}`);
    endpoint.searchParams.set("fields", "status,error_message");
    endpoint.searchParams.set("access_token", params.accessToken);

    let response: Response;

    try {
      response = await fetch(endpoint.toString(), {
        method: "GET",
      });
    } catch {
      throw new RetryablePublishError(
        "The Threads container status endpoint could not be reached. A retry has been scheduled.",
        "threads_publish_network_error",
        null,
      );
    }

    const payload =
      (await response.json().catch(() => null)) as ThreadsContainerStatusResponse | null;
    const status = payload?.status?.trim().toUpperCase() ?? null;
    const errorCode = payload?.error?.code;

    if (response.status === 401 || errorCode === 190) {
      await markThreadsReconnectRequired(params.publication, "expired");

      throw new ReconnectRequiredError(
        buildThreadsErrorMessage(
          "Threads did not accept the access token. Reconnect the account to continue publishing.",
          payload as Record<string, unknown> | null,
        ),
        "threads_access_token_rejected",
        payload as Record<string, unknown> | null,
      );
    }

    if (!response.ok) {
      if (response.status === 429 || response.status >= 500) {
        throw new RetryablePublishError(
          buildThreadsErrorMessage(
            "Threads publishing is temporarily unavailable. A retry has been scheduled.",
            payload as Record<string, unknown> | null,
          ),
          response.status === 429 ? "threads_rate_limited" : "threads_publish_retryable",
          payload as Record<string, unknown> | null,
        );
      }

      throw new PermanentPublishError(
        buildThreadsErrorMessage(
          "Threads rejected the media container status request.",
          payload as Record<string, unknown> | null,
        ),
        "threads_publish_rejected",
        payload as Record<string, unknown> | null,
      );
    }

    if (status === "FINISHED" || status === "PUBLISHED") {
      return;
    }

    if (status === "ERROR" || status === "EXPIRED") {
      throw new PermanentPublishError(
        buildThreadsErrorMessage(
          "Threads reported that the media container could not be prepared for publishing.",
          payload as Record<string, unknown> | null,
        ),
        "threads_publish_rejected",
        payload as Record<string, unknown> | null,
      );
    }

    if (attempt < maxAttempts - 1) {
      await sleep(pollMs);
    }
  }

  throw new RetryablePublishError(
    "Threads is still processing the selected media. A retry has been scheduled.",
    "threads_media_processing",
    {
      containerId: params.containerId,
    },
  );
}

async function createThreadsContainer(
  publication: PublishablePublication,
  accessToken: string,
) {
  return createThreadsContainerFromUrl({
    publication,
    accessToken,
    endpoint: buildThreadsCreateContainerUrl(publication),
    fallbackRejectedMessage: "Threads rejected the post payload.",
  });
}

async function publishThreadsContainer(
  publication: PublishablePublication,
  accessToken: string,
  containerId: string,
) {
  const endpoint = new URL(`${THREADS_GRAPH_BASE}/me/threads_publish`);
  endpoint.searchParams.set("creation_id", containerId);

  let response: Response;

  try {
    response = await fetch(endpoint.toString(), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch {
    throw new RetryablePublishError(
      "The Threads publish endpoint could not be reached. A retry has been scheduled.",
      "threads_publish_network_error",
      null,
    );
  }

  const payload = (await response.json().catch(() => null)) as ThreadsPublishContainerResponse | null;

  if (response.ok && payload?.id) {
    return {
      externalPostId: payload.id,
      platformResponse: payload as Record<string, unknown> | null,
    } satisfies PublishResult;
  }

  if (response.status === 401) {
    await markThreadsReconnectRequired(publication, "expired");

    throw new ReconnectRequiredError(
      buildThreadsErrorMessage(
        "Threads did not accept the access token. Reconnect the account to continue publishing.",
        payload as Record<string, unknown> | null,
      ),
      "threads_access_token_rejected",
      payload as Record<string, unknown> | null,
    );
  }

  if (response.status === 429 || response.status >= 500) {
    throw new RetryablePublishError(
      buildThreadsErrorMessage(
        "Threads publish is temporarily unavailable. A retry has been scheduled.",
        payload as Record<string, unknown> | null,
      ),
      response.status === 429 ? "threads_rate_limited" : "threads_publish_retryable",
      payload as Record<string, unknown> | null,
    );
  }

  throw new PermanentPublishError(
    buildThreadsErrorMessage(
      "Threads rejected the container publish request.",
      payload as Record<string, unknown> | null,
    ),
    "threads_container_publish_rejected",
    payload as Record<string, unknown> | null,
  );
}

export async function publishThreadsPostWithOptionalMedia(
  publication: PublishablePublication,
  accessToken: string,
): Promise<PublishResult> {
  let containerResult:
    | {
        containerId: string;
        platformResponse: Record<string, unknown> | null;
      }
    | undefined;

  if (publication.publicationMedia.length > THREADS_CAROUSEL_MAX_ITEMS) {
    throw new PermanentPublishError(
      "Threads carousel publishing currently supports up to 20 attached images per post.",
      "threads_image_count_unsupported",
    );
  }

  const videoMedia = publication.publicationMedia.filter((media) => media.kind === "video");
  const imageMedia = publication.publicationMedia.filter((media) => media.kind === "image");

  if (publication.publicationMedia.length === 1 && videoMedia.length > 0) {
    if (videoMedia.length !== 1) {
      throw new PermanentPublishError(
        "Threads publishing currently supports exactly one attached video or up to 20 attached images per post.",
        "threads_media_count_unsupported",
      );
    }
  }

  for (const video of videoMedia) {
    if (
      video.kind !== "video"
      || !video.mimeType.startsWith("video/")
      || (video.mimeType !== "video/mp4" && video.mimeType !== "video/quicktime")
    ) {
      throw new PermanentPublishError(
        "Threads publishing currently supports MP4 or MOV video attachments only.",
        "threads_video_kind_unsupported",
      );
    }
  }

  for (const image of imageMedia) {
    if (image.kind !== "image" || !image.mimeType.startsWith("image/")) {
      throw new PermanentPublishError(
        "Threads image publishing currently supports image attachments only.",
        "threads_image_kind_unsupported",
      );
    }
  }

  if (publication.publicationMedia.length <= 1) {
    containerResult = await createThreadsContainer(publication, accessToken);

    if (publication.publicationMedia.length === 1) {
      const [media] = publication.publicationMedia;

      await waitForThreadsContainerReady({
        publication,
        accessToken,
        containerId: containerResult.containerId,
        maxAttempts:
          media?.kind === "video"
            ? THREADS_VIDEO_CONTAINER_STATUS_MAX_ATTEMPTS
            : THREADS_IMAGE_CONTAINER_STATUS_MAX_ATTEMPTS,
        pollMs:
          media?.kind === "video"
            ? THREADS_VIDEO_CONTAINER_STATUS_POLL_MS
            : THREADS_IMAGE_CONTAINER_STATUS_POLL_MS,
      });
    }
  } else {
    const childResults = await Promise.all(
      publication.publicationMedia.map((media) =>
        createThreadsContainerFromUrl({
          publication,
          accessToken,
          endpoint:
            media.kind === "video"
              ? buildThreadsVideoContainerUrl({
                  publicationMediaId: media.id,
                  isCarouselItem: true,
                })
              : buildThreadsImageContainerUrl({
                  publicationMediaId: media.id,
                  isCarouselItem: true,
                }),
          fallbackRejectedMessage:
            media.kind === "video"
              ? "Threads rejected one of the carousel video containers."
              : "Threads rejected one of the carousel image containers.",
        }),
      ),
    );

    for (const [index, childResult] of childResults.entries()) {
      const media = publication.publicationMedia[index];
      await waitForThreadsContainerReady({
        publication,
        accessToken,
        containerId: childResult.containerId,
        maxAttempts:
          media?.kind === "video"
            ? THREADS_VIDEO_CONTAINER_STATUS_MAX_ATTEMPTS
            : THREADS_IMAGE_CONTAINER_STATUS_MAX_ATTEMPTS,
        pollMs:
          media?.kind === "video"
            ? THREADS_VIDEO_CONTAINER_STATUS_POLL_MS
            : THREADS_IMAGE_CONTAINER_STATUS_POLL_MS,
      });
    }

    const carouselResult = await createThreadsContainerFromUrl({
      publication,
      accessToken,
      endpoint: buildThreadsCarouselContainerUrl({
        variantBody: publication.variantBody,
        children: childResults.map((result) => result.containerId),
      }),
      fallbackRejectedMessage: "Threads rejected the carousel container payload.",
    });

    containerResult = {
      containerId: carouselResult.containerId,
      platformResponse: {
        children: childResults.map((result) => result.platformResponse),
        carousel: carouselResult.platformResponse,
      },
    };

    await waitForThreadsContainerReady({
      publication,
      accessToken,
      containerId: carouselResult.containerId,
      maxAttempts: THREADS_IMAGE_CONTAINER_STATUS_MAX_ATTEMPTS,
      pollMs: THREADS_IMAGE_CONTAINER_STATUS_POLL_MS,
    });
  }

  const publishResult = await publishThreadsContainer(
    publication,
    accessToken,
    containerResult.containerId,
  );

  return {
    externalPostId: publishResult.externalPostId,
    platformResponse:
      containerResult.platformResponse || publishResult.platformResponse
        ? {
            container: containerResult.platformResponse,
            publish: publishResult.platformResponse,
          }
        : null,
  };
}

function hasOnlySingleThreadsVideo(publication: PublishablePublication) {
  const videoCount = publication.publicationMedia.filter((media) => media.kind === "video").length;
  return publication.publicationMedia.length === 1 && videoCount === 1;
}

function getThreadsAccessToken(publication: PublishablePublication) {
  if (!publication.accessToken?.trim()) {
    throw new ReconnectRequiredError(
      "The Threads connection no longer has an access token. Reconnect the account to continue publishing.",
      "threads_access_token_missing",
    );
  }

  if (
    publication.tokenExpiresAt &&
    publication.tokenExpiresAt.getTime() <= Date.now() + THREADS_TOKEN_REFRESH_SKEW_MS
  ) {
    throw new ReconnectRequiredError(
      "The Threads access token has expired or is about to expire. Reconnect the account to continue publishing.",
      "threads_access_token_expired",
    );
  }

  return publication.accessToken;
}

function isThreadsPreparationState(
  value: Record<string, unknown> | null | undefined,
): value is ThreadsPreparationState {
  return (
    !!value
    && value.mode === "prepared_container"
    && typeof value.containerId === "string"
    && value.containerId.trim().length > 0
    && (value.container === null
      || (typeof value.container === "object" && !Array.isArray(value.container)))
  );
}

export async function prepareThreadsPostWithOptionalMedia(
  publication: PublishablePublication,
  accessToken: string,
): Promise<PublishPreparationResult> {
  const videoMedia = publication.publicationMedia.filter((media) => media.kind === "video");
  const imageMedia = publication.publicationMedia.filter((media) => media.kind === "image");

  if (videoMedia.length !== 1 || imageMedia.length > 0 || publication.publicationMedia.length !== 1) {
    throw new PermanentPublishError(
      "Threads early preparation currently supports exactly one attached video.",
      "threads_preparation_not_supported",
    );
  }

  const containerResult = await createThreadsContainer(publication, accessToken);

  await waitForThreadsContainerReady({
    publication,
    accessToken,
    containerId: containerResult.containerId,
    maxAttempts: THREADS_VIDEO_CONTAINER_STATUS_MAX_ATTEMPTS,
    pollMs: THREADS_VIDEO_CONTAINER_STATUS_POLL_MS,
  });

  return {
    preparationState: {
      mode: "prepared_container",
      containerId: containerResult.containerId,
      container: containerResult.platformResponse,
    },
  };
}

export async function publishPreparedThreadsPost(
  publication: PublishablePublication,
  accessToken: string,
): Promise<PublishResult> {
  const preparationState = publication.publicationPreparation ?? null;

  if (!isThreadsPreparationState(preparationState)) {
    throw new PermanentPublishError(
      "Threads media preparation is missing or invalid for this scheduled post.",
      "threads_preparation_missing",
    );
  }

  const publishResult = await publishThreadsContainer(
    publication,
    accessToken,
    preparationState.containerId,
  );

  return {
    externalPostId: publishResult.externalPostId,
    platformResponse:
      preparationState.container || publishResult.platformResponse
        ? {
            container: preparationState.container,
            publish: publishResult.platformResponse,
          }
        : null,
  };
}

export class ThreadsPublishingAdapter implements PublishingAdapter {
  canPrepareBeforeScheduledTime(publication: PublishablePublication) {
    return hasOnlySingleThreadsVideo(publication);
  }

  async prepare(publication: PublishablePublication): Promise<PublishPreparationResult> {
    if (!publication.variantBody.trim()) {
      throw new PermanentPublishError(
        "Threads posts require text content.",
        "threads_text_missing",
      );
    }

    let accessToken: string;

    try {
      accessToken = getThreadsAccessToken(publication);
    } catch (error) {
      await markThreadsReconnectRequired(publication, "expired");
      throw error;
    }

    return prepareThreadsPostWithOptionalMedia(publication, accessToken);
  }

  async publishPrepared(publication: PublishablePublication): Promise<PublishResult> {
    if (!publication.variantBody.trim()) {
      throw new PermanentPublishError(
        "Threads posts require text content.",
        "threads_text_missing",
      );
    }

    let accessToken: string;

    try {
      accessToken = getThreadsAccessToken(publication);
    } catch (error) {
      await markThreadsReconnectRequired(publication, "expired");
      throw error;
    }

    const result = await publishPreparedThreadsPost(publication, accessToken);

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
        "Threads posts require text content.",
        "threads_text_missing",
      );
    }

    let accessToken: string;

    try {
      accessToken = getThreadsAccessToken(publication);
    } catch (error) {
      await markThreadsReconnectRequired(publication, "expired");
      throw error;
    }

    const result = await publishThreadsPostWithOptionalMedia(publication, accessToken);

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
