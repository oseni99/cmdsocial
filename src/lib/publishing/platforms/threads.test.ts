import assert from "node:assert/strict";
import test from "node:test";

import { PermanentPublishError } from "@/lib/publishing/errors";
import type { PublishablePublication } from "@/lib/publishing/platforms/types";

import {
  buildThreadsCreateContainerUrl,
  prepareThreadsPostWithOptionalMedia,
  publishThreadsPostWithOptionalMedia,
  publishPreparedThreadsPost,
} from "./threads";

const originalFetch = globalThis.fetch;
const originalSetTimeout = globalThis.setTimeout;
const ORIGINAL_ENV = {
  THREADS_APP_URL: process.env.THREADS_APP_URL,
  THREADS_APP_SECRET: process.env.THREADS_APP_SECRET,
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
    variantBody: "Threads image test body",
    variantStatus: "ready",
    variantPlatform: "threads",
    contentItemTitle: null,
    connectedAccountId: 1,
    connectedAccountPlatformAccountId: "threads-user-123",
    connectedAccountStatus: "active",
    connectedAccountPlatform: "threads",
    connectedAccountLabel: "Test Threads",
    connectedAccountHandle: "@testthreads",
    connectedAccountMetadata: {},
    authorizationId: 1,
    authorizationProvider: "threads",
    authorizationStatus: "active",
    accessToken: "threads-access-token",
    refreshToken: null,
    tokenExpiresAt: null,
    publicationMedia: [],
    ...overrides,
  };
}

function restoreEnv() {
  process.env.THREADS_APP_URL = ORIGINAL_ENV.THREADS_APP_URL;
  process.env.THREADS_APP_SECRET = ORIGINAL_ENV.THREADS_APP_SECRET;
}

test.afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.setTimeout = originalSetTimeout;
  restoreEnv();
});

test("builds an IMAGE container request when one publication media snapshot is attached", () => {
  process.env.THREADS_APP_URL = "https://example.ngrok-free.app";
  process.env.THREADS_APP_SECRET = "threads-secret";

  const url = buildThreadsCreateContainerUrl({
    variantBody: "Hello from an image post",
    publicationMedia: [
      {
        id: 17,
        kind: "image",
        storageKey: "workspaces/1/publications/99/00-photo.png",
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

  assert.equal(url.searchParams.get("media_type"), "IMAGE");
  assert.equal(url.searchParams.get("text"), "Hello from an image post");

  const imageUrl = url.searchParams.get("image_url");

  assert.ok(imageUrl);

  const parsedImageUrl = new URL(imageUrl ?? "");

  assert.equal(parsedImageUrl.origin, "https://example.ngrok-free.app");
  assert.equal(parsedImageUrl.pathname, "/api/publication-media/17");
  assert.ok(parsedImageUrl.searchParams.get("token"));
});

test("publishes a Threads image post when one image is attached", async () => {
  process.env.THREADS_APP_URL = "https://example.ngrok-free.app";
  process.env.THREADS_APP_SECRET = "threads-secret";

  const publication = createPublication({
    publicationMedia: [
      {
        id: 17,
        kind: "image",
        storageKey: "workspaces/1/publications/99/00-photo.png",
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
  const calls: Array<{ method: string; url: string }> = [];

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const parsedUrl = new URL(url);

    calls.push({ method, url });

    if (parsedUrl.pathname === "/threads-container-123") {
      return new Response(JSON.stringify({ id: "threads-container-123", status: "FINISHED" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (parsedUrl.pathname === "/me/threads") {
      return new Response(JSON.stringify({ id: "threads-container-123" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (parsedUrl.pathname === "/me/threads_publish") {
      return new Response(JSON.stringify({ id: "threads-post-456" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    throw new Error(`Unexpected fetch call: ${method} ${url}`);
  };

  const result = await publishThreadsPostWithOptionalMedia(
    publication,
    "threads-access-token",
  );

  assert.equal(result.externalPostId, "threads-post-456");
  assert.equal(calls.length, 3);
  assert.match(calls[0]?.url ?? "", /media_type=IMAGE/);
  assert.match(calls[1]?.url ?? "", /fields=status%2Cerror_message/);
  assert.match(calls[2]?.url ?? "", /creation_id=threads-container-123/);
});

test("publishes a Threads video post when one video is attached", async () => {
  process.env.THREADS_APP_URL = "https://example.ngrok-free.app";
  process.env.THREADS_APP_SECRET = "threads-secret";

  const publication = createPublication({
    variantBody: "Threads video test body",
    publicationMedia: [
      {
        id: 19,
        kind: "video",
        storageKey: "workspaces/1/content/86/source-media/test.mp4",
        originalFilename: "test.mp4",
        mimeType: "video/mp4",
        byteSize: 2048,
        width: 1080,
        height: 1920,
        durationSeconds: 14,
        metadata: {},
        sortOrder: 0,
      },
    ],
  });
  const calls: Array<{ method: string; url: string }> = [];
  let statusChecks = 0;

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const parsedUrl = new URL(url);

    calls.push({ method, url });

    if (method === "GET" && parsedUrl.pathname === "/threads-video-123") {
      statusChecks += 1;

      return new Response(
        JSON.stringify({
          id: "threads-video-123",
          status: statusChecks === 1 ? "IN_PROGRESS" : "FINISHED",
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (parsedUrl.pathname === "/me/threads") {
      return new Response(JSON.stringify({ id: "threads-video-123" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (parsedUrl.pathname === "/me/threads_publish") {
      return new Response(JSON.stringify({ id: "threads-post-video-456" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    throw new Error(`Unexpected fetch call: ${method} ${url}`);
  };

  const result = await publishThreadsPostWithOptionalMedia(
    publication,
    "threads-access-token",
  );

  assert.equal(result.externalPostId, "threads-post-video-456");
  assert.equal(calls.length, 4);
  assert.match(calls[0]?.url ?? "", /media_type=VIDEO/);
  assert.match(calls[0]?.url ?? "", /text=Threads\+video\+test\+body/);
  assert.match(new URL(calls[0]?.url ?? "").searchParams.get("video_url") ?? "", /publication-media\/19/);
  assert.match(calls[1]?.url ?? "", /threads-video-123\?fields=status%2Cerror_message/);
  assert.match(calls[2]?.url ?? "", /threads-video-123\?fields=status%2Cerror_message/);
  assert.match(calls[3]?.url ?? "", /creation_id=threads-video-123/);
});

test("prepares a Threads video early and publishes it later at the scheduled time", async () => {
  process.env.THREADS_APP_URL = "https://example.ngrok-free.app";
  process.env.THREADS_APP_SECRET = "threads-secret";

  const publication = createPublication({
    variantBody: "Threads video test body",
    publicationMedia: [
      {
        id: 21,
        kind: "video",
        storageKey: "workspaces/1/content/86/source-media/test.mp4",
        originalFilename: "test.mp4",
        mimeType: "video/mp4",
        byteSize: 2048,
        width: 1080,
        height: 1920,
        durationSeconds: 14,
        metadata: {},
        sortOrder: 0,
      },
    ],
  });
  const prepareCalls: Array<{ method: string; url: string }> = [];

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const parsedUrl = new URL(url);

    prepareCalls.push({ method, url });

    if (method === "GET" && parsedUrl.pathname === "/threads-prepared-video-123") {
      return new Response(
        JSON.stringify({
          id: "threads-prepared-video-123",
          status: "FINISHED",
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (parsedUrl.pathname === "/me/threads") {
      return new Response(JSON.stringify({ id: "threads-prepared-video-123" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    throw new Error(`Unexpected prepare fetch call: ${method} ${url}`);
  };

  const prepared = await prepareThreadsPostWithOptionalMedia(
    publication,
    "threads-access-token",
  );

  assert.deepEqual(prepared.preparationState, {
    mode: "prepared_container",
    containerId: "threads-prepared-video-123",
    container: {
      id: "threads-prepared-video-123",
    },
  });
  assert.equal(prepareCalls.length, 2);

  const publishCalls: Array<{ method: string; url: string }> = [];
  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const parsedUrl = new URL(url);

    publishCalls.push({ method, url });

    if (parsedUrl.pathname === "/me/threads_publish") {
      return new Response(JSON.stringify({ id: "threads-post-prepared-456" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    throw new Error(`Unexpected publish fetch call: ${method} ${url}`);
  };

  const result = await publishPreparedThreadsPost(
    {
      ...publication,
      preparedAt: new Date("2026-04-01T11:55:00.000Z"),
      publicationPreparation: prepared.preparationState,
    },
    "threads-access-token",
  );

  assert.equal(result.externalPostId, "threads-post-prepared-456");
  assert.equal(publishCalls.length, 1);
  assert.match(publishCalls[0]?.url ?? "", /creation_id=threads-prepared-video-123/);
  assert.deepEqual(result.platformResponse, {
    container: {
      id: "threads-prepared-video-123",
    },
    publish: {
      id: "threads-post-prepared-456",
    },
  });
});

test("keeps polling longer for Threads videos before retrying", async () => {
  process.env.THREADS_APP_URL = "https://example.ngrok-free.app";
  process.env.THREADS_APP_SECRET = "threads-secret";

  globalThis.setTimeout = (((callback: TimerHandler) => {
    if (typeof callback === "function") {
      callback();
    }

    return 0 as unknown as ReturnType<typeof setTimeout>;
  }) as unknown as typeof setTimeout);

  const publication = createPublication({
    variantBody: "Threads slow video test body",
    publicationMedia: [
      {
        id: 20,
        kind: "video",
        storageKey: "workspaces/1/content/86/source-media/slow-test.mp4",
        originalFilename: "slow-test.mp4",
        mimeType: "video/mp4",
        byteSize: 4096,
        width: 1080,
        height: 1920,
        durationSeconds: 30,
        metadata: {},
        sortOrder: 0,
      },
    ],
  });
  let statusChecks = 0;

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const parsedUrl = new URL(url);

    if (method === "GET" && parsedUrl.pathname === "/threads-video-slow-123") {
      statusChecks += 1;

      return new Response(
        JSON.stringify({
          id: "threads-video-slow-123",
          status: statusChecks < 12 ? "IN_PROGRESS" : "FINISHED",
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (parsedUrl.pathname === "/me/threads") {
      return new Response(JSON.stringify({ id: "threads-video-slow-123" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (parsedUrl.pathname === "/me/threads_publish") {
      return new Response(JSON.stringify({ id: "threads-post-video-slow-456" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    throw new Error(`Unexpected fetch call: ${method} ${url}`);
  };

  const result = await publishThreadsPostWithOptionalMedia(
    publication,
    "threads-access-token",
  );

  assert.equal(result.externalPostId, "threads-post-video-slow-456");
  assert.equal(statusChecks, 12);
});

test("publishes a Threads carousel post when multiple images are attached", async () => {
  process.env.THREADS_APP_URL = "https://example.ngrok-free.app";
  process.env.THREADS_APP_SECRET = "threads-secret";

  const publication = createPublication({
    publicationMedia: [
      {
        id: 17,
        kind: "image",
        storageKey: "workspaces/1/publications/99/00-photo.png",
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
        id: 18,
        kind: "image",
        storageKey: "workspaces/1/publications/99/01-photo.png",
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
  const calls: Array<{ method: string; url: string }> = [];
  let childCount = 0;
  const statusChecks = new Map<string, number>();

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const parsedUrl = new URL(url);

    calls.push({ method, url });

    if (
      method === "GET"
      && ["/threads-child-1", "/threads-child-2", "/threads-carousel-123"].includes(parsedUrl.pathname)
    ) {
      const containerId = parsedUrl.pathname.slice(1);
      const count = (statusChecks.get(containerId) ?? 0) + 1;
      statusChecks.set(containerId, count);

      const status =
        containerId === "threads-carousel-123" && count === 1 ? "IN_PROGRESS" : "FINISHED";

      return new Response(JSON.stringify({ id: containerId, status }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (parsedUrl.pathname === "/me/threads_publish") {
      return new Response(JSON.stringify({ id: "threads-post-789" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (parsedUrl.pathname === "/me/threads") {
      const mediaType = parsedUrl.searchParams.get("media_type");

      if (mediaType === "CAROUSEL") {
        return new Response(JSON.stringify({ id: "threads-carousel-123" }), {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        });
      }

      childCount += 1;

      return new Response(JSON.stringify({ id: `threads-child-${childCount}` }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    throw new Error(`Unexpected fetch call: ${method} ${url}`);
  };

  const result = await publishThreadsPostWithOptionalMedia(
    publication,
    "threads-access-token",
  );

  assert.equal(result.externalPostId, "threads-post-789");
  assert.equal(calls.length, 8);
  assert.match(calls[0]?.url ?? "", /is_carousel_item=true/);
  assert.match(new URL(calls[0]?.url ?? "").searchParams.get("image_url") ?? "", /publication-media\/17/);
  assert.match(calls[1]?.url ?? "", /is_carousel_item=true/);
  assert.match(new URL(calls[1]?.url ?? "").searchParams.get("image_url") ?? "", /publication-media\/18/);
  assert.match(calls[2]?.url ?? "", /threads-child-1\?fields=status%2Cerror_message/);
  assert.match(calls[3]?.url ?? "", /threads-child-2\?fields=status%2Cerror_message/);
  assert.match(calls[4]?.url ?? "", /media_type=CAROUSEL/);
  assert.match(calls[4]?.url ?? "", /children=threads-child-1%2Cthreads-child-2/);
  assert.match(calls[5]?.url ?? "", /threads-carousel-123\?fields=status%2Cerror_message/);
  assert.match(calls[6]?.url ?? "", /threads-carousel-123\?fields=status%2Cerror_message/);
  assert.match(calls[7]?.url ?? "", /creation_id=threads-carousel-123/);

  assert.deepEqual(result.platformResponse, {
    container: {
      children: [{ id: "threads-child-1" }, { id: "threads-child-2" }],
      carousel: { id: "threads-carousel-123" },
    },
    publish: {
      id: "threads-post-789",
    },
  });
});

test("publishes a Threads mixed-media carousel when images and videos are attached", async () => {
  process.env.THREADS_APP_URL = "https://example.ngrok-free.app";
  process.env.THREADS_APP_SECRET = "threads-secret";

  const publication = createPublication({
    publicationMedia: [
      {
        id: 22,
        kind: "video",
        storageKey: "workspaces/1/content/86/source-media/test.mp4",
        originalFilename: "test.mp4",
        mimeType: "video/mp4",
        byteSize: 2048,
        width: 1080,
        height: 1920,
        durationSeconds: 14,
        metadata: {},
        sortOrder: 0,
      },
      {
        id: 23,
        kind: "image",
        storageKey: "workspaces/1/publications/99/01-photo.png",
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
  const calls: Array<{ method: string; url: string }> = [];
  let childCount = 0;
  const statusChecks = new Map<string, number>();

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const parsedUrl = new URL(url);

    calls.push({ method, url });

    if (
      method === "GET"
      && ["/threads-child-1", "/threads-child-2", "/threads-carousel-mixed-123"].includes(parsedUrl.pathname)
    ) {
      const containerId = parsedUrl.pathname.slice(1);
      const count = (statusChecks.get(containerId) ?? 0) + 1;
      statusChecks.set(containerId, count);

      const status =
        containerId === "threads-child-1" && count === 1
          ? "IN_PROGRESS"
          : containerId === "threads-carousel-mixed-123" && count === 1
            ? "IN_PROGRESS"
            : "FINISHED";

      return new Response(JSON.stringify({ id: containerId, status }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (parsedUrl.pathname === "/me/threads_publish") {
      return new Response(JSON.stringify({ id: "threads-post-mixed-789" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (parsedUrl.pathname === "/me/threads") {
      const mediaType = parsedUrl.searchParams.get("media_type");

      if (mediaType === "CAROUSEL") {
        return new Response(JSON.stringify({ id: "threads-carousel-mixed-123" }), {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        });
      }

      childCount += 1;

      return new Response(JSON.stringify({ id: `threads-child-${childCount}` }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    throw new Error(`Unexpected fetch call: ${method} ${url}`);
  };

  const result = await publishThreadsPostWithOptionalMedia(
    publication,
    "threads-access-token",
  );

  assert.equal(result.externalPostId, "threads-post-mixed-789");
  assert.equal(calls.length, 9);
  assert.match(calls[0]?.url ?? "", /is_carousel_item=true/);
  assert.match(calls[0]?.url ?? "", /media_type=VIDEO/);
  assert.match(new URL(calls[0]?.url ?? "").searchParams.get("video_url") ?? "", /publication-media\/22/);
  assert.match(calls[1]?.url ?? "", /is_carousel_item=true/);
  assert.match(new URL(calls[1]?.url ?? "").searchParams.get("image_url") ?? "", /publication-media\/23/);
  assert.match(calls[2]?.url ?? "", /threads-child-1\?fields=status%2Cerror_message/);
  assert.match(calls[3]?.url ?? "", /threads-child-1\?fields=status%2Cerror_message/);
  assert.match(calls[4]?.url ?? "", /threads-child-2\?fields=status%2Cerror_message/);
  assert.match(calls[5]?.url ?? "", /media_type=CAROUSEL/);
  assert.match(calls[5]?.url ?? "", /children=threads-child-1%2Cthreads-child-2/);
  assert.match(calls[6]?.url ?? "", /threads-carousel-mixed-123\?fields=status%2Cerror_message/);
  assert.match(calls[7]?.url ?? "", /threads-carousel-mixed-123\?fields=status%2Cerror_message/);
  assert.match(calls[8]?.url ?? "", /creation_id=threads-carousel-mixed-123/);

  assert.deepEqual(result.platformResponse, {
    container: {
      children: [{ id: "threads-child-1" }, { id: "threads-child-2" }],
      carousel: { id: "threads-carousel-mixed-123" },
    },
    publish: {
      id: "threads-post-mixed-789",
    },
  });
});

test("publishes a Threads carousel with multiple videos and images attached", async () => {
  process.env.THREADS_APP_URL = "https://example.ngrok-free.app";
  process.env.THREADS_APP_SECRET = "threads-secret";

  const publication = createPublication({
    publicationMedia: [
      {
        id: 24,
        kind: "video",
        storageKey: "workspaces/1/content/86/source-media/test-1.mp4",
        originalFilename: "test-1.mp4",
        mimeType: "video/mp4",
        byteSize: 2048,
        width: 1080,
        height: 1920,
        durationSeconds: 14,
        metadata: {},
        sortOrder: 0,
      },
      {
        id: 25,
        kind: "video",
        storageKey: "workspaces/1/content/86/source-media/test-2.mov",
        originalFilename: "test-2.mov",
        mimeType: "video/quicktime",
        byteSize: 3072,
        width: 1080,
        height: 1920,
        durationSeconds: 18,
        metadata: {},
        sortOrder: 1,
      },
      {
        id: 26,
        kind: "image",
        storageKey: "workspaces/1/publications/99/02-photo.png",
        originalFilename: "photo-3.png",
        mimeType: "image/png",
        byteSize: 384,
        width: 1200,
        height: 630,
        durationSeconds: null,
        metadata: {},
        sortOrder: 2,
      },
    ],
  });
  const calls: Array<{ method: string; url: string }> = [];
  let childCount = 0;
  const statusChecks = new Map<string, number>();

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const parsedUrl = new URL(url);

    calls.push({ method, url });

    if (
      method === "GET"
      && ["/threads-child-1", "/threads-child-2", "/threads-child-3", "/threads-carousel-multi-video-123"].includes(parsedUrl.pathname)
    ) {
      const containerId = parsedUrl.pathname.slice(1);
      const count = (statusChecks.get(containerId) ?? 0) + 1;
      statusChecks.set(containerId, count);

      const status =
        (containerId === "threads-child-1" || containerId === "threads-child-2") && count === 1
          ? "IN_PROGRESS"
          : containerId === "threads-carousel-multi-video-123" && count === 1
            ? "IN_PROGRESS"
            : "FINISHED";

      return new Response(JSON.stringify({ id: containerId, status }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (parsedUrl.pathname === "/me/threads_publish") {
      return new Response(JSON.stringify({ id: "threads-post-multi-video-789" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (parsedUrl.pathname === "/me/threads") {
      const mediaType = parsedUrl.searchParams.get("media_type");

      if (mediaType === "CAROUSEL") {
        return new Response(JSON.stringify({ id: "threads-carousel-multi-video-123" }), {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        });
      }

      childCount += 1;

      return new Response(JSON.stringify({ id: `threads-child-${childCount}` }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    throw new Error(`Unexpected fetch call: ${method} ${url}`);
  };

  const result = await publishThreadsPostWithOptionalMedia(
    publication,
    "threads-access-token",
  );

  assert.equal(result.externalPostId, "threads-post-multi-video-789");
  assert.equal(calls.length, 12);
  assert.match(calls[0]?.url ?? "", /media_type=VIDEO/);
  assert.match(new URL(calls[0]?.url ?? "").searchParams.get("video_url") ?? "", /publication-media\/24/);
  assert.match(calls[1]?.url ?? "", /media_type=VIDEO/);
  assert.match(new URL(calls[1]?.url ?? "").searchParams.get("video_url") ?? "", /publication-media\/25/);
  assert.match(new URL(calls[2]?.url ?? "").searchParams.get("image_url") ?? "", /publication-media\/26/);
  assert.match(calls[3]?.url ?? "", /threads-child-1\?fields=status%2Cerror_message/);
  assert.match(calls[4]?.url ?? "", /threads-child-1\?fields=status%2Cerror_message/);
  assert.match(calls[5]?.url ?? "", /threads-child-2\?fields=status%2Cerror_message/);
  assert.match(calls[6]?.url ?? "", /threads-child-2\?fields=status%2Cerror_message/);
  assert.match(calls[7]?.url ?? "", /threads-child-3\?fields=status%2Cerror_message/);
  assert.match(calls[8]?.url ?? "", /media_type=CAROUSEL/);
  assert.match(calls[8]?.url ?? "", /children=threads-child-1%2Cthreads-child-2%2Cthreads-child-3/);
  assert.match(calls[9]?.url ?? "", /threads-carousel-multi-video-123\?fields=status%2Cerror_message/);
  assert.match(calls[10]?.url ?? "", /threads-carousel-multi-video-123\?fields=status%2Cerror_message/);
  assert.match(calls[11]?.url ?? "", /creation_id=threads-carousel-multi-video-123/);

  assert.deepEqual(result.platformResponse, {
    container: {
      children: [{ id: "threads-child-1" }, { id: "threads-child-2" }, { id: "threads-child-3" }],
      carousel: { id: "threads-carousel-multi-video-123" },
    },
    publish: {
      id: "threads-post-multi-video-789",
    },
  });
});

test("rejects Threads posts with more than twenty attached images", async () => {
  const publication = createPublication({
    publicationMedia: Array.from({ length: 21 }, (_, index) => ({
      id: 17 + index,
      kind: "image" as const,
      storageKey: `workspaces/1/publications/99/${String(index).padStart(2, "0")}-photo.png`,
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
    () => publishThreadsPostWithOptionalMedia(publication, "threads-access-token"),
    (error: unknown) => {
      assert.ok(error instanceof PermanentPublishError);
      assert.equal(error.code, "threads_image_count_unsupported");
      return true;
    },
  );
});
