import assert from "node:assert/strict";
import test from "node:test";

import { PermanentPublishError } from "@/lib/publishing/errors";
import type { PublishablePublication } from "@/lib/publishing/platforms/types";

import {
  prepareInstagramPostWithOptionalMedia,
  publishInstagramPostWithOptionalMedia,
  publishPreparedInstagramPost,
} from "./instagram";

const originalFetch = globalThis.fetch;
const originalSetTimeout = globalThis.setTimeout;
const ORIGINAL_ENV = {
  APP_URL: process.env.APP_URL,
  META_APP_URL: process.env.META_APP_URL,
  META_APP_SECRET: process.env.META_APP_SECRET,
  META_API_VERSION: process.env.META_API_VERSION,
};

function createPublication(
  overrides?: Partial<PublishablePublication>,
): PublishablePublication {
  return {
    publicationId: 1,
    scheduledFor: new Date("2026-04-01T12:00:00.000Z"),
    nextRetryAt: null,
    retryCount: 0,
    variantId: 1,
    variantTitle: null,
    variantBody: "Instagram image test body",
    variantStatus: "ready",
    variantPlatform: "instagram",
    contentItemTitle: null,
    connectedAccountId: 1,
    connectedAccountPlatformAccountId: "ig-user-123",
    connectedAccountStatus: "active",
    connectedAccountPlatform: "instagram",
    connectedAccountLabel: "Test Instagram",
    connectedAccountHandle: "@testinstagram",
    connectedAccountMetadata: {},
    authorizationId: 1,
    authorizationProvider: "meta",
    authorizationStatus: "active",
    accessToken: "meta-user-access-token",
    refreshToken: null,
    tokenExpiresAt: null,
    publicationMedia: [],
    ...overrides,
  };
}

function restoreEnv() {
  if (ORIGINAL_ENV.APP_URL === undefined) {
    delete process.env.APP_URL;
  } else {
    process.env.APP_URL = ORIGINAL_ENV.APP_URL;
  }

  if (ORIGINAL_ENV.META_APP_URL === undefined) {
    delete process.env.META_APP_URL;
  } else {
    process.env.META_APP_URL = ORIGINAL_ENV.META_APP_URL;
  }

  if (ORIGINAL_ENV.META_APP_SECRET === undefined) {
    delete process.env.META_APP_SECRET;
  } else {
    process.env.META_APP_SECRET = ORIGINAL_ENV.META_APP_SECRET;
  }

  if (ORIGINAL_ENV.META_API_VERSION === undefined) {
    delete process.env.META_API_VERSION;
  } else {
    process.env.META_API_VERSION = ORIGINAL_ENV.META_API_VERSION;
  }
}

test.afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.setTimeout = originalSetTimeout;
  restoreEnv();
});

test("waits for a single-image Instagram container to finish processing before publishing", async () => {
  process.env.META_APP_URL = "https://example.ngrok-free.app";
  process.env.META_APP_SECRET = "meta-secret";

  const publication = createPublication({
    publicationMedia: [
      {
        id: 31,
        kind: "image",
        storageKey: "workspaces/1/publications/1/00-photo.png",
        originalFilename: "photo.png",
        mimeType: "image/png",
        byteSize: 128,
        width: 1200,
        height: 630,
        durationSeconds: null,
        metadata: {},
        sortOrder: 0,
      },
    ],
  });
  const calls: Array<{ method: string; url: string; body: URLSearchParams }> = [];
  let statusChecks = 0;

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const body =
      init?.body instanceof URLSearchParams
        ? init.body
        : new URLSearchParams(String(init?.body ?? ""));

    calls.push({ method, url, body });

    if (url.endsWith("/ig-user-123/media")) {
      return new Response(JSON.stringify({ id: "ig-container-123" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (method === "GET" && url.includes("/ig-container-123")) {
      statusChecks += 1;

      return new Response(
        JSON.stringify({
          id: "ig-container-123",
          status_code: "FINISHED",
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (url.endsWith("/ig-user-123/media_publish")) {
      return new Response(JSON.stringify({ id: "ig-media-456" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    throw new Error(`Unexpected fetch call: ${method} ${url}`);
  };

  const result = await publishInstagramPostWithOptionalMedia(
    publication,
    "meta-user-access-token",
  );

  assert.equal(result.externalPostId, "ig-media-456");
  assert.equal(calls.length, 3);
  assert.equal(calls[0]?.method, "POST");
  assert.equal(calls[0]?.url, "https://graph.instagram.com/v23.0/ig-user-123/media");
  assert.equal(calls[0]?.body.get("access_token"), "meta-user-access-token");
  assert.equal(calls[0]?.body.get("caption"), "Instagram image test body");

  const imageUrl = calls[0]?.body.get("image_url");
  assert.ok(imageUrl);
  const parsedImageUrl = new URL(imageUrl ?? "");
  assert.equal(parsedImageUrl.origin, "https://example.ngrok-free.app");
  assert.equal(parsedImageUrl.pathname, "/api/publication-media/31");
  assert.ok(parsedImageUrl.searchParams.get("token"));

  assert.equal(calls[1]?.method, "GET");
  assert.match(calls[1]?.url ?? "", /\/ig-container-123\?fields=status_code/);
  assert.equal(statusChecks, 1);

  assert.equal(calls[2]?.method, "POST");
  assert.equal(calls[2]?.url, "https://graph.instagram.com/v23.0/ig-user-123/media_publish");
  assert.equal(calls[2]?.body.get("access_token"), "meta-user-access-token");
  assert.equal(calls[2]?.body.get("creation_id"), "ig-container-123");

  assert.deepEqual(result.platformResponse, {
    createContainer: {
      id: "ig-container-123",
    },
    publishContainer: {
      id: "ig-media-456",
    },
  });
});

test("creates and publishes an Instagram reel when one video is attached", async () => {
  process.env.META_APP_URL = "https://example.ngrok-free.app";
  process.env.META_APP_SECRET = "meta-secret";

  const publication = createPublication({
    variantBody: "Instagram reel caption",
    publicationMedia: [
      {
        id: 33,
        kind: "video",
        storageKey: "workspaces/1/content/86/source-media/test.mp4",
        originalFilename: "test.mp4",
        mimeType: "video/mp4",
        byteSize: 1024,
        width: 1080,
        height: 1920,
        durationSeconds: 12,
        metadata: {},
        sortOrder: 0,
      },
    ],
  });
  const calls: Array<{ method: string; url: string; body: URLSearchParams }> = [];
  let statusChecks = 0;

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const body =
      init?.body instanceof URLSearchParams
        ? init.body
        : new URLSearchParams(String(init?.body ?? ""));

    calls.push({ method, url, body });

    if (
      method === "POST"
      && url.includes("/ig-user-123/media")
      && body.get("media_type") === "REELS"
    ) {
      return new Response(JSON.stringify({ id: "ig-reel-container-123" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (method === "GET" && url.includes("/ig-reel-container-123")) {
      statusChecks += 1;

      return new Response(
        JSON.stringify({
          id: "ig-reel-container-123",
          status_code: statusChecks === 1 ? "IN_PROGRESS" : "FINISHED",
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (method === "POST" && url.includes("/ig-user-123/media_publish")) {
      return new Response(JSON.stringify({ id: "ig-media-999" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    throw new Error(`Unexpected fetch call: ${method} ${url}`);
  };

  const result = await publishInstagramPostWithOptionalMedia(
    publication,
    "meta-user-access-token",
  );

  assert.equal(result.externalPostId, "ig-media-999");
  assert.equal(calls.length, 4);
  assert.equal(calls[0]?.method, "POST");
  assert.equal(calls[0]?.url, "https://graph.instagram.com/v23.0/ig-user-123/media");
  assert.equal(calls[0]?.body.get("access_token"), "meta-user-access-token");
  assert.equal(calls[0]?.body.get("caption"), "Instagram reel caption");
  assert.equal(calls[0]?.body.get("media_type"), "REELS");
  assert.match(calls[0]?.body.get("video_url") ?? "", /\/api\/publication-media\/33\?/);
  assert.equal(calls[1]?.method, "GET");
  assert.match(calls[1]?.url ?? "", /fields=status_code/);
  assert.equal(calls[2]?.method, "GET");
  assert.match(calls[2]?.url ?? "", /fields=status_code/);
  assert.equal(calls[3]?.method, "POST");
  assert.equal(calls[3]?.body.get("creation_id"), "ig-reel-container-123");

  assert.deepEqual(result.platformResponse, {
    createContainer: {
      id: "ig-reel-container-123",
    },
    publishContainer: {
      id: "ig-media-999",
    },
  });
});

test("prepares an Instagram reel early and publishes it later at the scheduled time", async () => {
  process.env.META_APP_URL = "https://example.ngrok-free.app";
  process.env.META_APP_SECRET = "meta-secret";

  const publication = createPublication({
    variantBody: "Instagram reel caption",
    publicationMedia: [
      {
        id: 35,
        kind: "video",
        storageKey: "workspaces/1/content/86/source-media/test.mp4",
        originalFilename: "test.mp4",
        mimeType: "video/mp4",
        byteSize: 1024,
        width: 1080,
        height: 1920,
        durationSeconds: 12,
        metadata: {},
        sortOrder: 0,
      },
    ],
  });
  const prepareCalls: Array<{ method: string; url: string; body: URLSearchParams }> = [];

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const body =
      init?.body instanceof URLSearchParams
        ? init.body
        : new URLSearchParams(String(init?.body ?? ""));

    prepareCalls.push({ method, url, body });

    if (
      method === "POST"
      && url.includes("/ig-user-123/media")
      && body.get("media_type") === "REELS"
    ) {
      return new Response(JSON.stringify({ id: "ig-reel-container-prepared" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (method === "GET" && url.includes("/ig-reel-container-prepared")) {
      return new Response(
        JSON.stringify({
          id: "ig-reel-container-prepared",
          status_code: "FINISHED",
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    throw new Error(`Unexpected prepare fetch call: ${method} ${url}`);
  };

  const prepared = await prepareInstagramPostWithOptionalMedia(
    publication,
    "meta-user-access-token",
  );

  assert.deepEqual(prepared.preparationState, {
    mode: "prepared_container",
    creationId: "ig-reel-container-prepared",
    createContainer: {
      id: "ig-reel-container-prepared",
    },
  });
  assert.equal(prepareCalls.length, 2);

  const publishCalls: Array<{ method: string; url: string; body: URLSearchParams }> = [];
  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const body =
      init?.body instanceof URLSearchParams
        ? init.body
        : new URLSearchParams(String(init?.body ?? ""));

    publishCalls.push({ method, url, body });

    if (method === "POST" && url.includes("/ig-user-123/media_publish")) {
      return new Response(JSON.stringify({ id: "ig-media-prepared-456" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    throw new Error(`Unexpected publish fetch call: ${method} ${url}`);
  };

  const result = await publishPreparedInstagramPost(
    {
      ...publication,
      preparedAt: new Date("2026-04-01T11:55:00.000Z"),
      publicationPreparation: prepared.preparationState,
    },
    "meta-user-access-token",
  );

  assert.equal(result.externalPostId, "ig-media-prepared-456");
  assert.equal(publishCalls.length, 1);
  assert.equal(publishCalls[0]?.body.get("creation_id"), "ig-reel-container-prepared");
  assert.deepEqual(result.platformResponse, {
    createContainer: {
      id: "ig-reel-container-prepared",
    },
    publishContainer: {
      id: "ig-media-prepared-456",
    },
  });
});

test("keeps polling longer for Instagram reels before retrying", async () => {
  process.env.META_APP_URL = "https://example.ngrok-free.app";
  process.env.META_APP_SECRET = "meta-secret";

  globalThis.setTimeout = (((callback: TimerHandler) => {
    if (typeof callback === "function") {
      callback();
    }

    return 0 as unknown as ReturnType<typeof setTimeout>;
  }) as unknown as typeof setTimeout);

  const publication = createPublication({
    variantBody: "Instagram reel caption",
    publicationMedia: [
      {
        id: 34,
        kind: "video",
        storageKey: "workspaces/1/content/86/source-media/slow-test.mp4",
        originalFilename: "slow-test.mp4",
        mimeType: "video/mp4",
        byteSize: 2048,
        width: 1080,
        height: 1920,
        durationSeconds: 22,
        metadata: {},
        sortOrder: 0,
      },
    ],
  });
  let statusChecks = 0;

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const body =
      init?.body instanceof URLSearchParams
        ? init.body
        : new URLSearchParams(String(init?.body ?? ""));

    if (
      method === "POST"
      && url.includes("/ig-user-123/media")
      && body.get("media_type") === "REELS"
    ) {
      return new Response(JSON.stringify({ id: "ig-reel-container-slow" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (method === "GET" && url.includes("/ig-reel-container-slow")) {
      statusChecks += 1;

      return new Response(
        JSON.stringify({
          id: "ig-reel-container-slow",
          status_code: statusChecks < 12 ? "IN_PROGRESS" : "FINISHED",
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (method === "POST" && url.includes("/ig-user-123/media_publish")) {
      return new Response(JSON.stringify({ id: "ig-media-slow" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    throw new Error(`Unexpected fetch call: ${method} ${url}`);
  };

  const result = await publishInstagramPostWithOptionalMedia(
    publication,
    "meta-user-access-token",
  );

  assert.equal(result.externalPostId, "ig-media-slow");
  assert.equal(statusChecks, 12);
});

test("creates and publishes an Instagram carousel when multiple images are attached", async () => {
  process.env.META_APP_URL = "https://example.ngrok-free.app";
  process.env.META_APP_SECRET = "meta-secret";

  const publication = createPublication({
    publicationMedia: [
      {
        id: 31,
        kind: "image",
        storageKey: "workspaces/1/publications/1/00-photo.png",
        originalFilename: "photo.png",
        mimeType: "image/png",
        byteSize: 128,
        width: 1200,
        height: 630,
        durationSeconds: null,
        metadata: {},
        sortOrder: 0,
      },
      {
        id: 32,
        kind: "image",
        storageKey: "workspaces/1/publications/1/01-photo.png",
        originalFilename: "photo-2.png",
        mimeType: "image/png",
        byteSize: 256,
        width: 1200,
        height: 630,
        durationSeconds: null,
        metadata: {},
        sortOrder: 1,
      },
    ],
  });
  const calls: Array<{ method: string; url: string; body: URLSearchParams }> = [];
  let childContainerCount = 0;
  const imageChildStatusChecks = new Map<string, number>();
  let carouselStatusChecks = 0;

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const body =
      init?.body instanceof URLSearchParams
        ? init.body
        : new URLSearchParams(String(init?.body ?? ""));

    calls.push({ method, url, body });

    if (url.endsWith("/media") && body.get("media_type") === "CAROUSEL") {
      return new Response(JSON.stringify({ id: "ig-carousel-123" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (url.endsWith("/media")) {
      childContainerCount += 1;

      return new Response(JSON.stringify({ id: `ig-child-${childContainerCount}` }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (method === "GET" && url.includes("/ig-child-")) {
      const childId = url.includes("/ig-child-2") ? "ig-child-2" : "ig-child-1";
      const nextCount = (imageChildStatusChecks.get(childId) ?? 0) + 1;
      imageChildStatusChecks.set(childId, nextCount);

      return new Response(
        JSON.stringify({
          id: childId,
          status_code: "FINISHED",
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (method === "GET" && url.includes("/ig-carousel-123")) {
      carouselStatusChecks += 1;

      return new Response(
        JSON.stringify({
          id: "ig-carousel-123",
          status_code: carouselStatusChecks === 1 ? "IN_PROGRESS" : "FINISHED",
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (url.endsWith("/media_publish")) {
      return new Response(JSON.stringify({ id: "ig-media-789" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    throw new Error(`Unexpected fetch call: ${method} ${url}`);
  };

  const result = await publishInstagramPostWithOptionalMedia(
    publication,
    "meta-user-access-token",
  );

  assert.equal(result.externalPostId, "ig-media-789");
  assert.equal(calls.length, 8);
  assert.equal(calls[0]?.body.get("is_carousel_item"), "true");
  assert.equal(calls[1]?.method, "GET");
  assert.match(calls[1]?.url ?? "", /\/ig-child-1\?fields=status_code/);
  assert.equal(calls[2]?.body.get("is_carousel_item"), "true");
  assert.match(calls[0]?.body.get("image_url") ?? "", /\/api\/publication-media\/31\?/);
  assert.match(calls[2]?.body.get("image_url") ?? "", /\/api\/publication-media\/32\?/);
  assert.equal(calls[3]?.method, "GET");
  assert.match(calls[3]?.url ?? "", /\/ig-child-2\?fields=status_code/);
  assert.equal(calls[4]?.body.get("media_type"), "CAROUSEL");
  assert.equal(calls[4]?.body.get("children"), "ig-child-1,ig-child-2");
  assert.equal(calls[4]?.body.get("caption"), "Instagram image test body");
  assert.equal(calls[5]?.method, "GET");
  assert.match(calls[5]?.url ?? "", /fields=status_code/);
  assert.equal(calls[6]?.method, "GET");
  assert.match(calls[6]?.url ?? "", /fields=status_code/);
  assert.equal(calls[7]?.body.get("creation_id"), "ig-carousel-123");
  assert.equal(imageChildStatusChecks.get("ig-child-1"), 1);
  assert.equal(imageChildStatusChecks.get("ig-child-2"), 1);

  assert.deepEqual(result.platformResponse, {
    createContainer: {
      children: [{ id: "ig-child-1" }, { id: "ig-child-2" }],
      carousel: { id: "ig-carousel-123" },
    },
    publishContainer: {
      id: "ig-media-789",
    },
  });
});

test("creates and publishes an Instagram mixed-media carousel when images and videos are attached", async () => {
  process.env.META_APP_URL = "https://example.ngrok-free.app";
  process.env.META_APP_SECRET = "meta-secret";

  const publication = createPublication({
    variantBody: "Instagram mixed carousel body",
    publicationMedia: [
      {
        id: 41,
        kind: "image",
        storageKey: "workspaces/1/publications/1/00-photo.png",
        originalFilename: "photo.png",
        mimeType: "image/png",
        byteSize: 128,
        width: 1200,
        height: 630,
        durationSeconds: null,
        metadata: {},
        sortOrder: 0,
      },
      {
        id: 42,
        kind: "video",
        storageKey: "workspaces/1/content/86/source-media/test.mp4",
        originalFilename: "test.mp4",
        mimeType: "video/mp4",
        byteSize: 2048,
        width: 1080,
        height: 1920,
        durationSeconds: 12,
        metadata: {},
        sortOrder: 1,
      },
    ],
  });
  const calls: Array<{ method: string; url: string; body: URLSearchParams }> = [];
  let childContainerCount = 0;
  let imageChildStatusChecks = 0;
  let videoChildStatusChecks = 0;
  let carouselStatusChecks = 0;

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const body =
      init?.body instanceof URLSearchParams
        ? init.body
        : new URLSearchParams(String(init?.body ?? ""));

    calls.push({ method, url, body });

    if (url.endsWith("/media") && body.get("media_type") === "CAROUSEL") {
      return new Response(JSON.stringify({ id: "ig-carousel-mixed-123" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (url.endsWith("/media")) {
      childContainerCount += 1;

      return new Response(JSON.stringify({ id: `ig-mixed-child-${childContainerCount}` }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (method === "GET" && url.includes("/ig-mixed-child-1")) {
      imageChildStatusChecks += 1;

      return new Response(
        JSON.stringify({
          id: "ig-mixed-child-1",
          status_code: "FINISHED",
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (method === "GET" && url.includes("/ig-mixed-child-2")) {
      videoChildStatusChecks += 1;

      return new Response(
        JSON.stringify({
          id: "ig-mixed-child-2",
          status_code: videoChildStatusChecks === 1 ? "IN_PROGRESS" : "FINISHED",
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (method === "GET" && url.includes("/ig-carousel-mixed-123")) {
      carouselStatusChecks += 1;

      return new Response(
        JSON.stringify({
          id: "ig-carousel-mixed-123",
          status_code: carouselStatusChecks === 1 ? "IN_PROGRESS" : "FINISHED",
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (url.endsWith("/media_publish")) {
      return new Response(JSON.stringify({ id: "ig-media-mixed-789" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    throw new Error(`Unexpected fetch call: ${method} ${url}`);
  };

  const result = await publishInstagramPostWithOptionalMedia(
    publication,
    "meta-user-access-token",
  );

  assert.equal(result.externalPostId, "ig-media-mixed-789");
  assert.equal(calls.length, 9);
  assert.equal(calls[0]?.body.get("is_carousel_item"), "true");
  assert.match(calls[0]?.body.get("image_url") ?? "", /\/api\/publication-media\/41\?/);
  assert.equal(calls[1]?.method, "GET");
  assert.match(calls[1]?.url ?? "", /\/ig-mixed-child-1\?fields=status_code/);
  assert.equal(calls[2]?.body.get("is_carousel_item"), "true");
  assert.equal(calls[2]?.body.get("media_type"), "VIDEO");
  assert.match(calls[2]?.body.get("video_url") ?? "", /\/api\/publication-media\/42\?/);
  assert.equal(calls[3]?.method, "GET");
  assert.match(calls[3]?.url ?? "", /\/ig-mixed-child-2\?fields=status_code/);
  assert.equal(calls[4]?.method, "GET");
  assert.match(calls[4]?.url ?? "", /\/ig-mixed-child-2\?fields=status_code/);
  assert.equal(calls[5]?.body.get("media_type"), "CAROUSEL");
  assert.equal(calls[5]?.body.get("children"), "ig-mixed-child-1,ig-mixed-child-2");
  assert.equal(calls[5]?.body.get("caption"), "Instagram mixed carousel body");
  assert.equal(calls[6]?.method, "GET");
  assert.match(calls[6]?.url ?? "", /\/ig-carousel-mixed-123\?fields=status_code/);
  assert.equal(calls[7]?.method, "GET");
  assert.match(calls[7]?.url ?? "", /\/ig-carousel-mixed-123\?fields=status_code/);
  assert.equal(calls[8]?.body.get("creation_id"), "ig-carousel-mixed-123");
  assert.equal(imageChildStatusChecks, 1);
  assert.equal(videoChildStatusChecks, 2);

  assert.deepEqual(result.platformResponse, {
    createContainer: {
      children: [{ id: "ig-mixed-child-1" }, { id: "ig-mixed-child-2" }],
      carousel: { id: "ig-carousel-mixed-123" },
    },
    publishContainer: {
      id: "ig-media-mixed-789",
    },
  });
});

test("waits for a later image child before creating a video-first Instagram mixed carousel", async () => {
  process.env.META_APP_URL = "https://example.ngrok-free.app";
  process.env.META_APP_SECRET = "meta-secret";

  globalThis.setTimeout = (((callback: TimerHandler) => {
    if (typeof callback === "function") {
      callback();
    }

    return 0 as unknown as ReturnType<typeof setTimeout>;
  }) as unknown as typeof setTimeout);

  const publication = createPublication({
    variantBody: "Instagram mixed carousel body",
    publicationMedia: [
      {
        id: 51,
        kind: "video",
        storageKey: "workspaces/1/content/86/source-media/test.mp4",
        originalFilename: "test.mp4",
        mimeType: "video/mp4",
        byteSize: 2048,
        width: 1080,
        height: 1920,
        durationSeconds: 12,
        metadata: {},
        sortOrder: 0,
      },
      {
        id: 52,
        kind: "image",
        storageKey: "workspaces/1/publications/1/00-photo.png",
        originalFilename: "photo.png",
        mimeType: "image/png",
        byteSize: 128,
        width: 1200,
        height: 630,
        durationSeconds: null,
        metadata: {},
        sortOrder: 1,
      },
    ],
  });
  const calls: Array<{ method: string; url: string; body: URLSearchParams }> = [];
  let childContainerCount = 0;
  let videoChildStatusChecks = 0;
  let imageChildStatusChecks = 0;

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const body =
      init?.body instanceof URLSearchParams
        ? init.body
        : new URLSearchParams(String(init?.body ?? ""));

    calls.push({ method, url, body });

    if (url.endsWith("/media") && body.get("media_type") === "CAROUSEL") {
      return new Response(JSON.stringify({ id: "ig-carousel-ordered-123" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (url.endsWith("/media")) {
      childContainerCount += 1;

      return new Response(JSON.stringify({ id: `ig-ordered-child-${childContainerCount}` }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (method === "GET" && url.includes("/ig-ordered-child-1")) {
      videoChildStatusChecks += 1;

      return new Response(
        JSON.stringify({
          id: "ig-ordered-child-1",
          status_code: "FINISHED",
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (method === "GET" && url.includes("/ig-ordered-child-2")) {
      imageChildStatusChecks += 1;

      return new Response(
        JSON.stringify({
          id: "ig-ordered-child-2",
          status_code: imageChildStatusChecks === 1 ? "IN_PROGRESS" : "FINISHED",
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (method === "GET" && url.includes("/ig-carousel-ordered-123")) {
      return new Response(
        JSON.stringify({
          id: "ig-carousel-ordered-123",
          status_code: "FINISHED",
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (url.endsWith("/media_publish")) {
      return new Response(JSON.stringify({ id: "ig-media-ordered-789" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    throw new Error(`Unexpected fetch call: ${method} ${url}`);
  };

  const result = await publishInstagramPostWithOptionalMedia(
    publication,
    "meta-user-access-token",
  );

  assert.equal(result.externalPostId, "ig-media-ordered-789");
  assert.equal(calls[0]?.body.get("media_type"), "VIDEO");
  assert.equal(calls[2]?.body.get("image_url")?.includes("/api/publication-media/52?"), true);
  assert.equal(calls[3]?.method, "GET");
  assert.match(calls[3]?.url ?? "", /\/ig-ordered-child-2\?fields=status_code/);
  assert.equal(calls[4]?.method, "GET");
  assert.match(calls[4]?.url ?? "", /\/ig-ordered-child-2\?fields=status_code/);
  assert.equal(calls[5]?.body.get("media_type"), "CAROUSEL");
  assert.equal(calls[5]?.body.get("children"), "ig-ordered-child-1,ig-ordered-child-2");
  assert.equal(videoChildStatusChecks, 1);
  assert.equal(imageChildStatusChecks, 2);
});

test("rejects Instagram posts with more than ten attached images", async () => {
  const publication = createPublication({
    publicationMedia: Array.from({ length: 11 }, (_, index) => ({
      id: 31 + index,
      kind: "image" as const,
      storageKey: `workspaces/1/publications/1/${String(index).padStart(2, "0")}-photo.png`,
      originalFilename: `photo-${index + 1}.png`,
      mimeType: "image/png",
      byteSize: 128 + index,
      width: 1200,
      height: 630,
      durationSeconds: null,
      metadata: {},
      sortOrder: index,
    })),
  });

  await assert.rejects(
    () => publishInstagramPostWithOptionalMedia(publication, "meta-user-access-token"),
    (error: unknown) => {
      assert.ok(error instanceof PermanentPublishError);
      assert.equal(error.code, "instagram_media_count_unsupported");
      return true;
    },
  );
});
