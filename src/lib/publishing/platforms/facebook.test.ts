import assert from "node:assert/strict";
import test from "node:test";

import type { PublishablePublication } from "@/lib/publishing/platforms/types";

import {
  prepareFacebookVideoPost,
  publishFacebookPagePostWithOptionalImage,
  publishPreparedFacebookVideoPost,
} from "./facebook";

const originalFetch = globalThis.fetch;
const ORIGINAL_ENV = {
  APP_URL: process.env.APP_URL,
  META_APP_URL: process.env.META_APP_URL,
  META_APP_SECRET: process.env.META_APP_SECRET,
};

function createPublication(overrides?: Partial<PublishablePublication>): PublishablePublication {
  return {
    publicationId: 1,
    scheduledFor: new Date("2026-04-01T12:00:00.000Z"),
    nextRetryAt: null,
    retryCount: 0,
    variantId: 1,
    variantTitle: null,
    variantBody: "Facebook image test body",
    variantStatus: "ready",
    variantPlatform: "facebook",
    contentItemTitle: null,
    connectedAccountId: 1,
    connectedAccountPlatformAccountId: "page-123",
    connectedAccountStatus: "active",
    connectedAccountPlatform: "facebook",
    connectedAccountLabel: "Test Facebook Page",
    connectedAccountHandle: null,
    connectedAccountMetadata: {},
    authorizationId: 1,
    authorizationProvider: "meta",
    authorizationStatus: "active",
    accessToken: "test-access-token",
    refreshToken: null,
    tokenExpiresAt: null,
    publicationMedia: [],
    ...overrides,
  };
}

function restoreEnv() {
  process.env.APP_URL = ORIGINAL_ENV.APP_URL;
  process.env.META_APP_URL = ORIGINAL_ENV.META_APP_URL;
  process.env.META_APP_SECRET = ORIGINAL_ENV.META_APP_SECRET;
}

test.afterEach(() => {
  globalThis.fetch = originalFetch;
  restoreEnv();
});

test("publishes a Facebook Page video reel when one video is attached", async () => {
  process.env.META_APP_URL = "https://example.ngrok-free.app";
  process.env.META_APP_SECRET = "meta-secret";

  const publication = createPublication({
    variantBody: "Facebook video test body",
    publicationMedia: [
      {
        id: 31,
        kind: "video",
        storageKey: "workspaces/1/content/1/source-media/test-video.mp4",
        originalFilename: "test-video.mp4",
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
  const calls: Array<{
    method: string;
    url: string;
    headers: Headers;
    body?: URLSearchParams;
  }> = [];
  let statusChecks = 0;

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const headers = new Headers(init?.headers);
    const body =
      init?.body instanceof URLSearchParams
        ? init.body
        : init?.body
          ? new URLSearchParams(String(init.body))
          : undefined;

    calls.push({ method, url, headers, body });

    if (url === "https://graph.facebook.com/v23.0/me/video_reels?access_token=page-access-token&upload_phase=start") {
      return new Response(
        JSON.stringify({
          video_id: "fb-video-123",
          upload_url: "https://rupload.facebook.com/video-upload/v23.0/fb-video-123",
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (url === "https://rupload.facebook.com/video-upload/v23.0/fb-video-123") {
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (
      url === "https://graph.facebook.com/v23.0/me/video_reels?access_token=page-access-token&video_id=fb-video-123&upload_phase=finish&video_state=PUBLISHED&description=Facebook+video+test+body"
    ) {
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (
      url === "https://graph.facebook.com/v23.0/fb-video-123?fields=status&access_token=page-access-token"
    ) {
      statusChecks += 1;

      return new Response(
        JSON.stringify({
          id: "fb-video-123",
          status: statusChecks < 2
            ? {
                video_status: "processing",
                uploading_phase: { status: "complete" },
                processing_phase: { status: "in_progress" },
                publishing_phase: { status: "not_started" },
              }
            : {
                video_status: "published",
                uploading_phase: { status: "complete" },
                processing_phase: { status: "complete" },
                publishing_phase: { status: "complete" },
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

    throw new Error(`Unexpected fetch call: ${method} ${url}`);
  };

  const result = await publishFacebookPagePostWithOptionalImage(publication, "page-access-token");

  assert.equal(result.externalPostId, "fb-video-123");
  assert.equal(calls.length, 5);
  assert.equal(calls[0]?.method, "POST");
  assert.equal(calls[1]?.method, "POST");
  assert.equal(calls[2]?.method, "POST");
  assert.equal(calls[3]?.method, "GET");
  assert.equal(calls[4]?.method, "GET");
  assert.equal(calls[1]?.headers.get("authorization"), "OAuth page-access-token");

  const videoUrl = calls[1]?.headers.get("file_url");
  assert.ok(videoUrl);
  const parsedVideoUrl = new URL(videoUrl ?? "");
  assert.equal(parsedVideoUrl.origin, "https://example.ngrok-free.app");
  assert.equal(parsedVideoUrl.pathname, "/api/publication-media/31");
  assert.ok(parsedVideoUrl.searchParams.get("token"));

  assert.deepEqual(result.platformResponse, {
    createReel: {
      video_id: "fb-video-123",
      upload_url: "https://rupload.facebook.com/video-upload/v23.0/fb-video-123",
    },
    uploadHostedReel: { success: true },
    publishReel: { success: true },
    reelStatus: {
      id: "fb-video-123",
      status: {
        video_status: "published",
        uploading_phase: { status: "complete" },
        processing_phase: { status: "complete" },
        publishing_phase: { status: "complete" },
      },
    },
  });
});

test("prepares a Facebook video early and publishes it later at the scheduled time", async () => {
  process.env.META_APP_URL = "https://example.ngrok-free.app";
  process.env.META_APP_SECRET = "meta-secret";

  const publication = createPublication({
    variantBody: "Facebook video test body",
    publicationMedia: [
      {
        id: 32,
        kind: "video",
        storageKey: "workspaces/1/content/1/source-media/test-video.mp4",
        originalFilename: "test-video.mp4",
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
  const prepareCalls: Array<{
    method: string;
    url: string;
    headers: Headers;
  }> = [];

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const headers = new Headers(init?.headers);

    prepareCalls.push({ method, url, headers });

    if (url === "https://graph.facebook.com/v23.0/me/video_reels?access_token=page-access-token&upload_phase=start") {
      return new Response(
        JSON.stringify({
          video_id: "fb-video-prepared-123",
          upload_url: "https://rupload.facebook.com/video-upload/v23.0/fb-video-prepared-123",
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (url === "https://rupload.facebook.com/video-upload/v23.0/fb-video-prepared-123") {
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    throw new Error(`Unexpected prepare fetch call: ${method} ${url}`);
  };

  const prepared = await prepareFacebookVideoPost(publication, "page-access-token");

  assert.deepEqual(prepared.preparationState, {
    mode: "prepared_video",
    videoId: "fb-video-prepared-123",
    createReel: {
      video_id: "fb-video-prepared-123",
      upload_url: "https://rupload.facebook.com/video-upload/v23.0/fb-video-prepared-123",
    },
    uploadHostedReel: {
      success: true,
    },
  });
  assert.equal(prepareCalls.length, 2);

  const publishCalls: Array<{ method: string; url: string }> = [];
  let statusChecks = 0;
  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";

    publishCalls.push({ method, url });

    if (
      url === "https://graph.facebook.com/v23.0/me/video_reels?access_token=page-access-token&video_id=fb-video-prepared-123&upload_phase=finish&video_state=PUBLISHED&description=Facebook+video+test+body"
    ) {
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (
      url === "https://graph.facebook.com/v23.0/fb-video-prepared-123?fields=status&access_token=page-access-token"
    ) {
      statusChecks += 1;

      return new Response(
        JSON.stringify({
          id: "fb-video-prepared-123",
          status: statusChecks < 2
            ? {
                video_status: "processing",
                uploading_phase: { status: "complete" },
                processing_phase: { status: "in_progress" },
                publishing_phase: { status: "not_started" },
              }
            : {
                video_status: "published",
                uploading_phase: { status: "complete" },
                processing_phase: { status: "complete" },
                publishing_phase: { status: "complete" },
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

    throw new Error(`Unexpected publish fetch call: ${method} ${url}`);
  };

  const result = await publishPreparedFacebookVideoPost(
    {
      ...publication,
      preparedAt: new Date("2026-04-01T11:55:00.000Z"),
      publicationPreparation: prepared.preparationState,
    },
    "page-access-token",
  );

  assert.equal(result.externalPostId, "fb-video-prepared-123");
  assert.equal(publishCalls.length, 3);
  assert.deepEqual(result.platformResponse, {
    createReel: {
      video_id: "fb-video-prepared-123",
      upload_url: "https://rupload.facebook.com/video-upload/v23.0/fb-video-prepared-123",
    },
    uploadHostedReel: {
      success: true,
    },
    publishReel: {
      success: true,
    },
    reelStatus: {
      id: "fb-video-prepared-123",
      status: {
        video_status: "published",
        uploading_phase: { status: "complete" },
        processing_phase: { status: "complete" },
        publishing_phase: { status: "complete" },
      },
    },
  });
});

test("publishes a Facebook Page text post through the feed endpoint when no image is attached", async () => {
  const publication = createPublication();
  const calls: Array<{ method: string; url: string; body: URLSearchParams }> = [];

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const body = init?.body instanceof URLSearchParams ? init.body : new URLSearchParams(String(init?.body ?? ""));

    calls.push({ method, url, body });

    return new Response(JSON.stringify({ id: "page-123_post-456" }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
      },
    });
  };

  const result = await publishFacebookPagePostWithOptionalImage(publication, "page-access-token");

  assert.equal(result.externalPostId, "page-123_post-456");
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.method, "POST");
  assert.equal(calls[0]?.url, "https://graph.facebook.com/v23.0/page-123/feed");
  assert.equal(calls[0]?.body.get("message"), "Facebook image test body");
  assert.equal(calls[0]?.body.get("access_token"), "page-access-token");
});

test("publishes a Facebook Page single-image post through the photos endpoint when one image is attached", async () => {
  process.env.META_APP_URL = "https://example.ngrok-free.app";
  process.env.META_APP_SECRET = "meta-secret";

  const publication = createPublication({
    publicationMedia: [
      {
        id: 21,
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

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const body = init?.body instanceof URLSearchParams ? init.body : new URLSearchParams(String(init?.body ?? ""));

    calls.push({ method, url, body });

    return new Response(JSON.stringify({ post_id: "page-123_photo-789" }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
      },
    });
  };

  const result = await publishFacebookPagePostWithOptionalImage(publication, "page-access-token");

  assert.equal(result.externalPostId, "page-123_photo-789");
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.method, "POST");
  assert.equal(calls[0]?.url, "https://graph.facebook.com/v23.0/page-123/photos");
  assert.equal(calls[0]?.body.get("caption"), "Facebook image test body");
  assert.equal(calls[0]?.body.get("access_token"), "page-access-token");

  const imageUrl = calls[0]?.body.get("url");
  assert.ok(imageUrl);
  const parsedImageUrl = new URL(imageUrl ?? "");
  assert.equal(parsedImageUrl.origin, "https://example.ngrok-free.app");
  assert.equal(parsedImageUrl.pathname, "/api/publication-media/21");
  assert.ok(parsedImageUrl.searchParams.get("token"));
});

test("publishes a Facebook Page multi-image post by uploading unpublished photos and attaching them to one feed post", async () => {
  process.env.META_APP_URL = "https://example.ngrok-free.app";
  process.env.META_APP_SECRET = "meta-secret";

  const publication = createPublication({
    publicationMedia: [
      {
        id: 21,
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
        id: 22,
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
  let photoUploads = 0;

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const body =
      init?.body instanceof URLSearchParams
        ? init.body
        : new URLSearchParams(String(init?.body ?? ""));

    calls.push({ method, url, body });

    if (url.endsWith("/photos")) {
      photoUploads += 1;

      return new Response(JSON.stringify({ id: `page-photo-${photoUploads}` }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (url.endsWith("/feed")) {
      return new Response(JSON.stringify({ id: "page-123_post-999" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    throw new Error(`Unexpected fetch call: ${method} ${url}`);
  };

  const result = await publishFacebookPagePostWithOptionalImage(publication, "page-access-token");

  assert.equal(result.externalPostId, "page-123_post-999");
  assert.equal(calls.length, 3);
  assert.equal(calls[0]?.url, "https://graph.facebook.com/v23.0/page-123/photos");
  assert.equal(calls[0]?.body.get("published"), "false");
  assert.match(calls[0]?.body.get("url") ?? "", /\/api\/publication-media\/21\?/);
  assert.equal(calls[1]?.url, "https://graph.facebook.com/v23.0/page-123/photos");
  assert.equal(calls[1]?.body.get("published"), "false");
  assert.match(calls[1]?.body.get("url") ?? "", /\/api\/publication-media\/22\?/);
  assert.equal(calls[2]?.url, "https://graph.facebook.com/v23.0/page-123/feed");
  assert.equal(calls[2]?.body.get("message"), "Facebook image test body");
  assert.equal(calls[2]?.body.get("attached_media[0]"), JSON.stringify({ media_fbid: "page-photo-1" }));
  assert.equal(calls[2]?.body.get("attached_media[1]"), JSON.stringify({ media_fbid: "page-photo-2" }));

  assert.deepEqual(result.platformResponse, {
    uploadedPhotos: [{ id: "page-photo-1" }, { id: "page-photo-2" }],
    post: { id: "page-123_post-999" },
  });
});
