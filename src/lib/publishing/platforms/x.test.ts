import assert from "node:assert/strict";
import test from "node:test";

import sharp from "sharp";

import { getMediaStorage } from "@/lib/media/storage";
import type { PublishablePublication } from "@/lib/publishing/platforms/types";

import { publishXPostWithOptionalImage } from "./x";

const originalFetch = globalThis.fetch;

function createPublication(overrides?: Partial<PublishablePublication>): PublishablePublication {
  return {
    publicationId: 1,
    scheduledFor: new Date("2026-04-01T12:00:00.000Z"),
    nextRetryAt: null,
    retryCount: 0,
    variantId: 1,
    variantTitle: null,
    variantBody: "X image test body",
    variantStatus: "ready",
    variantPlatform: "x",
    contentItemTitle: null,
    connectedAccountId: 1,
    connectedAccountPlatformAccountId: "x-user-123",
    connectedAccountStatus: "active",
    connectedAccountPlatform: "x",
    connectedAccountLabel: "Test X",
    connectedAccountHandle: "@testx",
    connectedAccountMetadata: {},
    authorizationId: 1,
    authorizationProvider: "x",
    authorizationStatus: "active",
    accessToken: "oauth2-access-token",
    refreshToken: "oauth2-refresh-token",
    tokenExpiresAt: null,
    publicationMedia: [],
    ...overrides,
  };
}

test.afterEach(() => {
  globalThis.fetch = originalFetch;
});

test.after(async () => {
  await globalThis.__cmdSocialSql?.end({ timeout: 0 });
  globalThis.__cmdSocialSql = undefined;
  globalThis.__cmdSocialDb = undefined;
});

test("uploads one image to X and creates the tweet with media_ids", async () => {
  const storageKey = `tests/x-${Date.now()}-image.png`;
  const imageBytes = Buffer.from("fake-x-image");

  await getMediaStorage().save({
    storageKey,
    bytes: imageBytes,
  });

  const publication = createPublication({
    publicationMedia: [
      {
        id: 5,
        kind: "image",
        storageKey,
        originalFilename: "image.png",
        mimeType: "image/png",
        byteSize: imageBytes.byteLength,
        width: 1200,
        height: 630,
        durationSeconds: null,
        metadata: {},
        sortOrder: 0,
      },
    ],
  });

  const calls: Array<{
    method: string;
    url: string;
    authorization: string | null;
    contentType: string | null;
    body: string | Record<string, unknown> | null;
  }> = [];

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const parsedUrl = new URL(url);
    const method = init?.method ?? "GET";
    const headers = new Headers(init?.headers);
    const body = typeof init?.body === "string"
      ? (
        headers.get("Content-Type") === "application/json"
          ? JSON.parse(init.body)
          : init.body
      )
      : null;

    calls.push({
      method,
      url,
      authorization: headers.get("Authorization"),
      contentType: headers.get("Content-Type"),
      body,
    });

    if (
      parsedUrl.origin === "https://api.x.com"
      && parsedUrl.pathname === "/2/media/upload/initialize"
    ) {
      return new Response(
        JSON.stringify({
          data: {
            id: "media-123",
            media_key: "13_media-123",
            size: imageBytes.byteLength,
          },
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (
      parsedUrl.origin === "https://api.x.com"
      && parsedUrl.pathname === "/2/media/upload/media-123/append"
    ) {
      return new Response(
        JSON.stringify({
          data: {
            expires_at: 1_775_955_600,
          },
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (
      parsedUrl.origin === "https://api.x.com"
      && parsedUrl.pathname === "/2/media/upload/media-123/finalize"
    ) {
      return new Response(
        JSON.stringify({
          data: {
            id: "media-123",
            media_key: "13_media-123",
            size: imageBytes.byteLength,
            processing_info: {
              state: "succeeded",
            },
          },
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (parsedUrl.origin === "https://api.x.com" && parsedUrl.pathname === "/2/tweets") {
      return new Response(
        JSON.stringify({
          data: {
            id: "tweet-123",
            text: "X image test body",
          },
        }),
        {
          status: 201,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    throw new Error(`Unexpected fetch call: ${method} ${url}`);
  };

  try {
    const result = await publishXPostWithOptionalImage(publication, "oauth2-access-token");

    assert.equal(result.externalPostId, "tweet-123");
    assert.equal(calls.length, 4);
    assert.equal(calls[0]?.method, "POST");
    assert.equal(calls[0]?.url, "https://api.x.com/2/media/upload/initialize");
    assert.equal(calls[0]?.authorization, "Bearer oauth2-access-token");
    assert.equal(calls[0]?.contentType, "application/json");
    assert.deepEqual(calls[0]?.body, {
      media_category: "tweet_image",
      media_type: "image/png",
      total_bytes: imageBytes.byteLength,
    });

    assert.equal(calls[1]?.method, "POST");
    assert.equal(calls[1]?.url, "https://api.x.com/2/media/upload/media-123/append");
    assert.equal(calls[1]?.authorization, "Bearer oauth2-access-token");
    assert.deepEqual(calls[1]?.body, {
      media: imageBytes.toString("base64"),
      segment_index: 0,
    });

    assert.equal(calls[2]?.method, "POST");
    assert.equal(calls[2]?.url, "https://api.x.com/2/media/upload/media-123/finalize");
    assert.equal(calls[2]?.authorization, "Bearer oauth2-access-token");
    assert.equal(calls[2]?.body, null);

    assert.equal(calls[3]?.method, "POST");
    assert.equal(calls[3]?.url, "https://api.x.com/2/tweets");
    assert.equal(calls[3]?.authorization, "Bearer oauth2-access-token");
    assert.deepEqual(calls[3]?.body, {
      text: "X image test body",
      media: {
        media_ids: ["media-123"],
      },
    });

    assert.deepEqual(result.platformResponse, {
      uploads: [
        {
          initialize: {
            data: {
              id: "media-123",
              media_key: "13_media-123",
              size: imageBytes.byteLength,
            },
          },
          append: {
            data: {
              expires_at: 1_775_955_600,
            },
          },
          finalize: {
            data: {
              id: "media-123",
              media_key: "13_media-123",
              size: imageBytes.byteLength,
              processing_info: {
                state: "succeeded",
              },
            },
          },
        },
      ],
      post: {
        data: {
          id: "tweet-123",
          text: "X image test body",
        },
      },
    });
  } finally {
    await getMediaStorage().delete(storageKey);
  }
});

test("compresses oversized X images before upload when they are above 5MB", async () => {
  const imageStorageKey = `tests/x-${Date.now()}-oversized-image.png`;
  const width = 2200;
  const height = 2200;
  const rawBytes = Buffer.alloc(width * height * 3);

  for (let index = 0; index < rawBytes.length; index += 1) {
    rawBytes[index] = index % 251;
  }

  const oversizedImageBytes = await sharp(rawBytes, {
    raw: {
      width,
      height,
      channels: 3,
    },
  })
    .png({ compressionLevel: 0 })
    .toBuffer();

  assert.ok(oversizedImageBytes.byteLength > 5 * 1024 * 1024);

  await getMediaStorage().save({
    storageKey: imageStorageKey,
    bytes: oversizedImageBytes,
  });

  const publication = createPublication({
    publicationMedia: [
      {
        id: 14,
        kind: "image",
        storageKey: imageStorageKey,
        originalFilename: "oversized.png",
        mimeType: "image/png",
        byteSize: oversizedImageBytes.byteLength,
        width,
        height,
        durationSeconds: null,
        metadata: {},
        sortOrder: 0,
      },
    ],
  });

  let initializeBody: { media_type?: unknown; total_bytes?: unknown } | null = null;

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const parsedUrl = new URL(url);
    const method = init?.method ?? "GET";
    const headers = new Headers(init?.headers);
    const body = typeof init?.body === "string"
      ? (
        headers.get("Content-Type") === "application/json"
          ? JSON.parse(init.body)
          : init.body
      )
      : null;

    if (
      parsedUrl.origin === "https://api.x.com"
      && parsedUrl.pathname === "/2/media/upload/initialize"
    ) {
      initializeBody = body as Record<string, unknown>;

      return new Response(
        JSON.stringify({
          data: {
            id: "media-compressed-123",
            media_key: "13_media-compressed-123",
            size: (body as Record<string, unknown>).total_bytes,
          },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    if (
      parsedUrl.origin === "https://api.x.com"
      && parsedUrl.pathname.endsWith("/append")
    ) {
      return new Response(JSON.stringify({ data: { expires_at: 1_775_955_600 } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (
      parsedUrl.origin === "https://api.x.com"
      && parsedUrl.pathname.endsWith("/finalize")
    ) {
      return new Response(
        JSON.stringify({
          data: {
            id: "media-compressed-123",
            media_key: "13_media-compressed-123",
            size: Number(initializeBody?.total_bytes ?? 0),
          },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    if (parsedUrl.origin === "https://api.x.com" && parsedUrl.pathname === "/2/tweets") {
      return new Response(
        JSON.stringify({
          data: {
            id: "tweet-compressed-image-123",
            text: "X image test body",
          },
        }),
        {
          status: 201,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    throw new Error(`Unexpected fetch call: ${method} ${url}`);
  };

  try {
    const result = await publishXPostWithOptionalImage(publication, "oauth2-access-token");
    assert.equal(result.externalPostId, "tweet-compressed-image-123");
    assert.ok(initializeBody);
    const requestBody = initializeBody as { media_type?: unknown; total_bytes?: unknown };
    assert.equal(requestBody.media_type, "image/jpeg");
    assert.equal(typeof requestBody.total_bytes, "number");
    assert.ok(Number(requestBody.total_bytes) <= 5 * 1024 * 1024);
    assert.ok(Number(requestBody.total_bytes) < oversizedImageBytes.byteLength);
  } finally {
    await getMediaStorage().delete(imageStorageKey);
  }
});

test("uploads one MP4 video to X and creates the tweet with the video media_id", async () => {
  const storageKey = `tests/x-${Date.now()}-video.mp4`;
  const videoBytes = Buffer.from("fake-x-video");

  await getMediaStorage().save({
    storageKey,
    bytes: videoBytes,
  });

  const publication = createPublication({
    publicationMedia: [
      {
        id: 6,
        kind: "video",
        storageKey,
        originalFilename: "clip.mp4",
        mimeType: "video/mp4",
        byteSize: videoBytes.byteLength,
        width: 1080,
        height: 1920,
        durationSeconds: 8,
        metadata: {},
        sortOrder: 0,
      },
    ],
  });

  const calls: Array<{
    method: string;
    url: string;
    authorization: string | null;
    contentType: string | null;
    body: string | Record<string, unknown> | null;
  }> = [];

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const parsedUrl = new URL(url);
    const method = init?.method ?? "GET";
    const headers = new Headers(init?.headers);
    const body = typeof init?.body === "string"
      ? (
        headers.get("Content-Type") === "application/json"
          ? JSON.parse(init.body)
          : init.body
      )
      : null;

    calls.push({
      method,
      url,
      authorization: headers.get("Authorization"),
      contentType: headers.get("Content-Type"),
      body,
    });

    if (
      parsedUrl.origin === "https://api.x.com"
      && parsedUrl.pathname === "/2/media/upload/initialize"
    ) {
      return new Response(
        JSON.stringify({
          data: {
            id: "media-video-123",
            media_key: "13_media-video-123",
            size: videoBytes.byteLength,
          },
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (
      parsedUrl.origin === "https://api.x.com"
      && parsedUrl.pathname === "/2/media/upload/media-video-123/append"
    ) {
      return new Response(
        JSON.stringify({
          data: {
            expires_at: 1_775_955_600,
          },
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (
      parsedUrl.origin === "https://api.x.com"
      && parsedUrl.pathname === "/2/media/upload/media-video-123/finalize"
    ) {
      return new Response(
        JSON.stringify({
          data: {
            id: "media-video-123",
            media_key: "13_media-video-123",
            size: videoBytes.byteLength,
            processing_info: {
              state: "pending",
              check_after_secs: 0,
            },
          },
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (
      parsedUrl.origin === "https://api.x.com"
      && parsedUrl.pathname === "/2/media/upload"
      && parsedUrl.searchParams.get("command") === "STATUS"
      && parsedUrl.searchParams.get("media_id") === "media-video-123"
    ) {
      return new Response(
        JSON.stringify({
          data: {
            id: "media-video-123",
            media_key: "13_media-video-123",
            size: videoBytes.byteLength,
            processing_info: {
              state: "succeeded",
            },
          },
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (parsedUrl.origin === "https://api.x.com" && parsedUrl.pathname === "/2/tweets") {
      return new Response(
        JSON.stringify({
          data: {
            id: "tweet-video-123",
            text: "X image test body",
          },
        }),
        {
          status: 201,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    throw new Error(`Unexpected fetch call: ${method} ${url}`);
  };

  try {
    const result = await publishXPostWithOptionalImage(publication, "oauth2-access-token", {
      statusPollIntervalMs: 0,
      statusTimeoutMs: 1_000,
    });

    assert.equal(result.externalPostId, "tweet-video-123");
    assert.equal(calls[0]?.url, "https://api.x.com/2/media/upload/initialize");
    assert.deepEqual(calls[0]?.body, {
      media_category: "tweet_video",
      media_type: "video/mp4",
      total_bytes: videoBytes.byteLength,
    });
    assert.equal(calls[1]?.url, "https://api.x.com/2/media/upload/media-video-123/append");
    assert.deepEqual(calls[1]?.body, {
      media: videoBytes.toString("base64"),
      segment_index: 0,
    });
    assert.equal(calls[2]?.url, "https://api.x.com/2/media/upload/media-video-123/finalize");
    assert.equal(
      calls[3]?.url,
      "https://api.x.com/2/media/upload?command=STATUS&media_id=media-video-123",
    );
    assert.deepEqual(calls[4]?.body, {
      text: "X image test body",
      media: {
        media_ids: ["media-video-123"],
      },
    });
  } finally {
    await getMediaStorage().delete(storageKey);
  }
});

test("uploads mixed image and video media to X and creates the tweet with both media_ids", async () => {
  const imageStorageKey = `tests/x-${Date.now()}-mixed-image.png`;
  const videoStorageKey = `tests/x-${Date.now()}-mixed-video.mp4`;
  const imageBytes = Buffer.from("fake-x-mixed-image");
  const videoBytes = Buffer.from("fake-x-mixed-video");

  await getMediaStorage().save({
    storageKey: imageStorageKey,
    bytes: imageBytes,
  });

  await getMediaStorage().save({
    storageKey: videoStorageKey,
    bytes: videoBytes,
  });

  const publication = createPublication({
    publicationMedia: [
      {
        id: 7,
        kind: "image",
        storageKey: imageStorageKey,
        originalFilename: "image.png",
        mimeType: "image/png",
        byteSize: imageBytes.byteLength,
        width: 1200,
        height: 630,
        durationSeconds: null,
        metadata: {},
        sortOrder: 0,
      },
      {
        id: 8,
        kind: "video",
        storageKey: videoStorageKey,
        originalFilename: "clip.mp4",
        mimeType: "video/mp4",
        byteSize: videoBytes.byteLength,
        width: 1080,
        height: 1920,
        durationSeconds: 8,
        metadata: {},
        sortOrder: 1,
      },
    ],
  });

  const calls: Array<{
    method: string;
    url: string;
    authorization: string | null;
    contentType: string | null;
    body: string | Record<string, unknown> | null;
  }> = [];

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const parsedUrl = new URL(url);
    const method = init?.method ?? "GET";
    const headers = new Headers(init?.headers);
    const body = typeof init?.body === "string"
      ? (
        headers.get("Content-Type") === "application/json"
          ? JSON.parse(init.body)
          : init.body
      )
      : null;

    calls.push({
      method,
      url,
      authorization: headers.get("Authorization"),
      contentType: headers.get("Content-Type"),
      body,
    });

    if (
      parsedUrl.origin === "https://api.x.com"
      && parsedUrl.pathname === "/2/media/upload/initialize"
    ) {
      const request = body as Record<string, unknown>;
      const isVideo = request.media_category === "tweet_video";

      return new Response(
        JSON.stringify({
          data: {
            id: isVideo ? "media-video-456" : "media-image-456",
            media_key: isVideo ? "13_media-video-456" : "13_media-image-456",
            size: isVideo ? videoBytes.byteLength : imageBytes.byteLength,
          },
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (
      parsedUrl.origin === "https://api.x.com"
      && parsedUrl.pathname === "/2/media/upload/media-image-456/append"
    ) {
      return new Response(
        JSON.stringify({
          data: {
            expires_at: 1_775_955_600,
          },
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (
      parsedUrl.origin === "https://api.x.com"
      && parsedUrl.pathname === "/2/media/upload/media-video-456/append"
    ) {
      return new Response(
        JSON.stringify({
          data: {
            expires_at: 1_775_955_601,
          },
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (
      parsedUrl.origin === "https://api.x.com"
      && parsedUrl.pathname === "/2/media/upload/media-image-456/finalize"
    ) {
      return new Response(
        JSON.stringify({
          data: {
            id: "media-image-456",
            media_key: "13_media-image-456",
            size: imageBytes.byteLength,
            processing_info: {
              state: "succeeded",
            },
          },
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (
      parsedUrl.origin === "https://api.x.com"
      && parsedUrl.pathname === "/2/media/upload/media-video-456/finalize"
    ) {
      return new Response(
        JSON.stringify({
          data: {
            id: "media-video-456",
            media_key: "13_media-video-456",
            size: videoBytes.byteLength,
            processing_info: {
              state: "succeeded",
            },
          },
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (parsedUrl.origin === "https://api.x.com" && parsedUrl.pathname === "/2/tweets") {
      return new Response(
        JSON.stringify({
          data: {
            id: "tweet-mixed-123",
            text: "X image test body",
          },
        }),
        {
          status: 201,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    throw new Error(`Unexpected fetch call: ${method} ${url}`);
  };

  try {
    const result = await publishXPostWithOptionalImage(publication, "oauth2-access-token");

    assert.equal(result.externalPostId, "tweet-mixed-123");
    assert.deepEqual((calls.at(-1)?.body as Record<string, unknown>)?.media, {
      media_ids: ["media-image-456", "media-video-456"],
    });
  } finally {
    await getMediaStorage().delete(imageStorageKey);
    await getMediaStorage().delete(videoStorageKey);
  }
});

test("uploads multiple videos to X and creates the tweet with both video media_ids", async () => {
  const firstVideoStorageKey = `tests/x-${Date.now()}-video-one.mp4`;
  const secondVideoStorageKey = `tests/x-${Date.now()}-video-two.mp4`;
  const firstVideoBytes = Buffer.from("fake-x-video-one");
  const secondVideoBytes = Buffer.from("fake-x-video-two");

  await getMediaStorage().save({
    storageKey: firstVideoStorageKey,
    bytes: firstVideoBytes,
  });

  await getMediaStorage().save({
    storageKey: secondVideoStorageKey,
    bytes: secondVideoBytes,
  });

  const publication = createPublication({
    publicationMedia: [
      {
        id: 9,
        kind: "video",
        storageKey: firstVideoStorageKey,
        originalFilename: "one.mp4",
        mimeType: "video/mp4",
        byteSize: firstVideoBytes.byteLength,
        width: 1080,
        height: 1920,
        durationSeconds: 8,
        metadata: {},
        sortOrder: 0,
      },
      {
        id: 10,
        kind: "video",
        storageKey: secondVideoStorageKey,
        originalFilename: "two.mp4",
        mimeType: "video/mp4",
        byteSize: secondVideoBytes.byteLength,
        width: 1080,
        height: 1920,
        durationSeconds: 12,
        metadata: {},
        sortOrder: 1,
      },
    ],
  });

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const parsedUrl = new URL(url);
    const method = init?.method ?? "GET";
    const headers = new Headers(init?.headers);
    const body = typeof init?.body === "string"
      ? (
        headers.get("Content-Type") === "application/json"
          ? JSON.parse(init.body)
          : init.body
      )
      : null;

    if (
      parsedUrl.origin === "https://api.x.com"
      && parsedUrl.pathname === "/2/media/upload/initialize"
    ) {
      return new Response(
        JSON.stringify({
          data: {
            id: body && (body as Record<string, unknown>).total_bytes === firstVideoBytes.byteLength
              ? "media-video-a"
              : "media-video-b",
            media_key: "13_media-video",
            size: (body as Record<string, unknown>).total_bytes,
          },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    if (
      parsedUrl.origin === "https://api.x.com"
      && parsedUrl.pathname.endsWith("/append")
    ) {
      return new Response(JSON.stringify({ data: { expires_at: 1_775_955_600 } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (
      parsedUrl.origin === "https://api.x.com"
      && parsedUrl.pathname.endsWith("/finalize")
    ) {
      const mediaId = parsedUrl.pathname.split("/")[4];
      return new Response(
        JSON.stringify({
          data: {
            id: mediaId,
            media_key: `13_${mediaId}`,
            size: mediaId === "media-video-a" ? firstVideoBytes.byteLength : secondVideoBytes.byteLength,
            processing_info: { state: "succeeded" },
          },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    if (parsedUrl.origin === "https://api.x.com" && parsedUrl.pathname === "/2/tweets") {
      return new Response(
        JSON.stringify({
          data: {
            id: "tweet-two-videos-123",
            text: "X image test body",
          },
        }),
        {
          status: 201,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    throw new Error(`Unexpected fetch call: ${method} ${url}`);
  };

  try {
    const result = await publishXPostWithOptionalImage(publication, "oauth2-access-token");
    assert.equal(result.externalPostId, "tweet-two-videos-123");
  } finally {
    await getMediaStorage().delete(firstVideoStorageKey);
    await getMediaStorage().delete(secondVideoStorageKey);
  }
});

test("uploads one image and two videos to X and creates the tweet with all media_ids", async () => {
  const imageStorageKey = `tests/x-${Date.now()}-mixed-rich-image.png`;
  const firstVideoStorageKey = `tests/x-${Date.now()}-mixed-rich-video-one.mp4`;
  const secondVideoStorageKey = `tests/x-${Date.now()}-mixed-rich-video-two.mp4`;
  const imageBytes = Buffer.from("fake-x-rich-image");
  const firstVideoBytes = Buffer.from("fake-x-rich-video-one");
  const secondVideoBytes = Buffer.from("fake-x-rich-video-two-longer");

  await getMediaStorage().save({ storageKey: imageStorageKey, bytes: imageBytes });
  await getMediaStorage().save({ storageKey: firstVideoStorageKey, bytes: firstVideoBytes });
  await getMediaStorage().save({ storageKey: secondVideoStorageKey, bytes: secondVideoBytes });

  const publication = createPublication({
    publicationMedia: [
      {
        id: 11,
        kind: "image",
        storageKey: imageStorageKey,
        originalFilename: "image.png",
        mimeType: "image/png",
        byteSize: imageBytes.byteLength,
        width: 1200,
        height: 630,
        durationSeconds: null,
        metadata: {},
        sortOrder: 0,
      },
      {
        id: 12,
        kind: "video",
        storageKey: firstVideoStorageKey,
        originalFilename: "one.mp4",
        mimeType: "video/mp4",
        byteSize: firstVideoBytes.byteLength,
        width: 1080,
        height: 1920,
        durationSeconds: 8,
        metadata: {},
        sortOrder: 1,
      },
      {
        id: 13,
        kind: "video",
        storageKey: secondVideoStorageKey,
        originalFilename: "two.mp4",
        mimeType: "video/mp4",
        byteSize: secondVideoBytes.byteLength,
        width: 1080,
        height: 1920,
        durationSeconds: 9,
        metadata: {},
        sortOrder: 2,
      },
    ],
  });

  let tweetBody: Record<string, unknown> | null = null;

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const parsedUrl = new URL(url);
    const method = init?.method ?? "GET";
    const headers = new Headers(init?.headers);
    const body = typeof init?.body === "string"
      ? (
        headers.get("Content-Type") === "application/json"
          ? JSON.parse(init.body)
          : init.body
      )
      : null;

    if (
      parsedUrl.origin === "https://api.x.com"
      && parsedUrl.pathname === "/2/media/upload/initialize"
    ) {
      const totalBytes = (body as Record<string, unknown>).total_bytes;
      const mediaId = totalBytes === imageBytes.byteLength
        ? "media-image-rich"
        : totalBytes === firstVideoBytes.byteLength
          ? "media-video-rich-1"
          : "media-video-rich-2";

      return new Response(
        JSON.stringify({
          data: {
            id: mediaId,
            media_key: `13_${mediaId}`,
            size: totalBytes,
          },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    if (
      parsedUrl.origin === "https://api.x.com"
      && parsedUrl.pathname.endsWith("/append")
    ) {
      return new Response(JSON.stringify({ data: { expires_at: 1_775_955_600 } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (
      parsedUrl.origin === "https://api.x.com"
      && parsedUrl.pathname.endsWith("/finalize")
    ) {
      const mediaId = parsedUrl.pathname.split("/")[4];
      return new Response(
        JSON.stringify({
          data: {
            id: mediaId,
            media_key: `13_${mediaId}`,
            size: 123,
            processing_info: { state: "succeeded" },
          },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    if (parsedUrl.origin === "https://api.x.com" && parsedUrl.pathname === "/2/tweets") {
      tweetBody = body as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          data: {
            id: "tweet-rich-mixed-123",
            text: "X image test body",
          },
        }),
        {
          status: 201,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    throw new Error(`Unexpected fetch call: ${method} ${url}`);
  };

  try {
    const result = await publishXPostWithOptionalImage(publication, "oauth2-access-token");
    assert.equal(result.externalPostId, "tweet-rich-mixed-123");
    assert.deepEqual(tweetBody, {
      text: "X image test body",
      media: {
        media_ids: ["media-image-rich", "media-video-rich-1", "media-video-rich-2"],
      },
    });
  } finally {
    await getMediaStorage().delete(imageStorageKey);
    await getMediaStorage().delete(firstVideoStorageKey);
    await getMediaStorage().delete(secondVideoStorageKey);
  }
});

test("uploads up to four images to X and creates the tweet with ordered media_ids", async () => {
  const imageOne = Buffer.from("fake-x-image-one");
  const imageTwo = Buffer.from("fake-x-image-two");
  const imageOneStorageKey = `tests/x-${Date.now()}-one.png`;
  const imageTwoStorageKey = `tests/x-${Date.now()}-two.png`;

  await getMediaStorage().save({
    storageKey: imageOneStorageKey,
    bytes: imageOne,
  });

  await getMediaStorage().save({
    storageKey: imageTwoStorageKey,
    bytes: imageTwo,
  });

  const publication = createPublication({
    publicationMedia: [
      {
        id: 2,
        kind: "image",
        storageKey: imageTwoStorageKey,
        originalFilename: "two.png",
        mimeType: "image/png",
        byteSize: imageTwo.byteLength,
        width: 100,
        height: 100,
        durationSeconds: null,
        metadata: {},
        sortOrder: 1,
      },
      {
        id: 1,
        kind: "image",
        storageKey: imageOneStorageKey,
        originalFilename: "one.png",
        mimeType: "image/png",
        byteSize: imageOne.byteLength,
        width: 100,
        height: 100,
        durationSeconds: null,
        metadata: {},
        sortOrder: 0,
      },
    ],
  });

  const initializeBodies: Array<Record<string, unknown>> = [];
  const appendBodies: Array<Record<string, unknown>> = [];
  let postBody: Record<string, unknown> | null = null;

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const parsedUrl = new URL(url);
    const method = init?.method ?? "GET";
    const headers = new Headers(init?.headers);
    const body = typeof init?.body === "string"
      ? (
        headers.get("Content-Type") === "application/json"
          ? JSON.parse(init.body)
          : init.body
      )
      : null;

    if (
      parsedUrl.origin === "https://api.x.com"
      && parsedUrl.pathname === "/2/media/upload/initialize"
      && method === "POST"
    ) {
      initializeBodies.push(body as Record<string, unknown>);
      const mediaId = `media-${initializeBodies.length}`;
      const size = mediaId === "media-1" ? imageOne.byteLength : imageTwo.byteLength;

      return new Response(
        JSON.stringify({
          data: {
            id: mediaId,
            media_key: `13_${mediaId}`,
            size,
          },
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (
      parsedUrl.origin === "https://api.x.com"
      && parsedUrl.pathname.startsWith("/2/media/upload/media-")
      && parsedUrl.pathname.endsWith("/append")
      && method === "POST"
    ) {
      appendBodies.push(body as Record<string, unknown>);

      return new Response(
        JSON.stringify({
          data: {
            expires_at: 1_775_955_600,
          },
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (
      parsedUrl.origin === "https://api.x.com"
      && parsedUrl.pathname.startsWith("/2/media/upload/media-")
      && parsedUrl.pathname.endsWith("/finalize")
      && method === "POST"
    ) {
      const mediaId = parsedUrl.pathname.split("/")[4];
      const size = mediaId === "media-1" ? imageOne.byteLength : imageTwo.byteLength;

      return new Response(
        JSON.stringify({
          data: {
            id: mediaId,
            media_key: `13_${mediaId}`,
            size,
            processing_info: {
              state: "succeeded",
            },
          },
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (parsedUrl.origin === "https://api.x.com" && parsedUrl.pathname === "/2/tweets") {
      postBody = body as Record<string, unknown>;

      return new Response(
        JSON.stringify({
          data: {
            id: "tweet-456",
            text: "X image test body",
          },
        }),
        {
          status: 201,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    throw new Error(`Unexpected fetch call: ${method} ${url}`);
  };

  try {
    const result = await publishXPostWithOptionalImage(publication, "oauth2-access-token");

    assert.equal(result.externalPostId, "tweet-456");
    assert.deepEqual(initializeBodies, [
      {
        media_category: "tweet_image",
        media_type: "image/png",
        total_bytes: imageOne.byteLength,
      },
      {
        media_category: "tweet_image",
        media_type: "image/png",
        total_bytes: imageTwo.byteLength,
      },
    ]);
    assert.deepEqual(appendBodies, [
      {
        media: imageOne.toString("base64"),
        segment_index: 0,
      },
      {
        media: imageTwo.toString("base64"),
        segment_index: 0,
      },
    ]);
    assert.deepEqual(postBody, {
      text: "X image test body",
      media: {
        media_ids: ["media-1", "media-2"],
      },
    });
    assert.deepEqual(result.platformResponse, {
      uploads: [
        {
          initialize: {
            data: {
              id: "media-1",
              media_key: "13_media-1",
              size: imageOne.byteLength,
            },
          },
          append: {
            data: {
              expires_at: 1_775_955_600,
            },
          },
          finalize: {
            data: {
              id: "media-1",
              media_key: "13_media-1",
              size: imageOne.byteLength,
              processing_info: {
                state: "succeeded",
              },
            },
          },
        },
        {
          initialize: {
            data: {
              id: "media-2",
              media_key: "13_media-2",
              size: imageTwo.byteLength,
            },
          },
          append: {
            data: {
              expires_at: 1_775_955_600,
            },
          },
          finalize: {
            data: {
              id: "media-2",
              media_key: "13_media-2",
              size: imageTwo.byteLength,
              processing_info: {
                state: "succeeded",
              },
            },
          },
        },
      ],
      post: {
        data: {
          id: "tweet-456",
          text: "X image test body",
        },
      },
    });
  } finally {
    await getMediaStorage().delete(imageOneStorageKey);
    await getMediaStorage().delete(imageTwoStorageKey);
  }
});

test("rejects X posts with more than four attached images", async () => {
  const publication = createPublication({
    publicationMedia: Array.from({ length: 5 }, (_, index) => ({
      id: index + 1,
      kind: "image" as const,
      storageKey: `tests/x-${index + 1}.png`,
      originalFilename: `${index + 1}.png`,
      mimeType: "image/png",
      byteSize: 10,
      width: 100,
      height: 100,
      durationSeconds: null,
      metadata: {},
      sortOrder: index,
    })),
  });

  await assert.rejects(
    () => publishXPostWithOptionalImage(publication, "oauth2-access-token"),
    (error: unknown) => {
      assert.equal((error as { code?: string }).code, "x_media_count_unsupported");
      return true;
    },
  );
});
