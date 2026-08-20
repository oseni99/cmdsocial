export type YouTubePrivacyStatus = "private" | "unlisted" | "public";
export type VariantReviewState = "draft" | "ready_for_review" | "changes_requested" | "approved";
export type YouTubePlaylistSelection = {
  connectedAccountId: number;
  playlistId: string;
};

export type VariantSettings = {
  reviewState?: VariantReviewState;
  tiktokPhotoAutoAddMusic?: boolean;
  tiktokPrivacyLevel?: string;
  tiktokCommentsEnabled?: boolean;
  youtubePrivacyStatus?: YouTubePrivacyStatus;
  youtubePlaylistSelection?: YouTubePlaylistSelection;
};

export function normalizeVariantSettings(
  settings: Record<string, unknown> | VariantSettings | null | undefined,
): VariantSettings {
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
    return {};
  }

  const normalized: VariantSettings = {};

  if (
    settings.reviewState === "draft"
    || settings.reviewState === "ready_for_review"
    || settings.reviewState === "changes_requested"
    || settings.reviewState === "approved"
  ) {
    normalized.reviewState = settings.reviewState;
  }

  if (typeof settings.tiktokPhotoAutoAddMusic === "boolean") {
    normalized.tiktokPhotoAutoAddMusic = settings.tiktokPhotoAutoAddMusic;
  }

  if (
    typeof settings.tiktokPrivacyLevel === "string"
    && settings.tiktokPrivacyLevel.trim().length > 0
  ) {
    normalized.tiktokPrivacyLevel = settings.tiktokPrivacyLevel.trim();
  }

  if (typeof settings.tiktokCommentsEnabled === "boolean") {
    normalized.tiktokCommentsEnabled = settings.tiktokCommentsEnabled;
  }

  if (
    settings.youtubePrivacyStatus === "private"
    || settings.youtubePrivacyStatus === "unlisted"
    || settings.youtubePrivacyStatus === "public"
  ) {
    normalized.youtubePrivacyStatus = settings.youtubePrivacyStatus;
  }

  const playlistSelection = settings.youtubePlaylistSelection as
    | Record<string, unknown>
    | undefined;

  if (
    playlistSelection
    && typeof playlistSelection === "object"
    && !Array.isArray(playlistSelection)
    && typeof playlistSelection.connectedAccountId === "number"
    && Number.isInteger(playlistSelection.connectedAccountId)
    && playlistSelection.connectedAccountId > 0
    && typeof playlistSelection.playlistId === "string"
    && playlistSelection.playlistId.trim().length > 0
  ) {
    normalized.youtubePlaylistSelection = {
      connectedAccountId: playlistSelection.connectedAccountId,
      playlistId: playlistSelection.playlistId.trim(),
    };
  }

  return normalized;
}

export function isTikTokPhotoAutoAddMusicEnabled(
  settings: Record<string, unknown> | VariantSettings | null | undefined,
) {
  return normalizeVariantSettings(settings).tiktokPhotoAutoAddMusic !== false;
}

export function getVariantReviewState(
  settings: Record<string, unknown> | VariantSettings | null | undefined,
): VariantReviewState {
  return normalizeVariantSettings(settings).reviewState ?? "draft";
}

export function getYouTubePrivacyStatus(
  settings: Record<string, unknown> | VariantSettings | null | undefined,
): YouTubePrivacyStatus {
  return normalizeVariantSettings(settings).youtubePrivacyStatus ?? "private";
}

export function getTikTokPrivacyLevel(
  settings: Record<string, unknown> | VariantSettings | null | undefined,
): string | null {
  return normalizeVariantSettings(settings).tiktokPrivacyLevel ?? null;
}

export function getTikTokCommentsEnabled(
  settings: Record<string, unknown> | VariantSettings | null | undefined,
): boolean | null {
  return normalizeVariantSettings(settings).tiktokCommentsEnabled ?? null;
}

export function getYouTubePlaylistSelection(
  settings: Record<string, unknown> | VariantSettings | null | undefined,
): YouTubePlaylistSelection | null {
  return normalizeVariantSettings(settings).youtubePlaylistSelection ?? null;
}
