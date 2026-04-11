const MAX_FEEDBACK_FILENAME_LENGTH = 64;

export function formatMediaFeedbackFilename(
  filename: string | null | undefined,
  fallback: string,
  maxLength = MAX_FEEDBACK_FILENAME_LENGTH,
) {
  const normalized = filename?.trim();

  if (!normalized) {
    return fallback;
  }

  if (normalized.length <= maxLength) {
    return normalized;
  }

  const extensionIndex = normalized.lastIndexOf(".");
  const hasExtension =
    extensionIndex > 0 && extensionIndex < normalized.length - 1 && normalized.length - extensionIndex <= 12;

  if (!hasExtension || maxLength <= 7) {
    return `${normalized.slice(0, Math.max(1, maxLength - 3))}...`;
  }

  const extension = normalized.slice(extensionIndex);
  const baseName = normalized.slice(0, extensionIndex);
  const visibleBaseLength = Math.max(1, maxLength - extension.length - 3);
  const normalizedExtension = extension.startsWith(".") ? extension.slice(1) : extension;

  return `${baseName.slice(0, visibleBaseLength)}...${normalizedExtension}`;
}
