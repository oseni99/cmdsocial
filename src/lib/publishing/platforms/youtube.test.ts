import assert from "node:assert/strict";
import test from "node:test";

import { getMediaStorage } from "@/lib/media/storage";
import type { PublishablePublication } from "@/lib/publishing/platforms/types";

import { publishYouTubeVideo } from "./youtube";

const originalFetch = globalThis.fetch;

function createPublication(overrides?: Partial<PublishablePublication>): PublishablePublication {
  return {
    publicationId: 1,
    scheduledFor: new Date("2026-04-17T23:00:00.000Z"),
    nextRetryAt: null,
    retryCount: 0,
    variantId: 1,
    variantTitle: "YouTube upload test",
    variantBody: "YouTube upload body",
    variantStatus: "ready",
    variantPlatform: "youtube",
    contentItemTitle: "YouTube content item",
    connectedAccountId: 1,
    connectedAccountPlatformAccountId: "UCRA-R303JCVdmRIB_z3sH4Q",
    connectedAccountStatus: "active",
    connectedAccountPlatform: "youtube",
    connectedAccountLabel: "Test YouTube",
    connectedAccountHandle: "@oluwatosin001",
    connectedAccountMetadata: {},
    authorizationId: 1,
    authorizationProvider: "youtube",
    authorizationStatus: "active",
    accessToken: "test-access-token",
    refreshToken: "test-refresh-token",
    tokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
    publicationMedia: [],
    ...overrides,
  };
}

test.afterEach(() => {
  globalThis.fetch = originalFetch;
});

test("uploads a YouTube video and waits for processing to succeed", async () => {
  const storageKey = `tests/youtube-${Date.now()}-video.mp4`;

  await getMediaStorage().save({
    storageKey,
    bytes: Buffer.from("fake-youtube-video-bytes"),
  });

  const publication = createPublication({
    publicationMedia: [
      {
        id: 44,
        kind: "video",
        storageKey,
        originalFilename: "clip.mp4",
        mimeType: "video/mp4",
        byteSize: 24,
        width: 1920,
        height: 1080,
        durationSeconds: 14,
        metadata: {},
        sortOrder: 0,
      },
    ],
  });

  const calls: Array<{
    method: string;
    url: string;
    body: string | null;
  }> = [];

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? init.body : null;

    calls.push({ method, url, body });

    if (url.startsWith("https://www.googleapis.com/upload/youtube/v3/videos")) {
      return new Response(JSON.stringify({ kind: "youtube#video" }), {
        status: 200,
        headers: {
          Location: "https://upload.youtube.test/session-123",
          "Content-Type": "application/json",
        },
      });
    }

    if (url === "https://upload.youtube.test/session-123") {
      return new Response(JSON.stringify({ id: "yt-video-123" }), {
        status: 201,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (url.startsWith("https://www.googleapis.com/youtube/v3/videos?")) {
      const pollCount = calls.filter((call) => call.url.startsWith("https://www.googleapis.com/youtube/v3/videos?")).length;

      return new Response(
        JSON.stringify({
          items: [
            {
              id: "yt-video-123",
              status: {
                uploadStatus: pollCount >= 2 ? "processed" : "uploaded",
                privacyStatus: "private",
              },
              processingDetails: {
                processingStatus: pollCount >= 2 ? "succeeded" : "processing",
              },
            },
          ],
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

  try {
    const result = await publishYouTubeVideo(publication, {
      statusPollIntervalMs: 0,
      statusTimeoutMs: 1_000,
    });

    assert.equal(result.externalPostId, "yt-video-123");
    assert.equal(calls.length, 4);
    assert.match(calls[0]?.url ?? "", /uploadType=resumable/);
    assert.match(calls[0]?.url ?? "", /part=snippet%2Cstatus|part=snippet,status/);
    assert.deepEqual(JSON.parse(calls[0]?.body ?? "{}"), {
      snippet: {
        title: "YouTube upload test",
        description: "YouTube upload body",
        categoryId: "22",
      },
      status: {
        privacyStatus: "private",
        embeddable: true,
        publicStatsViewable: true,
      },
    });
    assert.equal(
      new URL(calls[2]?.url ?? "").searchParams.get("part"),
      "status,processingDetails",
    );
    assert.deepEqual(result.platformResponse, {
      uploadSession: {
        kind: "youtube#video",
      },
      upload: {
        id: "yt-video-123",
      },
      status: {
        items: [
          {
            id: "yt-video-123",
            status: {
              uploadStatus: "processed",
              privacyStatus: "private",
            },
            processingDetails: {
              processingStatus: "succeeded",
            },
          },
        ],
      },
      playlistInsert: null,
    });
  } finally {
    await getMediaStorage().delete(storageKey);
  }
});

test("uses the saved YouTube privacy setting in the upload payload", async () => {
  const storageKey = `tests/youtube-${Date.now()}-unlisted-video.mp4`;

  await getMediaStorage().save({
    storageKey,
    bytes: Buffer.from("fake-youtube-video-bytes"),
  });

  const publication = createPublication({
    variantSettings: {
      youtubePrivacyStatus: "unlisted",
    },
    publicationMedia: [
      {
        id: 46,
        kind: "video",
        storageKey,
        originalFilename: "clip.mp4",
        mimeType: "video/mp4",
        byteSize: 24,
        width: 1920,
        height: 1080,
        durationSeconds: 14,
        metadata: {},
        sortOrder: 0,
      },
    ],
  });

  const calls: Array<{ url: string; body: string | null }> = [];

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const body = typeof init?.body === "string" ? init.body : null;

    calls.push({ url, body });

    if (url.startsWith("https://www.googleapis.com/upload/youtube/v3/videos")) {
      return new Response(JSON.stringify({ kind: "youtube#video" }), {
        status: 200,
        headers: {
          Location: "https://upload.youtube.test/session-unlisted",
          "Content-Type": "application/json",
        },
      });
    }

    if (url === "https://upload.youtube.test/session-unlisted") {
      return new Response(JSON.stringify({ id: "yt-video-unlisted" }), {
        status: 201,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (url.startsWith("https://www.googleapis.com/youtube/v3/videos?")) {
      return new Response(
        JSON.stringify({
          items: [
            {
              id: "yt-video-unlisted",
              status: {
                uploadStatus: "processed",
                privacyStatus: "unlisted",
              },
              processingDetails: {
                processingStatus: "succeeded",
              },
            },
          ],
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    throw new Error(`Unexpected fetch call: ${url}`);
  };

  try {
    const result = await publishYouTubeVideo(publication, {
      statusPollIntervalMs: 0,
      statusTimeoutMs: 1_000,
    });

    assert.equal(result.externalPostId, "yt-video-unlisted");
    assert.equal(
      JSON.parse(calls[0]?.body ?? "{}")?.status?.privacyStatus,
      "unlisted",
    );
  } finally {
    await getMediaStorage().delete(storageKey);
  }
});

test("adds the uploaded video to the saved YouTube playlist for the same channel", async () => {
  const storageKey = `tests/youtube-${Date.now()}-playlist-video.mp4`;

  await getMediaStorage().save({
    storageKey,
    bytes: Buffer.from("fake-youtube-video-bytes"),
  });

  const publication = createPublication({
    variantSettings: {
      youtubePlaylistSelection: {
        connectedAccountId: 1,
        playlistId: "PL123",
      },
    },
    publicationMedia: [
      {
        id: 47,
        kind: "video",
        storageKey,
        originalFilename: "clip.mp4",
        mimeType: "video/mp4",
        byteSize: 24,
        width: 1920,
        height: 1080,
        durationSeconds: 14,
        metadata: {},
        sortOrder: 0,
      },
    ],
  });

  const calls: Array<{ method: string; url: string; body: string | null }> = [];

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? init.body : null;

    calls.push({ method, url, body });

    if (url.startsWith("https://www.googleapis.com/upload/youtube/v3/videos")) {
      return new Response(JSON.stringify({ kind: "youtube#video" }), {
        status: 200,
        headers: {
          Location: "https://upload.youtube.test/session-playlist",
          "Content-Type": "application/json",
        },
      });
    }

    if (url === "https://upload.youtube.test/session-playlist") {
      return new Response(JSON.stringify({ id: "yt-video-playlist" }), {
        status: 201,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (url.startsWith("https://www.googleapis.com/youtube/v3/videos?")) {
      return new Response(
        JSON.stringify({
          items: [
            {
              id: "yt-video-playlist",
              status: {
                uploadStatus: "processed",
                privacyStatus: "private",
              },
              processingDetails: {
                processingStatus: "succeeded",
              },
            },
          ],
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (url.startsWith("https://www.googleapis.com/youtube/v3/playlistItems?")) {
      return new Response(JSON.stringify({ id: "playlist-item-123" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    throw new Error(`Unexpected fetch call: ${method} ${url}`);
  };

  try {
    const result = await publishYouTubeVideo(publication, {
      statusPollIntervalMs: 0,
      statusTimeoutMs: 1_000,
    });

    const playlistInsertCall = calls.find((call) =>
      call.url.startsWith("https://www.googleapis.com/youtube/v3/playlistItems?"),
    );

    assert.ok(playlistInsertCall);
    assert.deepEqual(JSON.parse(playlistInsertCall?.body ?? "{}"), {
      snippet: {
        playlistId: "PL123",
        resourceId: {
          kind: "youtube#video",
          videoId: "yt-video-playlist",
        },
      },
    });
    assert.deepEqual(result.platformResponse?.playlistInsert, {
      id: "playlist-item-123",
    });
  } finally {
    await getMediaStorage().delete(storageKey);
  }
});

test("keeps the YouTube upload published when playlist insertion fails for an older low-scope connection", async () => {
  const storageKey = `tests/youtube-${Date.now()}-playlist-scope-video.mp4`;

  await getMediaStorage().save({
    storageKey,
    bytes: Buffer.from("fake-youtube-video-bytes"),
  });

  const publication = createPublication({
    variantSettings: {
      youtubePlaylistSelection: {
        connectedAccountId: 1,
        playlistId: "PL123",
      },
    },
    publicationMedia: [
      {
        id: 48,
        kind: "video",
        storageKey,
        originalFilename: "clip.mp4",
        mimeType: "video/mp4",
        byteSize: 24,
        width: 1920,
        height: 1080,
        durationSeconds: 14,
        metadata: {},
        sortOrder: 0,
      },
    ],
  });

  globalThis.fetch = async (input) => {
    const url = typeof input === "string" ? input : input.toString();

    if (url.startsWith("https://www.googleapis.com/upload/youtube/v3/videos")) {
      return new Response(JSON.stringify({ kind: "youtube#video" }), {
        status: 200,
        headers: {
          Location: "https://upload.youtube.test/session-playlist-scope",
          "Content-Type": "application/json",
        },
      });
    }

    if (url === "https://upload.youtube.test/session-playlist-scope") {
      return new Response(JSON.stringify({ id: "yt-video-playlist-scope" }), {
        status: 201,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (url.startsWith("https://www.googleapis.com/youtube/v3/videos?")) {
      return new Response(
        JSON.stringify({
          items: [
            {
              id: "yt-video-playlist-scope",
              status: {
                uploadStatus: "processed",
                privacyStatus: "private",
              },
              processingDetails: {
                processingStatus: "succeeded",
              },
            },
          ],
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    if (url.startsWith("https://www.googleapis.com/youtube/v3/playlistItems?")) {
      return new Response(
        JSON.stringify({
          error: {
            code: 403,
            message: "Request had insufficient authentication scopes.",
            errors: [{ reason: "insufficientPermissions" }],
          },
        }),
        {
          status: 403,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    throw new Error(`Unexpected fetch call: ${url}`);
  };

  try {
    const result = await publishYouTubeVideo(publication, {
      statusPollIntervalMs: 0,
      statusTimeoutMs: 1_000,
    });

    assert.equal(result.externalPostId, "yt-video-playlist-scope");
    assert.deepEqual(result.platformResponse?.playlistInsert, {
      status: "failed",
      code: "youtube_playlist_insert_scope_missing",
      message: "Reconnect this YouTube channel to grant playlist permissions before choosing a playlist.",
      reconnectRequired: true,
      platformResponse: {
        error: {
          code: 403,
          message: "Request had insufficient authentication scopes.",
          errors: [{ reason: "insufficientPermissions" }],
        },
      },
    });
  } finally {
    await getMediaStorage().delete(storageKey);
  }
});

test("fails clearly when YouTube processing fails after upload acceptance", async () => {
  const storageKey = `tests/youtube-${Date.now()}-failed-video.mp4`;

  await getMediaStorage().save({
    storageKey,
    bytes: Buffer.from("fake-youtube-video-bytes"),
  });

  const publication = createPublication({
    publicationMedia: [
      {
        id: 45,
        kind: "video",
        storageKey,
        originalFilename: "failed.mp4",
        mimeType: "video/mp4",
        byteSize: 24,
        width: 1920,
        height: 1080,
        durationSeconds: 14,
        metadata: {},
        sortOrder: 0,
      },
    ],
  });

  globalThis.fetch = async (input) => {
    const url = typeof input === "string" ? input : input.toString();

    if (url.startsWith("https://www.googleapis.com/upload/youtube/v3/videos")) {
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: {
          Location: "https://upload.youtube.test/session-failed",
          "Content-Type": "application/json",
        },
      });
    }

    if (url === "https://upload.youtube.test/session-failed") {
      return new Response(JSON.stringify({ id: "yt-video-failed" }), {
        status: 201,
        headers: {
          "Content-Type": "application/json",
        },
      });
    }

    if (url.startsWith("https://www.googleapis.com/youtube/v3/videos?")) {
      return new Response(
        JSON.stringify({
          items: [
            {
              id: "yt-video-failed",
              status: {
                uploadStatus: "processed",
                privacyStatus: "private",
              },
              processingDetails: {
                processingStatus: "failed",
                processingFailureReason: "transcodeFailed",
              },
            },
          ],
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    throw new Error(`Unexpected fetch call: ${url}`);
  };

  try {
    await assert.rejects(
      () =>
        publishYouTubeVideo(publication, {
          statusPollIntervalMs: 0,
          statusTimeoutMs: 1_000,
        }),
      /YouTube failed video processing: transcodeFailed\./,
    );
  } finally {
    await getMediaStorage().delete(storageKey);
  }
});
