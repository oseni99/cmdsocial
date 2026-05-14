import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { PermanentPublishError } from "@/lib/publishing/errors";
import type { PublishablePublication } from "@/lib/publishing/platforms/types";

import { TikTokPublishingAdapter } from "./tiktok";

const originalFetch = globalThis.fetch;

function createPublication(
  overrides?: Partial<PublishablePublication>,
): PublishablePublication {
  return {
    publicationId: 1,
    scheduledFor: new Date("2026-04-13T12:00:00.000Z"),
    nextRetryAt: null,
    retryCount: 0,
    variantId: 1,
    variantTitle: null,
    variantBody: "TikTok post body",
    variantStatus: "ready",
    variantPlatform: "tiktok",
    variantSettings: {},
    contentItemTitle: "TikTok test content",
    connectedAccountId: 1,
    connectedAccountPlatformAccountId: "tiktok-open-id-123",
    connectedAccountStatus: "active",
    connectedAccountPlatform: "tiktok",
    connectedAccountLabel: "TikTok Creator",
    connectedAccountHandle: null,
    connectedAccountMetadata: {},
    authorizationId: 1,
    authorizationProvider: "tiktok",
    authorizationStatus: "active",
    accessToken: "tiktok-access-token",
    refreshToken: "tiktok-refresh-token",
    tokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
    publicationMedia: [
      {
        id: 51,
        kind: "video",
        storageKey: "tests/tiktok/video.mp4",
        originalFilename: "video.mp4",
        mimeType: "video/mp4",
        byteSize: 20,
        width: 1080,
        height: 1920,
        durationSeconds: 12,
        metadata: {},
        sortOrder: 0,
      },
    ],
    ...overrides,
  };
}

async function ensureLocalVideo(storageKey: string, bytes: Buffer) {
  const absolutePath = path.join(process.cwd(), ".local", "media", storageKey);
  await mkdir(path.dirname(absolutePath), { recursive: true });
  await writeFile(absolutePath, bytes);
  return absolutePath;
}

test.afterEach(async () => {
  globalThis.fetch = originalFetch;
  await rm(path.join(process.cwd(), ".local", "media", "tests", "tiktok"), {
    recursive: true,
    force: true,
  });
});

test("publishes one TikTok video through creator-info, init, and upload", async () => {
  const videoBytes = Buffer.from("12345678901234567890");
  const publication = createPublication();
  await ensureLocalVideo(publication.publicationMedia[0].storageKey, videoBytes);

  const calls: Array<{ method: string; url: string; body?: string | null }> = [];

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";

    calls.push({
      method,
      url,
      body: typeof init?.body === "string" ? init.body : null,
    });

    if (url === "https://open.tiktokapis.com/v2/post/publish/creator_info/query/") {
      return new Response(
        JSON.stringify({
          data: {
            creator_username: "test-creator",
            privacy_level_options: ["SELF_ONLY", "PUBLIC_TO_EVERYONE"],
            comment_disabled: false,
            duet_disabled: false,
            stitch_disabled: true,
            max_video_post_duration_sec: 300,
          },
          error: { code: "ok", message: "", log_id: "creator-info-log" },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    if (url === "https://open.tiktokapis.com/v2/post/publish/video/init/") {
      const parsedBody = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as {
        post_info: Record<string, unknown>;
        source_info: Record<string, unknown>;
      };

      assert.equal(parsedBody.post_info.privacy_level, "PUBLIC_TO_EVERYONE");
      assert.equal(parsedBody.post_info.title, "TikTok post body");
      assert.equal(parsedBody.post_info.disable_stitch, true);
      assert.equal(parsedBody.post_info.brand_content_toggle, false);
      assert.equal(parsedBody.source_info.source, "FILE_UPLOAD");
      assert.equal(parsedBody.source_info.video_size, videoBytes.byteLength);
      assert.equal(parsedBody.source_info.chunk_size, videoBytes.byteLength);
      assert.equal(parsedBody.source_info.total_chunk_count, 1);

      return new Response(
        JSON.stringify({
          data: {
            post_id: "tiktok-post-123",
            upload_url: "https://upload.tiktok.test/video",
          },
          error: { code: "ok", message: "", log_id: "video-init-log" },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    if (url === "https://upload.tiktok.test/video") {
      assert.equal(method, "PUT");
      assert.equal(init?.headers instanceof Headers ? init.headers.get("Content-Type") : null, null);

      const headers = init?.headers as Record<string, string>;
      assert.equal(headers["Content-Type"], "video/mp4");
      assert.equal(headers["Content-Length"], String(videoBytes.byteLength));
      assert.equal(
        headers["Content-Range"],
        `bytes 0-${videoBytes.byteLength - 1}/${videoBytes.byteLength}`,
      );
      assert.deepEqual(Buffer.from(init?.body as Uint8Array), videoBytes);

      return new Response(
        JSON.stringify({
          data: {
            publish_id: "v_pub_file~123",
          },
          error: { code: "ok", message: "", log_id: "upload-log" },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    if (url === "https://open.tiktokapis.com/v2/post/publish/status/fetch/") {
      assert.equal(
        typeof init?.body === "string" ? JSON.parse(init.body).publish_id : null,
        "v_pub_file~123",
      );

      return new Response(
        JSON.stringify({
          data: {
            status: "PUBLISH_COMPLETE",
            publicaly_available_post_id: ["tiktok-public-post-123"],
          },
          error: { code: "ok", message: "", log_id: "status-log" },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    throw new Error(`Unexpected fetch call: ${method} ${url}`);
  };

  const result = await new TikTokPublishingAdapter().publish(publication);

  assert.equal(result.externalPostId, "tiktok-post-123");
  assert.equal(calls.length, 4);
  assert.equal(
    (result.platformResponse?.creatorInfo as { data?: { creator_username?: string } })?.data
      ?.creator_username,
    "test-creator",
  );
  assert.equal(
    (result.platformResponse?.init as { data?: { post_id?: string } })?.data?.post_id,
    "tiktok-post-123",
  );
  assert.equal(
    (result.platformResponse?.status as { data?: { status?: string } })?.data?.status,
    "PUBLISH_COMPLETE",
  );
  assert.deepEqual(result.platformResponse ? Object.keys(result.platformResponse) : [], [
    "creatorInfo",
    "init",
    "upload",
    "status",
    "normalizedUpload",
  ]);
});

test("normalizes TikTok uploads before init and upload when the source frame rate is unsupported", async () => {
  const originalBytes = Buffer.from("original-video");
  const normalizedBytes = Buffer.from("normalized-video");
  const publication = createPublication({
    publicationMedia: [
      {
        id: 53,
        kind: "video",
        storageKey: "tests/tiktok/video-low-fps.mov",
        originalFilename: "video-low-fps.mov",
        mimeType: "video/quicktime",
        byteSize: originalBytes.byteLength,
        width: 1080,
        height: 1920,
        durationSeconds: 12,
        metadata: {
          frameRate: 15,
        },
        sortOrder: 0,
      },
    ],
  });
  await ensureLocalVideo(publication.publicationMedia[0].storageKey, originalBytes);

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();

    if (url === "https://open.tiktokapis.com/v2/post/publish/creator_info/query/") {
      return new Response(
        JSON.stringify({
          data: {
            privacy_level_options: ["SELF_ONLY"],
            comment_disabled: false,
            duet_disabled: false,
            stitch_disabled: false,
            max_video_post_duration_sec: 300,
          },
          error: { code: "ok", message: "", log_id: "creator-info-log" },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    if (url === "https://open.tiktokapis.com/v2/post/publish/video/init/") {
      const parsedBody = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as {
        source_info: Record<string, unknown>;
      };

      assert.equal(parsedBody.source_info.video_size, normalizedBytes.byteLength);

      return new Response(
        JSON.stringify({
          data: {
            post_id: "tiktok-post-normalized",
            upload_url: "https://upload.tiktok.test/video",
          },
          error: { code: "ok", message: "", log_id: "video-init-log" },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    if (url === "https://upload.tiktok.test/video") {
      const headers = init?.headers as Record<string, string>;
      assert.equal(headers["Content-Type"], "video/mp4");
      assert.equal(headers["Content-Length"], String(normalizedBytes.byteLength));
      assert.deepEqual(Buffer.from(init?.body as Uint8Array), normalizedBytes);

      return new Response(
        JSON.stringify({
          data: {
            publish_id: "v_pub_file~normalized",
          },
          error: { code: "ok", message: "", log_id: "upload-log" },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    if (url === "https://open.tiktokapis.com/v2/post/publish/status/fetch/") {
      return new Response(
        JSON.stringify({
          data: {
            status: "PUBLISH_COMPLETE",
            publicaly_available_post_id: ["tiktok-public-post-normalized"],
          },
          error: { code: "ok", message: "", log_id: "status-log" },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    throw new Error(`Unexpected fetch call: ${url}`);
  };

  const result = await new TikTokPublishingAdapter({
    normalizeVideoForUpload: async () => {
      return {
        bytes: normalizedBytes,
        mimeType: "video/mp4",
        originalFilename: "video-low-fps-tiktok.mp4",
        normalized: true,
      };
    },
  }).publish(publication);

  assert.equal(result.externalPostId, "tiktok-post-normalized");
  assert.deepEqual(
    (result.platformResponse?.normalizedUpload as { mimeType?: string; byteSize?: number } | null),
    {
      mimeType: "video/mp4",
      originalFilename: "video-low-fps-tiktok.mp4",
      byteSize: normalizedBytes.byteLength,
    },
  );
});

test("publishes TikTok photo posts through content init and status polling", async () => {
  const publication = createPublication({
    variantTitle: "Photo drop",
    variantBody: "A TikTok photo post from CMD Social.",
    publicationMedia: [
      {
        id: 61,
        kind: "image",
        storageKey: "tests/tiktok/photo-1.jpg",
        originalFilename: "photo-1.jpg",
        mimeType: "image/jpeg",
        byteSize: 1024,
        width: 1080,
        height: 1080,
        durationSeconds: null,
        metadata: {},
        sortOrder: 0,
      },
      {
        id: 62,
        kind: "image",
        storageKey: "tests/tiktok/photo-2.webp",
        originalFilename: "photo-2.webp",
        mimeType: "image/webp",
        byteSize: 2048,
        width: 1080,
        height: 1350,
        durationSeconds: null,
        metadata: {},
        sortOrder: 1,
      },
    ],
  });

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();

    if (url === "https://open.tiktokapis.com/v2/post/publish/creator_info/query/") {
      return new Response(
        JSON.stringify({
          data: {
            privacy_level_options: ["SELF_ONLY", "PUBLIC_TO_EVERYONE"],
            comment_disabled: false,
            duet_disabled: false,
            stitch_disabled: false,
          },
          error: { code: "ok", message: "", log_id: "creator-info-log" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    if (url === "https://open.tiktokapis.com/v2/post/publish/content/init/") {
      const parsedBody = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as {
        post_info: Record<string, unknown>;
        source_info: Record<string, unknown>;
        post_mode: string;
        media_type: string;
      };

      assert.equal(parsedBody.post_mode, "DIRECT_POST");
      assert.equal(parsedBody.media_type, "PHOTO");
      assert.equal(parsedBody.post_info.title, "Photo drop");
      assert.equal(parsedBody.post_info.description, "A TikTok photo post from CMD Social.");
      assert.equal(parsedBody.post_info.privacy_level, "PUBLIC_TO_EVERYONE");
      assert.equal(parsedBody.post_info.auto_add_music, true);
      assert.equal(parsedBody.source_info.source, "PULL_FROM_URL");
      assert.equal(parsedBody.source_info.photo_cover_index, 1);
      assert.deepEqual(parsedBody.source_info.photo_images, [
        "https://example.ngrok-free.app/api/publication-media/61?token=test&normalize=tiktok_photo",
        "https://example.ngrok-free.app/api/publication-media/62?token=test&normalize=tiktok_photo",
      ]);

      return new Response(
        JSON.stringify({
          data: {
            publish_id: "p_pub_url~photo-123",
          },
          error: { code: "ok", message: "", log_id: "photo-init-log" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    if (url === "https://open.tiktokapis.com/v2/post/publish/status/fetch/") {
      assert.equal(
        typeof init?.body === "string" ? JSON.parse(init.body).publish_id : null,
        "p_pub_url~photo-123",
      );

      return new Response(
        JSON.stringify({
          data: {
            status: "PUBLISH_COMPLETE",
            publicaly_available_post_id: ["tiktok-photo-post-123"],
          },
          error: { code: "ok", message: "", log_id: "status-log" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    throw new Error(`Unexpected fetch call: ${url}`);
  };

  const result = await new TikTokPublishingAdapter({
    buildPublicationMediaUrl: (mediaId) =>
      `https://example.ngrok-free.app/api/publication-media/${mediaId}?token=test&normalize=tiktok_photo`,
  }).publish(publication);

  assert.equal(result.externalPostId, "tiktok-photo-post-123");
  assert.deepEqual(result.platformResponse ? Object.keys(result.platformResponse) : [], [
    "creatorInfo",
    "init",
    "status",
    "photoUrls",
  ]);
});

test("lets a TikTok photo post disable recommended music through variant settings", async () => {
  const publication = createPublication({
    variantTitle: "Photo drop",
    variantBody: "A TikTok photo post without recommended music.",
    variantSettings: {
      tiktokPhotoAutoAddMusic: false,
    },
    publicationMedia: [
      {
        id: 71,
        kind: "image",
        storageKey: "tests/tiktok/photo-no-music.jpg",
        originalFilename: "photo-no-music.jpg",
        mimeType: "image/jpeg",
        byteSize: 1024,
        width: 1080,
        height: 1080,
        durationSeconds: null,
        metadata: {},
        sortOrder: 0,
      },
    ],
  });

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();

    if (url === "https://open.tiktokapis.com/v2/post/publish/creator_info/query/") {
      return new Response(
        JSON.stringify({
          data: {
            privacy_level_options: ["SELF_ONLY"],
            comment_disabled: false,
            duet_disabled: false,
            stitch_disabled: false,
          },
          error: { code: "ok", message: "", log_id: "creator-info-log" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    if (url === "https://open.tiktokapis.com/v2/post/publish/content/init/") {
      const parsedBody = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as {
        post_info: Record<string, unknown>;
      };

      assert.equal(parsedBody.post_info.auto_add_music, false);

      return new Response(
        JSON.stringify({
          data: {
            publish_id: "p_pub_url~photo-no-music",
          },
          error: { code: "ok", message: "", log_id: "photo-init-log" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    if (url === "https://open.tiktokapis.com/v2/post/publish/status/fetch/") {
      return new Response(
        JSON.stringify({
          data: {
            status: "PUBLISH_COMPLETE",
            publicaly_available_post_id: ["tiktok-photo-post-no-music"],
          },
          error: { code: "ok", message: "", log_id: "status-log" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    throw new Error(`Unexpected fetch call: ${url}`);
  };

  const result = await new TikTokPublishingAdapter({
    buildPublicationMediaUrl: (mediaId) =>
      `https://example.ngrok-free.app/api/publication-media/${mediaId}?token=test&normalize=tiktok_photo`,
  }).publish(publication);

  assert.equal(result.externalPostId, "tiktok-photo-post-no-music");
});

test("blocks TikTok publishes that exceed the creator duration limit", async () => {
  const publication = createPublication({
    publicationMedia: [
      {
        id: 52,
        kind: "video",
        storageKey: "tests/tiktok/video-too-long.mp4",
        originalFilename: "video-too-long.mp4",
        mimeType: "video/mp4",
        byteSize: 20,
        width: 1080,
        height: 1920,
        durationSeconds: 301,
        metadata: {},
        sortOrder: 0,
      },
    ],
  });

  globalThis.fetch = async (input) => {
    const url = typeof input === "string" ? input : input.toString();

    if (url === "https://open.tiktokapis.com/v2/post/publish/creator_info/query/") {
      return new Response(
        JSON.stringify({
          data: {
            privacy_level_options: ["SELF_ONLY"],
            comment_disabled: false,
            duet_disabled: false,
            stitch_disabled: false,
            max_video_post_duration_sec: 300,
          },
          error: { code: "ok", message: "", log_id: "creator-info-log" },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    throw new Error(`Unexpected fetch call: ${url}`);
  };

  await assert.rejects(
    () => new TikTokPublishingAdapter().publish(publication),
    (error: unknown) => {
      assert.ok(error instanceof PermanentPublishError);
      assert.equal(error.code, "tiktok_video_duration_exceeded");
      return true;
    },
  );
});

test("fails clearly when TikTok sends the upload to the creator inbox instead of completing a direct post", async () => {
  const videoBytes = Buffer.from("12345678901234567890");
  const publication = createPublication();
  await ensureLocalVideo(publication.publicationMedia[0].storageKey, videoBytes);

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();

    if (url === "https://open.tiktokapis.com/v2/post/publish/creator_info/query/") {
      return new Response(
        JSON.stringify({
          data: {
            privacy_level_options: ["SELF_ONLY"],
            comment_disabled: false,
            duet_disabled: false,
            stitch_disabled: false,
            max_video_post_duration_sec: 300,
          },
          error: { code: "ok", message: "", log_id: "creator-info-log" },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    if (url === "https://open.tiktokapis.com/v2/post/publish/video/init/") {
      return new Response(
        JSON.stringify({
          data: {
            publish_id: "v_pub_file~inbox",
            upload_url: "https://upload.tiktok.test/video",
          },
          error: { code: "ok", message: "", log_id: "video-init-log" },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    if (url === "https://upload.tiktok.test/video") {
      return new Response(
        JSON.stringify({
          data: {
            publish_id: "v_pub_file~inbox",
          },
          error: { code: "ok", message: "", log_id: "upload-log" },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    if (url === "https://open.tiktokapis.com/v2/post/publish/status/fetch/") {
      assert.equal(
        typeof init?.body === "string" ? JSON.parse(init.body).publish_id : null,
        "v_pub_file~inbox",
      );

      return new Response(
        JSON.stringify({
          data: {
            status: "SEND_TO_USER_INBOX",
          },
          error: { code: "ok", message: "", log_id: "status-log" },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    throw new Error(`Unexpected fetch call: ${url}`);
  };

  await assert.rejects(
    () => new TikTokPublishingAdapter().publish(publication),
    (error: unknown) => {
      assert.ok(error instanceof PermanentPublishError);
      assert.equal(error.code, "tiktok_sent_to_inbox");
      return true;
    },
  );
});
