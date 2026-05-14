import assert from "node:assert/strict";
import test from "node:test";

import {
  getRetryDelayMs,
  isRateLimitedRetryCode,
} from "./publication-lifecycle";

// ---------------------------------------------------------------------------
// Retry delay tests
// ---------------------------------------------------------------------------

test("first retry delay is 5 minutes", () => {
  assert.equal(getRetryDelayMs(0), 5 * 60 * 1000);
});

test("second retry delay is 15 minutes", () => {
  assert.equal(getRetryDelayMs(1), 15 * 60 * 1000);
});

test("third retry delay is 60 minutes", () => {
  assert.equal(getRetryDelayMs(2), 60 * 60 * 1000);
});

test("retry index beyond max clamps to last delay", () => {
  assert.equal(getRetryDelayMs(5), 60 * 60 * 1000);
});

test("rate-limited first retry delay is 15 minutes", () => {
  assert.equal(getRetryDelayMs(0, "twitter_rate_limited"), 15 * 60 * 1000);
});

test("rate-limited second retry delay is 30 minutes", () => {
  assert.equal(getRetryDelayMs(1, "twitter_rate_limited"), 30 * 60 * 1000);
});

test("rate-limited third retry delay is 60 minutes", () => {
  assert.equal(getRetryDelayMs(2, "twitter_rate_limited"), 60 * 60 * 1000);
});

// ---------------------------------------------------------------------------
// Rate limit detection tests
// ---------------------------------------------------------------------------

test("detects code ending in _rate_limited", () => {
  assert.equal(isRateLimitedRetryCode("instagram_rate_limited"), true);
});

test("does not detect code without _rate_limited suffix", () => {
  assert.equal(isRateLimitedRetryCode("temporary_platform_error"), false);
});

test("null code is not rate-limited", () => {
  assert.equal(isRateLimitedRetryCode(null), false);
});

test("undefined code is not rate-limited", () => {
  assert.equal(isRateLimitedRetryCode(undefined), false);
});
