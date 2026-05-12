import {
  getVariantValidationIssues,
  type VariantValidationAttachment,
} from "./variant-validation";

export type ScheduleAllPlatform =
  | "x"
  | "linkedin"
  | "instagram"
  | "facebook"
  | "threads"
  | "tiktok"
  | "youtube";
type VariantStatus = "draft" | "ready" | "invalid";

type ExistingVariantState = {
  body: string;
  status: VariantStatus;
  validationIssues: string[];
  preferredConnectedAccountIds: number[];
};

type ActiveEditorState = {
  body: string;
  validationIssues: string[];
  selectedConnectedAccountIds: number[];
};

export type ScheduleAllPlatformPlan = {
  bodyToUse: string;
  hasVariant: boolean;
  usesBaseContentFallback: boolean;
  ready: boolean;
  validationIssues: string[];
  effectiveConnectedAccountIds: number[];
  accountResolution: "explicit" | "single_available" | "none";
  shouldAutoCreateVariant: boolean;
};

export function getAutoCreatedPlatformVersionStatus(
  validationIssues: string[],
): VariantStatus {
  return validationIssues.length > 0 ? "invalid" : "ready";
}

export function buildScheduleAllPlatformPlan(params: {
  platform: ScheduleAllPlatform;
  isActive: boolean;
  contentBody: string;
  contentAttachmentCount: number;
  contentAttachmentKinds?: Array<"image" | "video">;
  contentAttachments?: VariantValidationAttachment[];
  availableConnectedAccountIds: number[];
  existingVariant?: ExistingVariantState | null;
  activeEditor?: ActiveEditorState | null;
}): ScheduleAllPlatformPlan {
  const existingVariant = params.existingVariant ?? null;
  const activeEditor = params.activeEditor ?? null;
  const hasVariant = existingVariant !== null;
  const usesBaseContentFallback = !params.isActive && !hasVariant;
  const bodyToUse =
    activeEditor?.body ?? existingVariant?.body ?? params.contentBody;
  const validationIssues =
    activeEditor?.validationIssues ??
    existingVariant?.validationIssues ??
    getVariantValidationIssues({
      platform: params.platform,
      body: params.contentBody,
      attachmentCount: params.contentAttachmentCount,
      attachmentKinds: params.contentAttachmentKinds,
      attachmentMetadata: params.contentAttachments,
    });
  const ready = params.isActive
    ? validationIssues.length === 0
    : hasVariant
      ? existingVariant.status === "ready" && validationIssues.length === 0
      : validationIssues.length === 0;
  const explicitConnectedAccountIds = Array.from(
    new Set(
      activeEditor?.selectedConnectedAccountIds ??
        existingVariant?.preferredConnectedAccountIds ??
        [],
    ),
  );
  const availableConnectedAccountIds = Array.from(
    new Set(params.availableConnectedAccountIds),
  );
  const effectiveConnectedAccountIds =
    explicitConnectedAccountIds.length > 0
      ? explicitConnectedAccountIds
      : availableConnectedAccountIds.length === 1
        ? availableConnectedAccountIds
        : [];
  const accountResolution =
    explicitConnectedAccountIds.length > 0
      ? "explicit"
      : availableConnectedAccountIds.length === 1
        ? "single_available"
        : "none";

  return {
    bodyToUse,
    hasVariant,
    usesBaseContentFallback,
    ready,
    validationIssues,
    effectiveConnectedAccountIds,
    accountResolution,
    shouldAutoCreateVariant:
      usesBaseContentFallback &&
      ready &&
      effectiveConnectedAccountIds.length > 0,
  };
}
