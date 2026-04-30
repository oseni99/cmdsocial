import { isValidEmail, normalizeEmail } from "@/lib/auth/user-provisioning";

const CONNECTED_ACCOUNT_LABEL_MAX_LENGTH = 255;
const CONTENT_TITLE_MAX_LENGTH = 255;
const DISPLAY_NAME_MAX_LENGTH = 255;
const CONTENT_STAGES = ["idea", "draft", "ready"] as const;
const VARIANT_STATUSES = ["draft", "ready", "invalid"] as const;
const AUTH_FORM_SOURCES = ["login", "signup"] as const;
const WORKSPACE_MEMBER_ROLES = ["member", "owner", "viewer"] as const;
const TIKTOK_PHOTO_MUSIC_MODES = ["recommended", "none"] as const;
const YOUTUBE_PRIVACY_STATUSES = ["public", "unlisted", "private"] as const;
const VARIANT_MEDIA_MODES = ["inherit", "none", "custom"] as const;
const REORDER_DIRECTIONS = ["up", "down"] as const;
const ARCHIVE_STATES = ["archive", "restore"] as const;
const CONTENT_LIST_STATUSES = ["draft", "ready", "archived"] as const;
const IDEA_LIST_STATUSES = ["active", "archived"] as const;

export type ValidContentStage = (typeof CONTENT_STAGES)[number];
export type ValidVariantStatus = (typeof VARIANT_STATUSES)[number];
export type ValidAuthFormSource = (typeof AUTH_FORM_SOURCES)[number];
export type ValidWorkspaceMemberRole = (typeof WORKSPACE_MEMBER_ROLES)[number];
export type ValidTikTokPhotoMusicMode = (typeof TIKTOK_PHOTO_MUSIC_MODES)[number];
export type ValidYouTubePrivacyStatus = (typeof YOUTUBE_PRIVACY_STATUSES)[number];
export type ValidVariantMediaMode = (typeof VARIANT_MEDIA_MODES)[number];
export type ValidReorderDirection = (typeof REORDER_DIRECTIONS)[number];
export type ValidArchiveState = (typeof ARCHIVE_STATES)[number];
export type ValidContentListStatus = (typeof CONTENT_LIST_STATUSES)[number];
export type ValidIdeaListStatus = (typeof IDEA_LIST_STATUSES)[number];

export function isValidWorkspaceTeammateEmail(value: string) {
  return isValidEmail(normalizeEmail(value));
}

export function isValidConnectedAccountLabel(value: string) {
  const trimmedValue = value.trim();
  return trimmedValue.length > 0 && trimmedValue.length <= CONNECTED_ACCOUNT_LABEL_MAX_LENGTH;
}

export function isValidOptionalContentTitle(value: string) {
  const trimmedValue = value.trim();
  return trimmedValue.length <= CONTENT_TITLE_MAX_LENGTH;
}

export function isValidOptionalDisplayName(value: string) {
  const trimmedValue = value.trim();
  return trimmedValue.length <= DISPLAY_NAME_MAX_LENGTH;
}

export function normalizeOptionalDisplayNameForStorage(value: string | null | undefined) {
  const trimmedValue = value?.trim() ?? "";

  if (!trimmedValue) {
    return null;
  }

  return trimmedValue.slice(0, DISPLAY_NAME_MAX_LENGTH);
}

export function parseContentStage(value: string): ValidContentStage | null {
  return CONTENT_STAGES.includes(value as ValidContentStage)
    ? (value as ValidContentStage)
    : null;
}

export function parseVariantStatus(value: string): ValidVariantStatus | null {
  return VARIANT_STATUSES.includes(value as ValidVariantStatus)
    ? (value as ValidVariantStatus)
    : null;
}

export function parseAuthFormSource(value: string): ValidAuthFormSource {
  return value === "signup" ? "signup" : "login";
}

export function parseWorkspaceMemberRole(value: string): ValidWorkspaceMemberRole {
  return WORKSPACE_MEMBER_ROLES.includes(value as ValidWorkspaceMemberRole)
    ? (value as ValidWorkspaceMemberRole)
    : "member";
}

export function parseTikTokPhotoMusicMode(value: string): ValidTikTokPhotoMusicMode {
  return value === "none" ? "none" : "recommended";
}

export function parseYouTubePrivacyStatus(value: string): ValidYouTubePrivacyStatus {
  return value === "public" || value === "unlisted" ? value : "private";
}

export function parseVariantMediaMode(value: string): ValidVariantMediaMode | null {
  return VARIANT_MEDIA_MODES.includes(value as ValidVariantMediaMode)
    ? (value as ValidVariantMediaMode)
    : null;
}

export function parseReorderDirection(value: string): ValidReorderDirection | null {
  return REORDER_DIRECTIONS.includes(value as ValidReorderDirection)
    ? (value as ValidReorderDirection)
    : null;
}

export function parseArchiveState(value: string): ValidArchiveState | null {
  return ARCHIVE_STATES.includes(value as ValidArchiveState)
    ? (value as ValidArchiveState)
    : null;
}

export function parseContentListStatus(value: string): ValidContentListStatus | null {
  return CONTENT_LIST_STATUSES.includes(value as ValidContentListStatus)
    ? (value as ValidContentListStatus)
    : null;
}

export function parseIdeaListStatus(value: string): ValidIdeaListStatus | null {
  return IDEA_LIST_STATUSES.includes(value as ValidIdeaListStatus)
    ? (value as ValidIdeaListStatus)
    : null;
}

export function parsePositiveInteger(value: string): number | null {
  const trimmedValue = value.trim();

  if (!trimmedValue) {
    return null;
  }

  const parsedValue = Number(trimmedValue);

  return Number.isInteger(parsedValue) && parsedValue > 0 ? parsedValue : null;
}
