import assert from "node:assert/strict";
import test from "node:test";

import { getMediaStorage } from "@/lib/media/storage";
import type { PublishablePublication } from "@/lib/publishing/platforms/types";

import { publishLinkedInPostWithOptionalImage } from "./linkedin";

const originalFetch = globalThis.fetch;

function createPublication(overrides?: Partial<PublishablePublication>): PublishablePublication {
  return {
    publicationId: 1,
    scheduledFor: new Date("2026-03-30T12:00:00.000Z"),
    nextRetryAt: null,
    retryCount: 0,
    variantId: 1,
    variantTitle: null,
    variantBody: "LinkedIn image test body",
    variantStatus: "ready",
    variantPlatform: "linkedin",
    contentItemTitle: null,
    connectedAccountId: 1,
    connectedAccountPlatformAccountId: "linkedin-member-123",
    connectedAccountStatus: "active",
    connectedAccountPlatform: "linkedin",
    connectedAccountLabel: "Test LinkedIn",
    connectedAccountHandle: null,
    connectedAccountMetadata: {},
    authorizationId: 1,
    authorizationProvider: "linkedin",
    authorizationStatus: "active",
    accessToken: "test-access-token",
    refreshToken: null,
    tokenExpiresAt: null,
    publicationMedia: [],
    ...overrides,
  };
}

test.afterEach(() => {
  globalThis.fetch = originalFetch;
});

test("waits for the uploaded LinkedIn image to become AVAILABLE before creating the post", async () => {
  const storageKey = `tests/linkedin-${Date.now()}-image.png`;

  await getMediaStorage().save({
    storageKey,
    bytes: Buffer.from("fake-image-bytes"),
  });

  const publication = createPublication({
    publicationMedia: [
      {
        id: 77,
        kind: "image",
        storageKey,
        originalFilename: "image.png",
        mimeType: "image/png",
        byteSize: 16,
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
    linkedinVersion: string | null;
    body: unknown;
  }> = [];

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const headers = new Headers(init?.headers);
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : init?.body ?? null;

    calls.push({
      method,
      url,
      linkedinVersion: headers.get("Linkedin-Version"),
      body,
    });

    if (url === "https://api.linkedin.com/rest/images?action=initializeUpload") {
      return new Response(
        JSON.stringify({
          value: {
            uploadUrl: "https://upload.linkedin.test/media",
            image: "urn:li:image:test-123",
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

    if (url === "https://upload.linkedin.test/media") {
      return new Response(null, { status: 201 });
    }

    if (url === "https://api.linkedin.com/rest/images/urn%3Ali%3Aimage%3Atest-123") {
      const pollCount = calls.filter((call) => (
        call.method === "GET"
        && call.url === "https://api.linkedin.com/rest/images/urn%3Ali%3Aimage%3Atest-123"
      )).length;

      return new Response(
        JSON.stringify({
          id: "urn:li:image:test-123",
          status: pollCount >= 2 ? "AVAILABLE" : "WAITING_UPLOAD",
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (url === "https://api.linkedin.com/rest/posts") {
      return new Response(JSON.stringify({ id: "urn:li:share:test-post" }), {
        status: 201,
        headers: {
          "Content-Type": "application/json",
          "x-restli-id": "urn:li:share:test-post",
        },
      });
    }

    throw new Error(`Unexpected fetch call: ${method} ${url}`);
  };

  try {
    const result = await publishLinkedInPostWithOptionalImage(publication, "test-access-token", {
      imageStatusPollIntervalMs: 0,
      imageStatusTimeoutMs: 1_000,
    });

    assert.equal(result.externalPostId, "urn:li:share:test-post");
    assert.equal(calls.length, 5);
    assert.deepEqual(
      calls.map((call) => `${call.method} ${new URL(call.url).pathname}${new URL(call.url).search}`),
      [
        "POST /rest/images?action=initializeUpload",
        "PUT /media",
        "GET /rest/images/urn%3Ali%3Aimage%3Atest-123",
        "GET /rest/images/urn%3Ali%3Aimage%3Atest-123",
        "POST /rest/posts",
      ],
    );
    assert.equal(calls[2]?.linkedinVersion, "202601");
    assert.equal(calls[3]?.linkedinVersion, "202601");
    assert.deepEqual(calls[4]?.body, {
      author: "urn:li:person:linkedin-member-123",
      commentary: "LinkedIn image test body",
      visibility: "PUBLIC",
      distribution: {
        feedDistribution: "MAIN_FEED",
      },
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
      content: {
        media: {
          id: "urn:li:image:test-123",
        },
      },
    });
    assert.deepEqual(result.platformResponse, {
      imageUpload: {
        value: {
          uploadUrl: "https://upload.linkedin.test/media",
          image: "urn:li:image:test-123",
        },
      },
      imageStatus: {
        id: "urn:li:image:test-123",
        status: "AVAILABLE",
      },
      post: {
        id: "urn:li:share:test-post",
      },
    });
  } finally {
    await getMediaStorage().delete(storageKey);
  }
});

test("creates a LinkedIn multi-image post with uploaded images in order", async () => {
  const firstStorageKey = `tests/linkedin-${Date.now()}-first.png`;
  const secondStorageKey = `tests/linkedin-${Date.now()}-second.png`;

  await getMediaStorage().save({
    storageKey: firstStorageKey,
    bytes: Buffer.from("first-image-bytes"),
  });

  await getMediaStorage().save({
    storageKey: secondStorageKey,
    bytes: Buffer.from("second-image-bytes"),
  });

  const publication = createPublication({
    publicationMedia: [
      {
        id: 2,
        kind: "image",
        storageKey: secondStorageKey,
        originalFilename: "second.png",
        mimeType: "image/png",
        byteSize: 18,
        width: 1200,
        height: 630,
        durationSeconds: null,
        metadata: {},
        sortOrder: 1,
      },
      {
        id: 1,
        kind: "image",
        storageKey: firstStorageKey,
        originalFilename: "first.png",
        mimeType: "image/png",
        byteSize: 17,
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
    body: unknown;
  }> = [];

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : init?.body ?? null;

    calls.push({
      method,
      url,
      body,
    });

    if (url === "https://api.linkedin.com/rest/images?action=initializeUpload") {
      const initCount = calls.filter(
        (call) => call.method === "POST" && call.url === "https://api.linkedin.com/rest/images?action=initializeUpload",
      ).length;
      const imageUrn = `urn:li:image:test-${initCount}`;

      return new Response(
        JSON.stringify({
          value: {
            uploadUrl: `https://upload.linkedin.test/media-${initCount}`,
            image: imageUrn,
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

    if (url === "https://upload.linkedin.test/media-1" || url === "https://upload.linkedin.test/media-2") {
      return new Response(null, { status: 201 });
    }

    if (url === "https://api.linkedin.com/rest/images/urn%3Ali%3Aimage%3Atest-1") {
      return new Response(
        JSON.stringify({
          id: "urn:li:image:test-1",
          status: "AVAILABLE",
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (url === "https://api.linkedin.com/rest/images/urn%3Ali%3Aimage%3Atest-2") {
      return new Response(
        JSON.stringify({
          id: "urn:li:image:test-2",
          status: "AVAILABLE",
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (url === "https://api.linkedin.com/rest/posts") {
      return new Response(JSON.stringify({ id: "urn:li:share:test-multi-post" }), {
        status: 201,
        headers: {
          "Content-Type": "application/json",
          "x-restli-id": "urn:li:share:test-multi-post",
        },
      });
    }

    throw new Error(`Unexpected fetch call: ${method} ${url}`);
  };

  try {
    const result = await publishLinkedInPostWithOptionalImage(publication, "test-access-token", {
      imageStatusPollIntervalMs: 0,
      imageStatusTimeoutMs: 1_000,
    });

    assert.equal(result.externalPostId, "urn:li:share:test-multi-post");
    assert.deepEqual(calls.at(-1)?.body, {
      author: "urn:li:person:linkedin-member-123",
      commentary: "LinkedIn image test body",
      visibility: "PUBLIC",
      distribution: {
        feedDistribution: "MAIN_FEED",
      },
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
      content: {
        multiImage: {
          images: [
            { id: "urn:li:image:test-1" },
            { id: "urn:li:image:test-2" },
          ],
        },
      },
    });
    assert.deepEqual(result.platformResponse, {
      images: [
        {
          imageUpload: {
            value: {
              uploadUrl: "https://upload.linkedin.test/media-1",
              image: "urn:li:image:test-1",
            },
          },
          imageStatus: {
            id: "urn:li:image:test-1",
            status: "AVAILABLE",
          },
        },
        {
          imageUpload: {
            value: {
              uploadUrl: "https://upload.linkedin.test/media-2",
              image: "urn:li:image:test-2",
            },
          },
          imageStatus: {
            id: "urn:li:image:test-2",
            status: "AVAILABLE",
          },
        },
      ],
      post: {
        id: "urn:li:share:test-multi-post",
      },
    });
  } finally {
    await getMediaStorage().delete(firstStorageKey);
    await getMediaStorage().delete(secondStorageKey);
  }
});

test("waits for the uploaded LinkedIn video to become AVAILABLE before creating the post", async () => {
  const storageKey = `tests/linkedin-${Date.now()}-video.mp4`;
  const uploadUrlsExpireAt = 1_777_777_777_777;

  await getMediaStorage().save({
    storageKey,
    bytes: Buffer.from("fake-video-bytes"),
  });

  const publication = createPublication({
    publicationMedia: [
      {
        id: 88,
        kind: "video",
        storageKey,
        originalFilename: "clip.mp4",
        mimeType: "video/mp4",
        byteSize: 16,
        width: 1080,
        height: 1920,
        durationSeconds: 9,
        metadata: {},
        sortOrder: 0,
      },
    ],
  });

  const calls: Array<{
    method: string;
    url: string;
    body: unknown;
  }> = [];

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : init?.body ?? null;

    calls.push({
      method,
      url,
      body,
    });

    if (url === "https://api.linkedin.com/rest/videos?action=initializeUpload") {
      return new Response(
        JSON.stringify({
          value: {
            uploadUrlsExpireAt,
            video: "urn:li:video:test-123",
            uploadInstructions: [
              {
                uploadUrl: "https://upload.linkedin.test/video-1",
                firstByte: 0,
                lastByte: 15,
              },
            ],
            uploadToken: "video-upload-token",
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

    if (url === "https://upload.linkedin.test/video-1") {
      return new Response(null, {
        status: 201,
        headers: {
          ETag: "\"video-part-1\"",
        },
      });
    }

    if (url === "https://api.linkedin.com/rest/videos?action=finalizeUpload") {
      return new Response(JSON.stringify({ value: "ok" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (url === "https://api.linkedin.com/rest/videos/urn%3Ali%3Avideo%3Atest-123") {
      const pollCount = calls.filter((call) => (
        call.method === "GET"
        && call.url === "https://api.linkedin.com/rest/videos/urn%3Ali%3Avideo%3Atest-123"
      )).length;

      return new Response(
        JSON.stringify({
          id: "urn:li:video:test-123",
          status: pollCount >= 2 ? "AVAILABLE" : "PROCESSING",
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (url === "https://api.linkedin.com/rest/posts") {
      return new Response(JSON.stringify({ id: "urn:li:share:test-video-post" }), {
        status: 201,
        headers: {
          "Content-Type": "application/json",
          "x-restli-id": "urn:li:share:test-video-post",
        },
      });
    }

    throw new Error(`Unexpected fetch call: ${method} ${url}`);
  };

  try {
    const result = await publishLinkedInPostWithOptionalImage(publication, "test-access-token", {
      videoStatusPollIntervalMs: 0,
      videoStatusTimeoutMs: 1_000,
    });

    assert.equal(result.externalPostId, "urn:li:share:test-video-post");
    assert.deepEqual(calls.at(-1)?.body, {
      author: "urn:li:person:linkedin-member-123",
      commentary: "LinkedIn image test body",
      visibility: "PUBLIC",
      distribution: {
        feedDistribution: "MAIN_FEED",
      },
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
      content: {
        media: {
          id: "urn:li:video:test-123",
        },
      },
    });
    assert.deepEqual(result.platformResponse, {
      videoUpload: {
        value: {
          uploadUrlsExpireAt,
          video: "urn:li:video:test-123",
          uploadInstructions: [
            {
              uploadUrl: "https://upload.linkedin.test/video-1",
              firstByte: 0,
              lastByte: 15,
            },
          ],
          uploadToken: "video-upload-token",
        },
      },
      videoFinalize: {
        value: "ok",
      },
      videoStatus: {
        id: "urn:li:video:test-123",
        status: "AVAILABLE",
      },
      post: {
        id: "urn:li:share:test-video-post",
      },
    });
  } finally {
    await getMediaStorage().delete(storageKey);
  }
});

test("rejects LinkedIn posts with more than twenty attached images", async () => {
  const publication = createPublication({
    publicationMedia: Array.from({ length: 21 }, (_, index) => ({
      id: index + 1,
      kind: "image" as const,
      storageKey: `tests/linkedin-${index + 1}.png`,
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
    () => publishLinkedInPostWithOptionalImage(publication, "test-access-token"),
    (error: unknown) => {
      assert.equal((error as { code?: string }).code, "linkedin_image_count_unsupported");
      return true;
    },
  );
});
