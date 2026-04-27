import assert from "node:assert/strict";
import test from "node:test";

import {
  createGoogleStateToken,
  getGoogleSignInStartUrl,
  normalizeAuthRedirectPath,
  readGoogleStateToken,
} from "./google-oauth";

const ORIGINAL_ENV = {
  APP_URL: process.env.APP_URL,
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
  YOUTUBE_CLIENT_SECRET: process.env.YOUTUBE_CLIENT_SECRET,
};

test.beforeEach(() => {
  process.env.APP_URL = "https://cmdsocial.test";
  process.env.GOOGLE_CLIENT_SECRET = "google-secret";
  delete process.env.YOUTUBE_CLIENT_SECRET;
});

test.after(() => {
  process.env.APP_URL = ORIGINAL_ENV.APP_URL;
  process.env.GOOGLE_CLIENT_SECRET = ORIGINAL_ENV.GOOGLE_CLIENT_SECRET;
  process.env.YOUTUBE_CLIENT_SECRET = ORIGINAL_ENV.YOUTUBE_CLIENT_SECRET;
});

test("normalizeAuthRedirectPath keeps safe local paths", () => {
  assert.equal(normalizeAuthRedirectPath("/workspace"), "/workspace");
  assert.equal(normalizeAuthRedirectPath("https://evil.test"), "/content");
  assert.equal(normalizeAuthRedirectPath("//evil.test"), "/content");
  assert.equal(normalizeAuthRedirectPath(`/${"a".repeat(1200)}`).length, 1024);
});

test("google state tokens keep a redirect target when they validate", () => {
  const now = new Date("2026-04-19T12:00:00.000Z");
  const state = createGoogleStateToken("/publishing", now);

  assert.deepEqual(readGoogleStateToken(state, new Date("2026-04-19T12:05:00.000Z")), {
    redirectTo: "/publishing",
  });
});

test("expired google state tokens are rejected", () => {
  const now = new Date("2026-04-19T12:00:00.000Z");
  const state = createGoogleStateToken("/publishing", now);

  assert.equal(readGoogleStateToken(state, new Date("2026-04-19T12:11:00.000Z")), null);
});

test("google sign-in start url preserves safe redirect targets", () => {
  assert.equal(
    getGoogleSignInStartUrl("/connections"),
    "https://cmdsocial.test/api/auth/google/start?redirectTo=%2Fconnections",
  );
  assert.equal(getGoogleSignInStartUrl("https://evil.test"), "https://cmdsocial.test/api/auth/google/start");
});
