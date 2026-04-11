import assert from "node:assert/strict";
import test from "node:test";

import {
  buildPublicationMediaSnapshotRows,
  getPublicationSnapshotSourcesForMediaMode,
  type PublicationMediaSnapshotSource,
} from "./publication-media-snapshots";

function buildSource(
  overrides: Partial<PublicationMediaSnapshotSource> = {},
): PublicationMediaSnapshotSource {
  return {
    mediaAssetId: 1,
    kind: "image",
    storageKey: "workspaces/1/content/26/source-media/example.png",
    originalFilename: "example.png",
    mimeType: "image/png",
    byteSize: 123,
    width: 100,
    height: 50,
    durationSeconds: null,
    metadata: { source: "test" },
    sortOrder: 0,
    ...overrides,
  };
}

test("buildPublicationMediaSnapshotRows reuses the original asset and storage key for inherited source media", () => {
  const contentMediaSources = [
    buildSource({
      mediaAssetId: 42,
      storageKey: "workspaces/1/content/26/source-media/100days.png",
      originalFilename: "100days.png",
    }),
  ];

  const rows = buildPublicationMediaSnapshotRows({
    publications: [{ id: 120, variantId: 105 }],
    mediaModeByVariantId: new Map([[105, "inherit"]]),
    sourcesByVariant: new Map(),
    contentMediaSources,
  });

  assert.deepEqual(rows, [
    {
      publicationId: 120,
      mediaAssetId: 42,
      kind: "image",
      storageKey: "workspaces/1/content/26/source-media/100days.png",
      originalFilename: "100days.png",
      mimeType: "image/png",
      byteSize: 123,
      width: 100,
      height: 50,
      durationSeconds: null,
      metadata: {
        source: "test",
        snapshotSource: "content_media",
      },
      sortOrder: 0,
    },
  ]);
});

test("buildPublicationMediaSnapshotRows keeps custom variant media authoritative without copying storage keys", () => {
  const rows = buildPublicationMediaSnapshotRows({
    publications: [{ id: 33, variantId: 9 }],
    mediaModeByVariantId: new Map([[9, "custom"]]),
    sourcesByVariant: new Map([
      [
        9,
        [
          buildSource({
            mediaAssetId: 77,
            storageKey: "workspaces/1/content/26/platforms/instagram/custom-a.png",
            originalFilename: "custom-a.png",
            sortOrder: 0,
          }),
          buildSource({
            mediaAssetId: 78,
            storageKey: "workspaces/1/content/26/platforms/instagram/custom-b.png",
            originalFilename: "custom-b.png",
            sortOrder: 1,
          }),
        ],
      ],
    ]),
    contentMediaSources: [],
  });

  assert.deepEqual(
    rows.map((row) => ({
      publicationId: row.publicationId,
      mediaAssetId: row.mediaAssetId,
      storageKey: row.storageKey,
      snapshotSource: row.metadata.snapshotSource,
      sortOrder: row.sortOrder,
    })),
    [
      {
        publicationId: 33,
        mediaAssetId: 77,
        storageKey: "workspaces/1/content/26/platforms/instagram/custom-a.png",
        snapshotSource: "variant_media_custom",
        sortOrder: 0,
      },
      {
        publicationId: 33,
        mediaAssetId: 78,
        storageKey: "workspaces/1/content/26/platforms/instagram/custom-b.png",
        snapshotSource: "variant_media_custom",
        sortOrder: 1,
      },
    ],
  );
});

test("getPublicationSnapshotSourcesForMediaMode returns no sources for none mode", () => {
  const rows = getPublicationSnapshotSourcesForMediaMode({
    mediaMode: "none",
    variantMediaSources: [buildSource({ mediaAssetId: 5 })],
    contentMediaSources: [buildSource({ mediaAssetId: 6 })],
  });

  assert.deepEqual(rows, []);
});
