import type { VariantSettings } from "@/lib/content/variant-settings";

export type PublicationPreparationState = Record<string, unknown>;

export type PublicationMediaSnapshot = {
  id: number;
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

export type PublishablePublication = {
  publicationId: number;
  publicationPreparation?: PublicationPreparationState | null;
  preparedAt?: Date | null;
  scheduledFor: Date;
  nextRetryAt: Date | null;
  retryCount: number;
  variantId: number;
  variantTitle: string | null;
  variantBody: string;
  variantStatus: "draft" | "ready" | "invalid";
  variantPlatform: "linkedin" | "x" | "instagram" | "facebook" | "threads" | "tiktok" | "youtube";
  variantSettings?: VariantSettings;
  contentItemTitle: string | null;
  connectedAccountId: number;
  connectedAccountPlatformAccountId: string;
  connectedAccountStatus: "active" | "reconnect_needed" | "disconnected" | "error";
  connectedAccountPlatform: "linkedin" | "x" | "instagram" | "facebook" | "threads" | "tiktok" | "youtube";
  connectedAccountLabel: string;
  connectedAccountHandle: string | null;
  connectedAccountMetadata: Record<string, unknown>;
  authorizationId: number;
  authorizationProvider: "x" | "linkedin" | "instagram" | "meta" | "threads" | "tiktok" | "youtube";
  authorizationStatus: "active" | "expired" | "revoked" | "error";
  accessToken: string | null;
  refreshToken: string | null;
  tokenExpiresAt: Date | null;
  publicationMedia: PublicationMediaSnapshot[];
};

export type PublishResult = {
  externalPostId: string;
  platformResponse: Record<string, unknown> | null;
};

export type PublishPreparationResult = {
  preparationState: PublicationPreparationState;
};

export interface PublishingAdapter {
  publish(publication: PublishablePublication): Promise<PublishResult>;
  canPrepareBeforeScheduledTime?(publication: PublishablePublication): boolean;
  prepare?(publication: PublishablePublication): Promise<PublishPreparationResult>;
  publishPrepared?(publication: PublishablePublication): Promise<PublishResult>;
}

export function isSupportedPublishingPlatform(
  platform: string,
): platform is PublishablePublication["variantPlatform"] {
  return [
    "linkedin",
    "x",
    "instagram",
    "facebook",
    "threads",
    "tiktok",
    "youtube",
  ].includes(platform);
}
