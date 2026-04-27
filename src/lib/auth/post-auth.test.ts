import assert from "node:assert/strict";
import test from "node:test";

import {
  createAuthHandoffToken,
  createPostAuthRedirectUrl,
  getPostAuthCompletionPath,
  readAuthHandoffToken,
  shouldReplaceSessionWithAuthHandoff,
} from "./post-auth";

const ORIGINAL_ENV = {
  APP_URL: process.env.APP_URL,
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
  YOUTUBE_CLIENT_SECRET: process.env.YOUTUBE_CLIENT_SECRET,
};

test.beforeEach(() => {
  process.env.APP_URL = "http://127.0.0.1:3000";
  process.env.GOOGLE_CLIENT_SECRET = "google-secret";
  delete process.env.YOUTUBE_CLIENT_SECRET;
});

test.after(() => {
  process.env.APP_URL = ORIGINAL_ENV.APP_URL;
  process.env.GOOGLE_CLIENT_SECRET = ORIGINAL_ENV.GOOGLE_CLIENT_SECRET;
  process.env.YOUTUBE_CLIENT_SECRET = ORIGINAL_ENV.YOUTUBE_CLIENT_SECRET;
});

test("post-auth completion uses the default content target when no redirect is provided", () => {
  assert.equal(getPostAuthCompletionPath(), "/api/auth/complete");
});

test("post-auth completion preserves safe in-app redirect targets", () => {
  assert.equal(
    getPostAuthCompletionPath("/connections"),
    "/api/auth/complete?redirectTo=%2Fconnections",
  );
});

test("post-auth completion rejects unsafe external redirect targets", () => {
  assert.equal(getPostAuthCompletionPath("https://evil.test"), "/api/auth/complete");
});

test("auth handoff tokens preserve the user id and redirect target when valid", () => {
  const now = new Date("2026-04-21T12:00:00.000Z");
  const token = createAuthHandoffToken({
    userId: 42,
    redirectTo: "/connections",
    now,
  });

  assert.deepEqual(readAuthHandoffToken(token, new Date("2026-04-21T12:03:00.000Z")), {
    userId: 42,
    redirectTo: "/connections",
  });
});

test("auth handoff tokens expire after a short window", () => {
  const now = new Date("2026-04-21T12:00:00.000Z");
  const token = createAuthHandoffToken({
    userId: 42,
    redirectTo: "/connections",
    now,
  });

  assert.equal(readAuthHandoffToken(token, new Date("2026-04-21T12:06:00.000Z")), null);
});

test("cross-host post-auth redirects include a signed handoff token", () => {
  const redirectUrl = createPostAuthRedirectUrl({
    userId: 42,
    redirectTo: "/connections",
    requestUrl: "https://34ce-162-216-145-120.ngrok-free.app/api/auth/google/callback?code=abc",
  });

  assert.equal(redirectUrl.origin, "http://127.0.0.1:3000");
  assert.equal(redirectUrl.pathname, "/api/auth/complete");
  assert.equal(redirectUrl.searchParams.get("redirectTo"), null);

  const handoff = redirectUrl.searchParams.get("handoff");
  assert.equal(typeof handoff, "string");
  assert.equal(Boolean(handoff), true);
});

test("auth handoff replaces the session when no current user is present", () => {
  assert.equal(
    shouldReplaceSessionWithAuthHandoff({
      currentUserId: null,
      handoffUserId: 42,
    }),
    true,
  );
});

test("auth handoff replaces the session when a different user is already signed in", () => {
  assert.equal(
    shouldReplaceSessionWithAuthHandoff({
      currentUserId: 7,
      handoffUserId: 42,
    }),
    true,
  );
});

test("auth handoff does not replace the session when it already matches the same user", () => {
  assert.equal(
    shouldReplaceSessionWithAuthHandoff({
      currentUserId: 42,
      handoffUserId: 42,
    }),
    false,
  );
});
