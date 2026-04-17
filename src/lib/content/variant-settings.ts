export type VariantSettings = {
  tiktokPhotoAutoAddMusic?: boolean;
};

export function normalizeVariantSettings(
  settings: Record<string, unknown> | VariantSettings | null | undefined,
): VariantSettings {
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
    return {};
  }

  const normalized: VariantSettings = {};

  if (typeof settings.tiktokPhotoAutoAddMusic === "boolean") {
    normalized.tiktokPhotoAutoAddMusic = settings.tiktokPhotoAutoAddMusic;
  }

  return normalized;
}

export function isTikTokPhotoAutoAddMusicEnabled(
  settings: Record<string, unknown> | VariantSettings | null | undefined,
) {
  return normalizeVariantSettings(settings).tiktokPhotoAutoAddMusic !== false;
}
