import { randomUUID } from "node:crypto";
import path from "node:path";

import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

import { getVariantValidationIssues } from "@/lib/content/variant-validation";
import { getDb } from "@/lib/db/client";
import {
  contentMedia,
  contentItems,
  mediaAssets,
  publicationMedia,
  workspaceMemberships,
  variants,
  variantMedia,
} from "@/lib/db/schema";
import { extractMediaMetadata } from "./media-metadata";
import { getMediaStorage, type MediaStorage } from "./storage";

export const MEDIA_ATTACHABLE_PLATFORMS = ["x", "linkedin", "instagram", "facebook", "threads", "tiktok", "youtube"] as const;

export type MediaAttachablePlatform = (typeof MEDIA_ATTACHABLE_PLATFORMS)[number];

export type UploadedVariantMedia = {
  assetId: number;
  variantId: number;
  sortOrder: number;
  storageKey: string;
  originalFilename: string | null;
  mimeType: string;
  byteSize: number;
};

export type RemovedVariantMedia = {
  assetId: number;
  variantId: number;
  assetDeleted: boolean;
};

export type ReorderedVariantMedia = {
  assetId: number;
  variantId: number;
  sortOrder: number;
  moved: boolean;
};

export type UploadedContentMedia = {
  assetId: number;
  contentItemId: number;
  sortOrder: number;
  storageKey: string;
  originalFilename: string | null;
  mimeType: string;
  byteSize: number;
};

export type RemovedContentMedia = {
  assetId: number;
  contentItemId: number;
  assetDeleted: boolean;
};

export type ReorderedContentMedia = {
  assetId: number;
  contentItemId: number;
  sortOrder: number;
  moved: boolean;
};

export type AddedContentMediaToVariantSelection = {
  assetId: number;
  variantId: number;
  sortOrder: number;
  originalFilename: string | null;
  alreadySelected: boolean;
};

export type WorkspaceMediaAssetFile = {
  assetId: number;
  mimeType: string;
  originalFilename: string | null;
  storageKey: string;
  byteSize: number | null;
};

const SUPPORTED_VIDEO_MIME_TYPES = new Set([
  "video/mp4",
  "video/quicktime",
  "video/webm",
]);
const MEDIA_ORIGINAL_FILENAME_MAX_LENGTH = 255;
const STORAGE_PATH_SEGMENT_MAX_LENGTH = 255;
const STORAGE_UUID_PREFIX_LENGTH = 36;

function isAttachablePlatform(platform: string): platform is MediaAttachablePlatform {
  return MEDIA_ATTACHABLE_PLATFORMS.includes(platform as MediaAttachablePlatform);
}

function sanitizeFilename(filename: string) {
  const basename = path.basename(filename).trim();
  const safeName = basename.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  const normalizedName = safeName || "image";
  const extension = path.extname(normalizedName);
  const baseName = extension ? normalizedName.slice(0, -extension.length) : normalizedName;
  const maxBaseLength = Math.max(1, MEDIA_ORIGINAL_FILENAME_MAX_LENGTH - extension.length);
  const truncatedBaseName = baseName.slice(0, maxBaseLength).replace(/[.-]+$/g, "") || "image";

  return `${truncatedBaseName}${extension}`.slice(0, MEDIA_ORIGINAL_FILENAME_MAX_LENGTH);
}

function buildStorageObjectName(originalFilename: string) {
  const safeFilename = sanitizeFilename(originalFilename);
  const extension = path.extname(safeFilename);
  const baseName = extension ? safeFilename.slice(0, -extension.length) : safeFilename;
  const maxBaseLength = Math.max(
    1,
    STORAGE_PATH_SEGMENT_MAX_LENGTH - STORAGE_UUID_PREFIX_LENGTH - 1 - extension.length,
  );
  const truncatedBaseName = baseName.slice(0, maxBaseLength).replace(/[.-]+$/g, "") || "image";

  return `${randomUUID()}-${truncatedBaseName}${extension}`;
}

function buildStorageKey(params: {
  workspaceId: number;
  contentItemId: number;
  platform: MediaAttachablePlatform;
  originalFilename: string;
}) {
  return [
    "workspaces",
    String(params.workspaceId),
    "content",
    String(params.contentItemId),
    "platforms",
    params.platform,
    buildStorageObjectName(params.originalFilename),
  ].join("/");
}

function buildContentStorageKey(params: {
  workspaceId: number;
  contentItemId: number;
  originalFilename: string;
}) {
  return [
    "workspaces",
    String(params.workspaceId),
    "content",
    String(params.contentItemId),
    "source-media",
    buildStorageObjectName(params.originalFilename),
  ].join("/");
}

async function hasRemainingMediaAssetReferences(
  db: Pick<ReturnType<typeof getDb>, "select">,
  mediaAssetId: number,
) {
  const remainingVariantLinkRows = await db
    .select({
      mediaAssetId: variantMedia.mediaAssetId,
    })
    .from(variantMedia)
    .where(eq(variantMedia.mediaAssetId, mediaAssetId))
    .limit(1);

  if (remainingVariantLinkRows.length > 0) {
    return true;
  }

  const remainingContentLinkRows = await db
    .select({
      mediaAssetId: contentMedia.mediaAssetId,
    })
    .from(contentMedia)
    .where(eq(contentMedia.mediaAssetId, mediaAssetId))
    .limit(1);

  if (remainingContentLinkRows.length > 0) {
    return true;
  }

  const remainingPublicationLinkRows = await db
    .select({
      mediaAssetId: publicationMedia.mediaAssetId,
    })
    .from(publicationMedia)
    .where(eq(publicationMedia.mediaAssetId, mediaAssetId))
    .limit(1);

  return remainingPublicationLinkRows.length > 0;
}

function getMediaAssetKindForFile(file: File): "image" | "video" {
  if (file.size <= 0) {
    throw new Error("Choose an image or video file before uploading.");
  }

  const mimeType = file.type.trim().toLowerCase();

  if (mimeType.startsWith("image/")) {
    return "image";
  }

  if (SUPPORTED_VIDEO_MIME_TYPES.has(mimeType)) {
    return "video";
  }

  throw new Error(
    "Only image uploads and MP4, QuickTime, or WebM video uploads are supported right now.",
  );
}

async function ensureVariantForMediaAttachment(params: {
  contentItemId: number;
  platform: MediaAttachablePlatform;
  baseBody: string;
}) {
  const db = getDb();
  const existingVariantRows = await db
    .select({
      id: variants.id,
    })
    .from(variants)
    .where(
      and(
        eq(variants.contentItemId, params.contentItemId),
        eq(variants.platform, params.platform),
      ),
    )
    .limit(1);

  const existingVariant = existingVariantRows[0];

  if (existingVariant) {
    return existingVariant.id;
  }

  const validationIssues = getVariantValidationIssues({
    platform: params.platform,
    body: params.baseBody,
  });

  const createdVariantRows = await db
    .insert(variants)
    .values({
      contentItemId: params.contentItemId,
      platform: params.platform,
      title: null,
      body: params.baseBody,
      status: "draft",
      validationIssues,
    })
    .returning({ id: variants.id });

  const createdVariant = createdVariantRows[0];

  if (!createdVariant) {
    throw new Error("The platform variant could not be prepared for media.");
  }

  return createdVariant.id;
}

async function getVariantAttachmentContext(params: {
  workspaceId: number;
  contentItemId: number;
  platform: MediaAttachablePlatform;
  mediaAssetId: number;
}) {
  const db = getDb();
  const attachmentRows = await db
    .select({
      variantId: variantMedia.variantId,
      mediaAssetId: variantMedia.mediaAssetId,
      sortOrder: variantMedia.sortOrder,
      storageKey: mediaAssets.storageKey,
    })
    .from(variantMedia)
    .innerJoin(mediaAssets, eq(mediaAssets.id, variantMedia.mediaAssetId))
    .innerJoin(variants, eq(variants.id, variantMedia.variantId))
    .innerJoin(contentItems, eq(contentItems.id, variants.contentItemId))
    .where(
      and(
        eq(contentItems.workspaceId, params.workspaceId),
        eq(contentItems.id, params.contentItemId),
        eq(variants.platform, params.platform),
        eq(variantMedia.mediaAssetId, params.mediaAssetId),
      ),
    )
    .limit(1);

  return attachmentRows[0] ?? null;
}

async function normalizeVariantMediaSortOrder(variantId: number) {
  const db = getDb();
  const attachmentRows = await db
    .select({
      mediaAssetId: variantMedia.mediaAssetId,
    })
    .from(variantMedia)
    .where(eq(variantMedia.variantId, variantId))
    .orderBy(asc(variantMedia.sortOrder));

  if (attachmentRows.length === 0) {
    return;
  }

  await db.transaction(async (tx) => {
    await tx
      .update(variantMedia)
      .set({
        sortOrder: sql`${variantMedia.sortOrder} + 1000`,
      })
      .where(eq(variantMedia.variantId, variantId));

    for (const [index, row] of attachmentRows.entries()) {
      await tx
        .update(variantMedia)
        .set({
          sortOrder: index,
        })
        .where(
          and(
            eq(variantMedia.variantId, variantId),
            eq(variantMedia.mediaAssetId, row.mediaAssetId),
          ),
        );
    }
  });
}

async function getContentAttachmentContext(params: {
  workspaceId: number;
  contentItemId: number;
  mediaAssetId: number;
}) {
  const db = getDb();
  const attachmentRows = await db
    .select({
      contentItemId: contentMedia.contentItemId,
      mediaAssetId: contentMedia.mediaAssetId,
      sortOrder: contentMedia.sortOrder,
      storageKey: mediaAssets.storageKey,
    })
    .from(contentMedia)
    .innerJoin(mediaAssets, eq(mediaAssets.id, contentMedia.mediaAssetId))
    .innerJoin(contentItems, eq(contentItems.id, contentMedia.contentItemId))
    .where(
      and(
        eq(contentItems.workspaceId, params.workspaceId),
        eq(contentItems.id, params.contentItemId),
        eq(contentMedia.mediaAssetId, params.mediaAssetId),
      ),
    )
    .limit(1);

  return attachmentRows[0] ?? null;
}

async function normalizeContentMediaSortOrder(contentItemId: number) {
  const db = getDb();
  const attachmentRows = await db
    .select({
      mediaAssetId: contentMedia.mediaAssetId,
    })
    .from(contentMedia)
    .where(eq(contentMedia.contentItemId, contentItemId))
    .orderBy(asc(contentMedia.sortOrder));

  if (attachmentRows.length === 0) {
    return;
  }

  await db.transaction(async (tx) => {
    await tx
      .update(contentMedia)
      .set({
        sortOrder: sql`${contentMedia.sortOrder} + 1000`,
      })
      .where(eq(contentMedia.contentItemId, contentItemId));

    for (const [index, row] of attachmentRows.entries()) {
      await tx
        .update(contentMedia)
        .set({
          sortOrder: index,
        })
        .where(
          and(
            eq(contentMedia.contentItemId, contentItemId),
            eq(contentMedia.mediaAssetId, row.mediaAssetId),
          ),
        );
    }
  });
}

export async function attachUploadedImageToVariant(params: {
  workspaceId: number;
  contentItemId: number;
  platform: MediaAttachablePlatform;
  file: File;
  storage?: MediaStorage;
}): Promise<UploadedVariantMedia> {
  if (!Number.isInteger(params.workspaceId) || params.workspaceId <= 0) {
    throw new Error("A valid workspace is required before media can be uploaded.");
  }

  if (!Number.isInteger(params.contentItemId) || params.contentItemId <= 0) {
    throw new Error("A valid content item is required before media can be uploaded.");
  }

  if (!isAttachablePlatform(params.platform)) {
    throw new Error("Choose a valid platform before uploading media.");
  }

  const mediaKind = getMediaAssetKindForFile(params.file);

  const db = getDb();
  const storage = params.storage ?? getMediaStorage();
  const contentRows = await db
    .select({
      id: contentItems.id,
      body: contentItems.body,
    })
    .from(contentItems)
    .where(
      and(
        eq(contentItems.id, params.contentItemId),
        eq(contentItems.workspaceId, params.workspaceId),
      ),
    )
    .limit(1);

  const contentItem = contentRows[0];

  if (!contentItem) {
    throw new Error("That content item is no longer available for media uploads.");
  }

  const variantId = await ensureVariantForMediaAttachment({
    contentItemId: params.contentItemId,
    platform: params.platform,
    baseBody: contentItem.body,
  });

  const safeFilename = sanitizeFilename(params.file.name);
  const fileBytes = await params.file.arrayBuffer();
  const mediaMetadata = await extractMediaMetadata({
    bytes: fileBytes,
    mimeType: params.file.type,
    originalFilename: safeFilename,
  });
  const storageKey = buildStorageKey({
    workspaceId: params.workspaceId,
    contentItemId: params.contentItemId,
    platform: params.platform,
    originalFilename: safeFilename,
  });
  const writeResult = await storage.save({
    storageKey,
    bytes: fileBytes,
    contentType: params.file.type,
  });

  try {
    return await db.transaction(async (tx) => {
      const latestAttachmentRows = await tx
        .select({
          sortOrder: variantMedia.sortOrder,
        })
        .from(variantMedia)
        .where(eq(variantMedia.variantId, variantId))
        .orderBy(desc(variantMedia.sortOrder))
        .limit(1);

      const nextSortOrder = (latestAttachmentRows[0]?.sortOrder ?? -1) + 1;

      const insertedAssetRows = await tx
        .insert(mediaAssets)
        .values({
          workspaceId: params.workspaceId,
          kind: mediaKind,
          status: "ready",
          storageKey: writeResult.storageKey,
          originalFilename: safeFilename,
          mimeType: params.file.type,
          byteSize: writeResult.byteSize,
          width: mediaMetadata.width,
          height: mediaMetadata.height,
          durationSeconds: mediaMetadata.durationSeconds,
          metadata: {
            uploadSource: "content_editor",
            ...(typeof mediaMetadata.frameRate === "number"
              ? { frameRate: mediaMetadata.frameRate }
              : {}),
          },
        })
        .returning({
          id: mediaAssets.id,
          storageKey: mediaAssets.storageKey,
          originalFilename: mediaAssets.originalFilename,
          mimeType: mediaAssets.mimeType,
          byteSize: mediaAssets.byteSize,
        });

      const insertedAsset = insertedAssetRows[0];

      if (!insertedAsset) {
        throw new Error("The media asset record could not be created.");
      }

      await tx.insert(variantMedia).values({
        variantId,
        mediaAssetId: insertedAsset.id,
        sortOrder: nextSortOrder,
      });

      await tx
        .update(variants)
        .set({
          status: "draft",
          updatedAt: new Date(),
        })
        .where(eq(variants.id, variantId));

      return {
        assetId: insertedAsset.id,
        variantId,
        sortOrder: nextSortOrder,
        storageKey: insertedAsset.storageKey,
        originalFilename: insertedAsset.originalFilename,
        mimeType: insertedAsset.mimeType,
        byteSize: insertedAsset.byteSize ?? writeResult.byteSize,
      };
    });
  } catch (error) {
    await storage.delete(writeResult.storageKey);
    throw error;
  }
}

export async function attachUploadedImageToContent(params: {
  workspaceId: number;
  contentItemId: number;
  file: File;
  storage?: MediaStorage;
}): Promise<UploadedContentMedia> {
  if (!Number.isInteger(params.workspaceId) || params.workspaceId <= 0) {
    throw new Error("A valid workspace is required before media can be uploaded.");
  }

  if (!Number.isInteger(params.contentItemId) || params.contentItemId <= 0) {
    throw new Error("A valid content item is required before media can be uploaded.");
  }

  const mediaKind = getMediaAssetKindForFile(params.file);

  const db = getDb();
  const storage = params.storage ?? getMediaStorage();
  const contentRows = await db
    .select({
      id: contentItems.id,
    })
    .from(contentItems)
    .where(
      and(
        eq(contentItems.id, params.contentItemId),
        eq(contentItems.workspaceId, params.workspaceId),
      ),
    )
    .limit(1);

  const contentItem = contentRows[0];

  if (!contentItem) {
    throw new Error("That content item is no longer available for media uploads.");
  }

  const safeFilename = sanitizeFilename(params.file.name);
  const fileBytes = await params.file.arrayBuffer();
  const mediaMetadata = await extractMediaMetadata({
    bytes: fileBytes,
    mimeType: params.file.type,
    originalFilename: safeFilename,
  });
  const storageKey = buildContentStorageKey({
    workspaceId: params.workspaceId,
    contentItemId: params.contentItemId,
    originalFilename: safeFilename,
  });
  const writeResult = await storage.save({
    storageKey,
    bytes: fileBytes,
    contentType: params.file.type,
  });

  try {
    return await db.transaction(async (tx) => {
      const latestAttachmentRows = await tx
        .select({
          sortOrder: contentMedia.sortOrder,
        })
        .from(contentMedia)
        .where(eq(contentMedia.contentItemId, params.contentItemId))
        .orderBy(desc(contentMedia.sortOrder))
        .limit(1);

      const nextSortOrder = (latestAttachmentRows[0]?.sortOrder ?? -1) + 1;

      const insertedAssetRows = await tx
        .insert(mediaAssets)
        .values({
          workspaceId: params.workspaceId,
          kind: mediaKind,
          status: "ready",
          storageKey: writeResult.storageKey,
          originalFilename: safeFilename,
          mimeType: params.file.type,
          byteSize: writeResult.byteSize,
          width: mediaMetadata.width,
          height: mediaMetadata.height,
          durationSeconds: mediaMetadata.durationSeconds,
          metadata: {
            uploadSource: "content_editor",
            ...(typeof mediaMetadata.frameRate === "number"
              ? { frameRate: mediaMetadata.frameRate }
              : {}),
          },
        })
        .returning({
          id: mediaAssets.id,
          storageKey: mediaAssets.storageKey,
          originalFilename: mediaAssets.originalFilename,
          mimeType: mediaAssets.mimeType,
          byteSize: mediaAssets.byteSize,
        });

      const insertedAsset = insertedAssetRows[0];

      if (!insertedAsset) {
        throw new Error("The media asset record could not be created.");
      }

      await tx.insert(contentMedia).values({
        contentItemId: params.contentItemId,
        mediaAssetId: insertedAsset.id,
        sortOrder: nextSortOrder,
      });

      await tx
        .update(contentItems)
        .set({
          updatedAt: new Date(),
        })
        .where(eq(contentItems.id, params.contentItemId));

      return {
        assetId: insertedAsset.id,
        contentItemId: params.contentItemId,
        sortOrder: nextSortOrder,
        storageKey: insertedAsset.storageKey,
        originalFilename: insertedAsset.originalFilename,
        mimeType: insertedAsset.mimeType,
        byteSize: insertedAsset.byteSize ?? writeResult.byteSize,
      };
    });
  } catch (error) {
    await storage.delete(writeResult.storageKey);
    throw error;
  }
}

export async function addContentMediaAssetToVariantSelection(params: {
  workspaceId: number;
  contentItemId: number;
  platform: MediaAttachablePlatform;
  mediaAssetId: number;
}): Promise<AddedContentMediaToVariantSelection> {
  if (!Number.isInteger(params.workspaceId) || params.workspaceId <= 0) {
    throw new Error("A valid workspace is required before media can be selected.");
  }

  if (!Number.isInteger(params.contentItemId) || params.contentItemId <= 0) {
    throw new Error("A valid content item is required before media can be selected.");
  }

  if (!Number.isInteger(params.mediaAssetId) || params.mediaAssetId <= 0) {
    throw new Error("Choose a valid source image before adding it to a platform.");
  }

  if (!isAttachablePlatform(params.platform)) {
    throw new Error("Choose a valid platform before selecting media.");
  }

  const db = getDb();
  const sourceRows = await db
    .select({
      contentBody: contentItems.body,
      originalFilename: mediaAssets.originalFilename,
    })
    .from(contentMedia)
    .innerJoin(contentItems, eq(contentItems.id, contentMedia.contentItemId))
    .innerJoin(mediaAssets, eq(mediaAssets.id, contentMedia.mediaAssetId))
    .where(
      and(
        eq(contentItems.workspaceId, params.workspaceId),
        eq(contentItems.id, params.contentItemId),
        eq(contentMedia.mediaAssetId, params.mediaAssetId),
      ),
    )
    .limit(1);

  const source = sourceRows[0];

  if (!source) {
    throw new Error("Choose a source image from this content item before adding it to a platform.");
  }

  const variantId = await ensureVariantForMediaAttachment({
    contentItemId: params.contentItemId,
    platform: params.platform,
    baseBody: source.contentBody,
  });

  const existingRows = await db
    .select({
      sortOrder: variantMedia.sortOrder,
    })
    .from(variantMedia)
    .where(
      and(
        eq(variantMedia.variantId, variantId),
        eq(variantMedia.mediaAssetId, params.mediaAssetId),
      ),
    )
    .limit(1);

  const existing = existingRows[0];

  if (existing) {
    return {
      assetId: params.mediaAssetId,
      variantId,
      sortOrder: existing.sortOrder,
      originalFilename: source.originalFilename,
      alreadySelected: true,
    };
  }

  return db.transaction(async (tx) => {
    const latestAttachmentRows = await tx
      .select({
        sortOrder: variantMedia.sortOrder,
      })
      .from(variantMedia)
      .where(eq(variantMedia.variantId, variantId))
      .orderBy(desc(variantMedia.sortOrder))
      .limit(1);

    const nextSortOrder = (latestAttachmentRows[0]?.sortOrder ?? -1) + 1;

    await tx.insert(variantMedia).values({
      variantId,
      mediaAssetId: params.mediaAssetId,
      sortOrder: nextSortOrder,
    });

    await tx
      .update(variants)
      .set({
        status: "draft",
        updatedAt: new Date(),
      })
      .where(eq(variants.id, variantId));

    return {
      assetId: params.mediaAssetId,
      variantId,
      sortOrder: nextSortOrder,
      originalFilename: source.originalFilename,
      alreadySelected: false,
    };
  });
}

export async function removeVariantMediaAttachment(params: {
  workspaceId: number;
  contentItemId: number;
  platform: MediaAttachablePlatform;
  mediaAssetId: number;
  storage?: MediaStorage;
}): Promise<RemovedVariantMedia> {
  if (!Number.isInteger(params.workspaceId) || params.workspaceId <= 0) {
    throw new Error("A valid workspace is required before media can be removed.");
  }

  if (!Number.isInteger(params.contentItemId) || params.contentItemId <= 0) {
    throw new Error("A valid content item is required before media can be removed.");
  }

  if (!Number.isInteger(params.mediaAssetId) || params.mediaAssetId <= 0) {
    throw new Error("Choose a valid attachment before removing media.");
  }

  if (!isAttachablePlatform(params.platform)) {
    throw new Error("Choose a valid platform before removing media.");
  }

  const storage = params.storage ?? getMediaStorage();
  const attachment = await getVariantAttachmentContext(params);

  if (!attachment) {
    throw new Error("That media attachment is no longer available.");
  }

  const db = getDb();
  const result = await db.transaction(async (tx) => {
    await tx
      .delete(variantMedia)
      .where(
        and(
          eq(variantMedia.variantId, attachment.variantId),
          eq(variantMedia.mediaAssetId, attachment.mediaAssetId),
        ),
      );

    const assetDeleted = !(await hasRemainingMediaAssetReferences(tx, attachment.mediaAssetId));

    if (assetDeleted) {
      await tx
        .delete(mediaAssets)
        .where(eq(mediaAssets.id, attachment.mediaAssetId));
    }

    await tx
      .update(variants)
      .set({
        status: "draft",
        updatedAt: new Date(),
      })
      .where(eq(variants.id, attachment.variantId));

    return {
      assetId: attachment.mediaAssetId,
      variantId: attachment.variantId,
      assetDeleted,
      storageKey: attachment.storageKey,
    };
  });

  await normalizeVariantMediaSortOrder(result.variantId);

  if (result.assetDeleted) {
    await storage.delete(result.storageKey);
  }

  return {
    assetId: result.assetId,
    variantId: result.variantId,
    assetDeleted: result.assetDeleted,
  };
}

export async function removeContentMediaAttachment(params: {
  workspaceId: number;
  contentItemId: number;
  mediaAssetId: number;
  storage?: MediaStorage;
}): Promise<RemovedContentMedia> {
  if (!Number.isInteger(params.workspaceId) || params.workspaceId <= 0) {
    throw new Error("A valid workspace is required before media can be removed.");
  }

  if (!Number.isInteger(params.contentItemId) || params.contentItemId <= 0) {
    throw new Error("A valid content item is required before media can be removed.");
  }

  if (!Number.isInteger(params.mediaAssetId) || params.mediaAssetId <= 0) {
    throw new Error("Choose a valid attachment before removing media.");
  }

  const storage = params.storage ?? getMediaStorage();
  const attachment = await getContentAttachmentContext(params);

  if (!attachment) {
    throw new Error("That media attachment is no longer available.");
  }

  const db = getDb();
  const result = await db.transaction(async (tx) => {
    const affectedVariantRows = await tx
      .select({
        variantId: variantMedia.variantId,
      })
      .from(variantMedia)
      .innerJoin(variants, eq(variants.id, variantMedia.variantId))
      .where(
        and(
          eq(variants.contentItemId, attachment.contentItemId),
          eq(variantMedia.mediaAssetId, attachment.mediaAssetId),
        ),
      )
      .orderBy(asc(variantMedia.variantId));
    const affectedVariantIds = Array.from(
      new Set(affectedVariantRows.map((row) => row.variantId)),
    );

    await tx
      .delete(contentMedia)
      .where(
        and(
          eq(contentMedia.contentItemId, attachment.contentItemId),
          eq(contentMedia.mediaAssetId, attachment.mediaAssetId),
        ),
      );

    if (affectedVariantIds.length > 0) {
      await tx
        .delete(variantMedia)
        .where(
          and(
            eq(variantMedia.mediaAssetId, attachment.mediaAssetId),
            inArray(variantMedia.variantId, affectedVariantIds),
          ),
        );
    }

    const assetDeleted = !(await hasRemainingMediaAssetReferences(tx, attachment.mediaAssetId));

    if (assetDeleted) {
      await tx
        .delete(mediaAssets)
        .where(eq(mediaAssets.id, attachment.mediaAssetId));
    }

    await tx
      .update(contentItems)
      .set({
        updatedAt: new Date(),
      })
      .where(eq(contentItems.id, attachment.contentItemId));

    return {
      assetId: attachment.mediaAssetId,
      contentItemId: attachment.contentItemId,
      affectedVariantIds,
      assetDeleted,
      storageKey: attachment.storageKey,
    };
  });

  await normalizeContentMediaSortOrder(result.contentItemId);
  for (const variantId of result.affectedVariantIds) {
    await normalizeVariantMediaSortOrder(variantId);
  }

  if (result.assetDeleted) {
    await storage.delete(result.storageKey);
  }

  return {
    assetId: result.assetId,
    contentItemId: result.contentItemId,
    assetDeleted: result.assetDeleted,
  };
}

export async function moveVariantMediaAttachment(params: {
  workspaceId: number;
  contentItemId: number;
  platform: MediaAttachablePlatform;
  mediaAssetId: number;
  direction: "up" | "down";
}): Promise<ReorderedVariantMedia> {
  if (!Number.isInteger(params.workspaceId) || params.workspaceId <= 0) {
    throw new Error("A valid workspace is required before media can be reordered.");
  }

  if (!Number.isInteger(params.contentItemId) || params.contentItemId <= 0) {
    throw new Error("A valid content item is required before media can be reordered.");
  }

  if (!Number.isInteger(params.mediaAssetId) || params.mediaAssetId <= 0) {
    throw new Error("Choose a valid attachment before reordering media.");
  }

  if (!isAttachablePlatform(params.platform)) {
    throw new Error("Choose a valid platform before reordering media.");
  }

  if (!["up", "down"].includes(params.direction)) {
    throw new Error("Choose a valid direction before reordering media.");
  }

  const attachment = await getVariantAttachmentContext(params);

  if (!attachment) {
    throw new Error("That media attachment is no longer available.");
  }

  const db = getDb();
  const attachmentRows = await db
    .select({
      mediaAssetId: variantMedia.mediaAssetId,
      sortOrder: variantMedia.sortOrder,
    })
    .from(variantMedia)
    .where(eq(variantMedia.variantId, attachment.variantId))
    .orderBy(asc(variantMedia.sortOrder));

  const currentIndex = attachmentRows.findIndex((row) => row.mediaAssetId === params.mediaAssetId);

  if (currentIndex < 0) {
    throw new Error("That media attachment is no longer available.");
  }

  const targetIndex = params.direction === "up" ? currentIndex - 1 : currentIndex + 1;

  if (targetIndex < 0 || targetIndex >= attachmentRows.length) {
    return {
      assetId: params.mediaAssetId,
      variantId: attachment.variantId,
      sortOrder: attachmentRows[currentIndex].sortOrder,
      moved: false,
    };
  }

  const reorderedRows = [...attachmentRows];
  const [movingRow] = reorderedRows.splice(currentIndex, 1);
  reorderedRows.splice(targetIndex, 0, movingRow);

  await db.transaction(async (tx) => {
    await tx
      .update(variantMedia)
      .set({
        sortOrder: sql`${variantMedia.sortOrder} + 1000`,
      })
      .where(eq(variantMedia.variantId, attachment.variantId));

    for (const [index, row] of reorderedRows.entries()) {
      await tx
        .update(variantMedia)
        .set({
          sortOrder: index,
        })
        .where(
          and(
            eq(variantMedia.variantId, attachment.variantId),
            eq(variantMedia.mediaAssetId, row.mediaAssetId),
          ),
        );
    }

    await tx
      .update(variants)
      .set({
        status: "draft",
        updatedAt: new Date(),
      })
      .where(eq(variants.id, attachment.variantId));
  });

  return {
    assetId: params.mediaAssetId,
    variantId: attachment.variantId,
    sortOrder: targetIndex,
    moved: true,
  };
}

export async function moveContentMediaAttachment(params: {
  workspaceId: number;
  contentItemId: number;
  mediaAssetId: number;
  direction: "up" | "down";
}): Promise<ReorderedContentMedia> {
  if (!Number.isInteger(params.workspaceId) || params.workspaceId <= 0) {
    throw new Error("A valid workspace is required before media can be reordered.");
  }

  if (!Number.isInteger(params.contentItemId) || params.contentItemId <= 0) {
    throw new Error("A valid content item is required before media can be reordered.");
  }

  if (!Number.isInteger(params.mediaAssetId) || params.mediaAssetId <= 0) {
    throw new Error("Choose a valid attachment before reordering media.");
  }

  if (!["up", "down"].includes(params.direction)) {
    throw new Error("Choose a valid direction before reordering media.");
  }

  const attachment = await getContentAttachmentContext(params);

  if (!attachment) {
    throw new Error("That media attachment is no longer available.");
  }

  const db = getDb();
  const attachmentRows = await db
    .select({
      mediaAssetId: contentMedia.mediaAssetId,
      sortOrder: contentMedia.sortOrder,
    })
    .from(contentMedia)
    .where(eq(contentMedia.contentItemId, attachment.contentItemId))
    .orderBy(asc(contentMedia.sortOrder));

  const currentIndex = attachmentRows.findIndex((row) => row.mediaAssetId === params.mediaAssetId);

  if (currentIndex < 0) {
    throw new Error("That media attachment is no longer available.");
  }

  const targetIndex = params.direction === "up" ? currentIndex - 1 : currentIndex + 1;

  if (targetIndex < 0 || targetIndex >= attachmentRows.length) {
    return {
      assetId: params.mediaAssetId,
      contentItemId: attachment.contentItemId,
      sortOrder: attachmentRows[currentIndex].sortOrder,
      moved: false,
    };
  }

  const reorderedRows = [...attachmentRows];
  const [movingRow] = reorderedRows.splice(currentIndex, 1);
  reorderedRows.splice(targetIndex, 0, movingRow);

  await db.transaction(async (tx) => {
    await tx
      .update(contentMedia)
      .set({
        sortOrder: sql`${contentMedia.sortOrder} + 1000`,
      })
      .where(eq(contentMedia.contentItemId, attachment.contentItemId));

    for (const [index, row] of reorderedRows.entries()) {
      await tx
        .update(contentMedia)
        .set({
          sortOrder: index,
        })
        .where(
          and(
            eq(contentMedia.contentItemId, attachment.contentItemId),
            eq(contentMedia.mediaAssetId, row.mediaAssetId),
          ),
        );
    }

    await tx
      .update(contentItems)
      .set({
        updatedAt: new Date(),
      })
      .where(eq(contentItems.id, attachment.contentItemId));
  });

  return {
    assetId: params.mediaAssetId,
    contentItemId: attachment.contentItemId,
    sortOrder: targetIndex,
    moved: true,
  };
}

export async function getWorkspaceMediaAssetFile(params: {
  workspaceId: number;
  mediaAssetId: number;
}): Promise<WorkspaceMediaAssetFile | null> {
  if (!Number.isInteger(params.workspaceId) || params.workspaceId <= 0) {
    throw new Error("A valid workspace is required before media can be read.");
  }

  if (!Number.isInteger(params.mediaAssetId) || params.mediaAssetId <= 0) {
    throw new Error("Choose a valid media asset before loading a preview.");
  }

  const db = getDb();
  const assetRows = await db
    .select({
      assetId: mediaAssets.id,
      mimeType: mediaAssets.mimeType,
      originalFilename: mediaAssets.originalFilename,
      storageKey: mediaAssets.storageKey,
      byteSize: mediaAssets.byteSize,
    })
    .from(mediaAssets)
    .where(
      and(
        eq(mediaAssets.workspaceId, params.workspaceId),
        eq(mediaAssets.id, params.mediaAssetId),
      ),
    )
    .limit(1);

  return assetRows[0] ?? null;
}

export async function getUserAccessibleMediaAssetFile(params: {
  userId: number;
  mediaAssetId: number;
}): Promise<WorkspaceMediaAssetFile | null> {
  if (!Number.isInteger(params.userId) || params.userId <= 0) {
    throw new Error("A valid user is required before media can be read.");
  }

  if (!Number.isInteger(params.mediaAssetId) || params.mediaAssetId <= 0) {
    throw new Error("Choose a valid media asset before loading a preview.");
  }

  const db = getDb();
  const assetRows = await db
    .select({
      assetId: mediaAssets.id,
      mimeType: mediaAssets.mimeType,
      originalFilename: mediaAssets.originalFilename,
      storageKey: mediaAssets.storageKey,
      byteSize: mediaAssets.byteSize,
    })
    .from(mediaAssets)
    .innerJoin(
      workspaceMemberships,
      eq(workspaceMemberships.workspaceId, mediaAssets.workspaceId),
    )
    .where(
      and(
        eq(mediaAssets.id, params.mediaAssetId),
        eq(workspaceMemberships.userId, params.userId),
      ),
    )
    .limit(1);

  return assetRows[0] ?? null;
}
