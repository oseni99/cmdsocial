export type SnapshotMediaMode = "inherit" | "none" | "custom";

export type PublicationMediaSnapshotSource = {
  mediaAssetId: number;
  kind: "image" | "video";
  storageKey: string;
  originalFilename: string | null;
  mimeType: string;
  byteSize: number | null;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  metadata: Record<string, unknown>;
  sortOrder: number;
};

export type PublicationMediaSnapshotRow = {
  publicationId: number;
  mediaAssetId: number;
  kind: "image" | "video";
  storageKey: string;
  originalFilename: string | null;
  mimeType: string;
  byteSize: number | null;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  metadata: Record<string, unknown>;
  sortOrder: number;
};

export function getPublicationSnapshotSourcesForMediaMode(params: {
  mediaMode: SnapshotMediaMode;
  variantMediaSources: PublicationMediaSnapshotSource[];
  contentMediaSources: PublicationMediaSnapshotSource[];
}) {
  if (params.mediaMode === "none") {
    return [];
  }

  if (params.mediaMode === "custom") {
    return params.variantMediaSources;
  }

  return params.contentMediaSources;
}

export function buildPublicationMediaSnapshotRows(params: {
  publications: Array<{
    id: number;
    variantId: number;
  }>;
  mediaModeByVariantId: Map<number, SnapshotMediaMode>;
  sourcesByVariant: Map<number, PublicationMediaSnapshotSource[]>;
  contentMediaSources: PublicationMediaSnapshotSource[];
}) {
  const rows: PublicationMediaSnapshotRow[] = [];

  for (const publication of params.publications) {
    const mediaMode =
      params.mediaModeByVariantId.get(publication.variantId) ?? "inherit";
    const variantMediaSources =
      params.sourcesByVariant.get(publication.variantId) ?? [];
    const mediaSources = getPublicationSnapshotSourcesForMediaMode({
      mediaMode,
      variantMediaSources,
      contentMediaSources: params.contentMediaSources,
    });

    for (const source of mediaSources) {
      rows.push({
        publicationId: publication.id,
        mediaAssetId: source.mediaAssetId,
        kind: source.kind,
        storageKey: source.storageKey,
        originalFilename: source.originalFilename,
        mimeType: source.mimeType,
        byteSize: source.byteSize,
        width: source.width,
        height: source.height,
        durationSeconds: source.durationSeconds,
        metadata: {
          ...source.metadata,
          snapshotSource:
            mediaMode === "custom" ? "variant_media_custom" : "content_media",
        },
        sortOrder: source.sortOrder,
      });
    }
  }

  return rows;
}
