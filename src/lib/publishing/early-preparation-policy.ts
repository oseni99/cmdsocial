const MEDIA_PREPARATION_LEAD_MS = 5 * 60 * 1000;

const EARLY_PREPARATION_PLATFORMS = new Set([
  "instagram",
  "threads",
  "facebook",
]);

export type EarlyPreparationInput = {
  scheduledFor: Date;
  preparedAt: Date | null;
  platform: string;
  hasVideo: boolean;
  now?: Date;
};

export function getPreparationLeadMs() {
  return MEDIA_PREPARATION_LEAD_MS;
}

export function getPreparationLeadThreshold(now?: Date): Date {
  const reference = now ?? new Date();
  return new Date(reference.getTime() + MEDIA_PREPARATION_LEAD_MS);
}

export function isEligibleForEarlyPreparation(
  input: EarlyPreparationInput,
): boolean {
  const now = input.now ?? new Date();
  const leadThreshold = getPreparationLeadThreshold(now);

  if (input.preparedAt !== null) {
    return false;
  }

  if (!EARLY_PREPARATION_PLATFORMS.has(input.platform)) {
    return false;
  }

  if (!input.hasVideo) {
    return false;
  }

  if (input.scheduledFor <= now) {
    return false;
  }

  if (input.scheduledFor > leadThreshold) {
    return false;
  }

  return true;
}
