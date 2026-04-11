import assert from "node:assert/strict";
import test from "node:test";

import {
  backfillMissingMediaMetadata,
  extractMediaMetadata,
} from "./media-metadata";

test("extracts image dimensions from ffprobe output", async () => {
  const metadata = await extractMediaMetadata(
    {
      bytes: new TextEncoder().encode("fake-image").buffer,
      mimeType: "image/png",
      originalFilename: "example.png",
    },
    {
      runProbe: async (filePath) => {
        assert.match(filePath, /\.png$/);

        return JSON.stringify({
          streams: [
            {
              width: 1200,
              height: 630,
            },
          ],
        });
      },
    },
  );

  assert.deepEqual(metadata, {
    width: 1200,
    height: 630,
    durationSeconds: null,
  });
});

test("extracts video dimensions and rounded duration from ffprobe output", async () => {
  const metadata = await extractMediaMetadata(
    {
      bytes: new TextEncoder().encode("fake-video").buffer,
      mimeType: "video/mp4",
      originalFilename: "clip.mp4",
    },
    {
      runProbe: async (filePath) => {
        assert.match(filePath, /\.mp4$/);

        return JSON.stringify({
          streams: [
            {
              width: 480,
              height: 848,
            },
          ],
          format: {
            duration: "19.533333",
          },
        });
      },
    },
  );

  assert.deepEqual(metadata, {
    width: 480,
    height: 848,
    durationSeconds: 20,
  });
});

test("falls back to null metadata when ffprobe fails", async () => {
  const metadata = await extractMediaMetadata(
    {
      bytes: new TextEncoder().encode("broken-media").buffer,
      mimeType: "video/webm",
      originalFilename: "broken.webm",
    },
    {
      runProbe: async () => {
        throw new Error("ffprobe missing");
      },
    },
  );

  assert.deepEqual(metadata, {
    width: null,
    height: null,
    durationSeconds: null,
  });
});

test("backfills missing media metadata from stored bytes", async () => {
  const persistedUpdates: Array<{
    mediaAssetId: number;
    metadata: {
      width: number | null;
      height: number | null;
      durationSeconds: number | null;
    };
  }> = [];

  const rows = await backfillMissingMediaMetadata(
    [
      {
        mediaAssetId: 119,
        kind: "video" as const,
        storageKey: "workspaces/1/content/132/source-media/example.mp4",
        mimeType: "video/mp4",
        originalFilename: "example.mp4",
        width: null,
        height: null,
        durationSeconds: null,
        label: "keep-extra-fields",
      },
    ],
    {
      readStorage: async (storageKey) => {
        assert.equal(storageKey, "workspaces/1/content/132/source-media/example.mp4");
        return Buffer.from("fake-video");
      },
      persistMetadata: async (params) => {
        persistedUpdates.push(params);
      },
      runProbe: async () => {
        return JSON.stringify({
          streams: [
            {
              width: 480,
              height: 848,
            },
          ],
          format: {
            duration: "19.533333",
          },
        });
      },
    },
  );

  assert.deepEqual(rows, [
    {
      mediaAssetId: 119,
      kind: "video",
      storageKey: "workspaces/1/content/132/source-media/example.mp4",
      mimeType: "video/mp4",
      originalFilename: "example.mp4",
      width: 480,
      height: 848,
      durationSeconds: 20,
      label: "keep-extra-fields",
    },
  ]);
  assert.deepEqual(persistedUpdates, [
    {
      mediaAssetId: 119,
      metadata: {
        width: 480,
        height: 848,
        durationSeconds: 20,
      },
    },
  ]);
});

test("skips storage reads when metadata is already complete", async () => {
  let readCount = 0;

  const rows = await backfillMissingMediaMetadata(
    [
      {
        mediaAssetId: 120,
        kind: "image" as const,
        storageKey: "workspaces/1/content/132/source-media/example.jpg",
        mimeType: "image/jpeg",
        originalFilename: "example.jpg",
        width: 6067,
        height: 3467,
        durationSeconds: null,
      },
    ],
    {
      readStorage: async () => {
        readCount += 1;
        return Buffer.from("unused");
      },
    },
  );

  assert.deepEqual(rows, [
    {
      mediaAssetId: 120,
      kind: "image",
      storageKey: "workspaces/1/content/132/source-media/example.jpg",
      mimeType: "image/jpeg",
      originalFilename: "example.jpg",
      width: 6067,
      height: 3467,
      durationSeconds: null,
    },
  ]);
  assert.equal(readCount, 0);
});
