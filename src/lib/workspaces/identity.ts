import { randomUUID } from "node:crypto";
import path from "node:path";

import { and, eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { mediaAssets, workspaces } from "@/lib/db/schema";
import { normalizeWorkspaceLogo } from "@/lib/media/image-normalization";
import { extractMediaMetadata } from "@/lib/media/media-metadata";
import { getMediaStorage } from "@/lib/media/storage";
import { isValidWorkspaceLogoSize, WORKSPACE_LOGO_MAX_BYTES } from "@/lib/workspaces/settings";

const LOGO_FILENAME_MAX_LENGTH = 255;
const STORAGE_PATH_SEGMENT_MAX_LENGTH = 255;
const STORAGE_UUID_PREFIX_LENGTH = 36;
const WORKSPACE_LOGO_OUTPUT_EXTENSION = ".webp";

type WorkspaceLogoAsset = {
  id: number;
  storageKey: string;
};

function sanitizeFilename(filename: string) {
  const basename = path.basename(filename).trim();
  const safeName = basename.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  const normalizedName = safeName || "workspace-logo";
  const extension = path.extname(normalizedName);
  const baseName = extension ? normalizedName.slice(0, -extension.length) : normalizedName;
  const maxBaseLength = Math.max(1, LOGO_FILENAME_MAX_LENGTH - extension.length);
  const truncatedBaseName =
    baseName.slice(0, maxBaseLength).replace(/[.-]+$/g, "") || "workspace-logo";

  return `${truncatedBaseName}${extension}`.slice(0, LOGO_FILENAME_MAX_LENGTH);
}

function replaceFilenameExtension(filename: string, extension: string) {
  const normalizedExtension = extension.startsWith(".") ? extension : `.${extension}`;
  const baseName = path.basename(filename, path.extname(filename)) || "workspace-logo";
  const maxBaseLength = Math.max(1, LOGO_FILENAME_MAX_LENGTH - normalizedExtension.length);
  const truncatedBaseName =
    baseName.slice(0, maxBaseLength).replace(/[.-]+$/g, "") || "workspace-logo";

  return `${truncatedBaseName}${normalizedExtension}`.slice(0, LOGO_FILENAME_MAX_LENGTH);
}

function buildStorageObjectName(originalFilename: string) {
  const safeFilename = sanitizeFilename(originalFilename);
  const extension = path.extname(safeFilename);
  const baseName = extension ? safeFilename.slice(0, -extension.length) : safeFilename;
  const maxBaseLength = Math.max(
    1,
    STORAGE_PATH_SEGMENT_MAX_LENGTH - STORAGE_UUID_PREFIX_LENGTH - 1 - extension.length,
  );
  const truncatedBaseName =
    baseName.slice(0, maxBaseLength).replace(/[.-]+$/g, "") || "workspace-logo";

  return `${randomUUID()}-${truncatedBaseName}${extension}`;
}

function buildWorkspaceLogoStorageKey(params: {
  workspaceId: number;
  originalFilename: string;
}) {
  return [
    "workspaces",
    String(params.workspaceId),
    "identity",
    buildStorageObjectName(params.originalFilename),
  ].join("/");
}

async function getCurrentWorkspaceLogoAsset(workspaceId: number) {
  const db = getDb();
  const rows = await db
    .select({
      id: mediaAssets.id,
      storageKey: mediaAssets.storageKey,
    })
    .from(workspaces)
    .innerJoin(mediaAssets, eq(mediaAssets.id, workspaces.logoMediaAssetId))
    .where(eq(workspaces.id, workspaceId))
    .limit(1);

  return (rows[0] ?? null) as WorkspaceLogoAsset | null;
}

export async function uploadWorkspaceLogo(params: {
  workspaceId: number;
  file: File;
}) {
  if (!params.file.type.trim().toLowerCase().startsWith("image/")) {
    throw new Error("Choose an image file for the workspace logo.");
  }

  if (params.file.size <= 0) {
    throw new Error("Choose an image file for the workspace logo.");
  }

  if (!isValidWorkspaceLogoSize(params.file.size)) {
    throw new Error(
      `Workspace logos must be 5 MB or smaller. Choose a file under ${Math.floor(WORKSPACE_LOGO_MAX_BYTES / (1024 * 1024))} MB.`,
    );
  }

  const storage = getMediaStorage();
  const uploadedBytes = Buffer.from(await params.file.arrayBuffer());
  const normalizedLogo = await normalizeWorkspaceLogo({
    bytes: uploadedBytes,
  });
  const bytes = normalizedLogo.bytes;
  const originalFilename = replaceFilenameExtension(
    sanitizeFilename(params.file.name || "workspace-logo.png"),
    WORKSPACE_LOGO_OUTPUT_EXTENSION,
  );
  const storageKey = buildWorkspaceLogoStorageKey({
    workspaceId: params.workspaceId,
    originalFilename,
  });
  const metadata = await extractMediaMetadata({
    bytes,
    mimeType: normalizedLogo.mimeType,
    originalFilename,
  });

  await storage.save({
    storageKey,
    bytes,
    contentType: normalizedLogo.mimeType,
  });

  const db = getDb();
  const existingLogo = await getCurrentWorkspaceLogoAsset(params.workspaceId);

  try {
    const result = await db.transaction(async (tx) => {
      const insertedRows = await tx
        .insert(mediaAssets)
        .values({
          workspaceId: params.workspaceId,
          kind: "image",
          status: "ready",
          storageKey,
          originalFilename,
          mimeType: normalizedLogo.mimeType,
          byteSize: bytes.byteLength,
          width: metadata.width,
          height: metadata.height,
          durationSeconds: null,
          metadata: {
            uploadSource: "workspace_logo",
            normalizedMimeType: normalizedLogo.mimeType,
            originalMimeType: params.file.type,
          },
        })
        .returning({
          id: mediaAssets.id,
        });

      const insertedAsset = insertedRows[0];

      if (!insertedAsset) {
        throw new Error("Workspace logo could not be created.");
      }

      await tx
        .update(workspaces)
        .set({
          logoMediaAssetId: insertedAsset.id,
          updatedAt: new Date(),
        })
        .where(eq(workspaces.id, params.workspaceId));

      if (existingLogo) {
        await tx.delete(mediaAssets).where(eq(mediaAssets.id, existingLogo.id));
      }

      return insertedAsset;
    });

    if (existingLogo) {
      await storage.delete(existingLogo.storageKey);
    }

    return {
      assetId: result.id,
      storageKey,
    };
  } catch (error) {
    await storage.delete(storageKey);
    throw error;
  }
}

export async function removeWorkspaceLogo(params: { workspaceId: number }) {
  const existingLogo = await getCurrentWorkspaceLogoAsset(params.workspaceId);

  if (!existingLogo) {
    return {
      removed: false,
    } as const;
  }

  const db = getDb();
  const storage = getMediaStorage();

  await db.transaction(async (tx) => {
    await tx
      .update(workspaces)
      .set({
        logoMediaAssetId: null,
        updatedAt: new Date(),
      })
      .where(eq(workspaces.id, params.workspaceId));

    await tx.delete(mediaAssets).where(
      and(
        eq(mediaAssets.id, existingLogo.id),
        eq(mediaAssets.workspaceId, params.workspaceId),
      ),
    );
  });

  await storage.delete(existingLogo.storageKey);

  return {
    removed: true,
  } as const;
}
