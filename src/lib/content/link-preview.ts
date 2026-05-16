export type SafeLinkPreview = {
  url: string;
  domain: string;
  additionalCount: number;
};

const EXPLICIT_HTTP_URL_PATTERN = /https?:\/\/[^\s<>"']+/gi;
const TRAILING_SENTENCE_PUNCTUATION_PATTERN = /[.,!?;:)\]}]+$/;

function trimTrailingSentencePunctuation(value: string) {
  return value.replace(TRAILING_SENTENCE_PUNCTUATION_PATTERN, "");
}

function normalizeDetectedUrl(value: string) {
  const trimmed = trimTrailingSentencePunctuation(value);

  try {
    const parsed = new URL(trimmed);

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }

    return {
      url: parsed.toString(),
      domain: parsed.hostname.replace(/^www\./i, ""),
    };
  } catch {
    return null;
  }
}

export function extractSafeLinkPreview(text: string): SafeLinkPreview | null {
  const matches = text.matchAll(EXPLICIT_HTTP_URL_PATTERN);
  const urls: Array<{ url: string; domain: string }> = [];

  for (const match of matches) {
    const detectedUrl = normalizeDetectedUrl(match[0]);

    if (detectedUrl) {
      urls.push(detectedUrl);
    }
  }

  const firstUrl = urls[0];

  if (!firstUrl) {
    return null;
  }

  return {
    ...firstUrl,
    additionalCount: Math.max(0, urls.length - 1),
  };
}
