import sharp from "sharp";

const TIKTOK_PHOTO_MAX_BYTES = 20 * 1024 * 1024;
const TIKTOK_PHOTO_MAX_WIDTH = 1080;
const TIKTOK_PHOTO_MAX_HEIGHT = 1920;
const TIKTOK_PHOTO_JPEG_QUALITIES = [90, 82, 74, 66, 58] as const;
const TIKTOK_PHOTO_SCALE_FACTORS = [1, 0.92, 0.84, 0.76, 0.68] as const;
const WORKSPACE_LOGO_SIZE = 512;

export type TikTokPhotoNormalizationInput = {
  bytes: Buffer;
};

export type TikTokPhotoNormalizationResult = {
  bytes: Buffer;
  mimeType: "image/jpeg";
  normalized: boolean;
};

export type WorkspaceLogoNormalizationInput = {
  bytes: Buffer;
};

export type WorkspaceLogoNormalizationResult = {
  bytes: Buffer;
  mimeType: "image/webp";
  normalized: boolean;
};

export async function normalizeTikTokPhotoForPull(
  params: TikTokPhotoNormalizationInput,
): Promise<TikTokPhotoNormalizationResult> {
  let metadata: sharp.Metadata;

  try {
    metadata = await sharp(params.bytes, { animated: false }).metadata();
  } catch {
    throw new Error("tiktok_photo_metadata_unreadable");
  }

  const baseWidth = metadata.width ?? null;
  const baseHeight = metadata.height ?? null;
  const shouldFlatten = metadata.hasAlpha === true;

  for (const scale of TIKTOK_PHOTO_SCALE_FACTORS) {
    const targetWidth =
      baseWidth != null
        ? Math.max(1, Math.min(TIKTOK_PHOTO_MAX_WIDTH, Math.round(baseWidth * scale)))
        : TIKTOK_PHOTO_MAX_WIDTH;
    const targetHeight =
      baseHeight != null
        ? Math.max(1, Math.min(TIKTOK_PHOTO_MAX_HEIGHT, Math.round(baseHeight * scale)))
        : TIKTOK_PHOTO_MAX_HEIGHT;

    for (const quality of TIKTOK_PHOTO_JPEG_QUALITIES) {
      let pipeline = sharp(params.bytes, { animated: false }).rotate().resize({
        width: targetWidth,
        height: targetHeight,
        fit: "inside",
        withoutEnlargement: true,
      });

      if (shouldFlatten) {
        pipeline = pipeline.flatten({ background: "#ffffff" });
      }

      const normalizedBytes = await pipeline
        .jpeg({
          quality,
          mozjpeg: true,
        })
        .toBuffer();

      if (normalizedBytes.byteLength <= TIKTOK_PHOTO_MAX_BYTES) {
        return {
          bytes: normalizedBytes,
          mimeType: "image/jpeg",
          normalized: true,
        };
      }
    }
  }

  throw new Error("tiktok_photo_normalization_failed");
}

export async function normalizeWorkspaceLogo(
  params: WorkspaceLogoNormalizationInput,
): Promise<WorkspaceLogoNormalizationResult> {
  try {
    const normalizedBytes = await sharp(params.bytes, { animated: false })
      .rotate()
      .resize({
        width: WORKSPACE_LOGO_SIZE,
        height: WORKSPACE_LOGO_SIZE,
        fit: "cover",
        position: "centre",
      })
      .webp({
        quality: 92,
        alphaQuality: 100,
      })
      .toBuffer();

    return {
      bytes: normalizedBytes,
      mimeType: "image/webp",
      normalized: true,
    };
  } catch {
    throw new Error("workspace_logo_normalization_failed");
  }
}
