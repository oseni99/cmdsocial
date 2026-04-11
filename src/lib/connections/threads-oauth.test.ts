import assert from "node:assert/strict";
import test from "node:test";

import {
  createThreadsAuthorizationRequest,
  createThreadsStateToken,
  getThreadsCallbackUrl,
  getThreadsConnectStartUrl,
  validateThreadsStateToken,
} from "./threads-oauth";

const ORIGINAL_ENV = {
  APP_URL: process.env.APP_URL,
  THREADS_APP_URL: process.env.THREADS_APP_URL,
  THREADS_APP_ID: process.env.THREADS_APP_ID,
  THREADS_APP_SECRET: process.env.THREADS_APP_SECRET,
};

function restoreEnv() {
  process.env.APP_URL = ORIGINAL_ENV.APP_URL;
  process.env.THREADS_APP_URL = ORIGINAL_ENV.THREADS_APP_URL;
  process.env.THREADS_APP_ID = ORIGINAL_ENV.THREADS_APP_ID;
  process.env.THREADS_APP_SECRET = ORIGINAL_ENV.THREADS_APP_SECRET;
}

test.afterEach(() => {
  restoreEnv();
});

test("starts Threads auth on the primary app host while keeping the callback on the Threads HTTPS host", () => {
  process.env.APP_URL = "http://127.0.0.1:3000";
  process.env.THREADS_APP_URL = "https://example.ngrok-free.app";

  assert.equal(getThreadsConnectStartUrl(), "http://127.0.0.1:3000/api/auth/threads/start");
  assert.equal(
    getThreadsCallbackUrl("http://127.0.0.1:3000/api/auth/threads/start"),
    "https://example.ngrok-free.app/api/auth/threads/callback",
  );
});

test("creates a signed Threads state token that validates while fresh and fails after expiry", () => {
  process.env.THREADS_APP_SECRET = "threads-secret";

  const issuedAt = new Date("2026-03-27T20:00:00.000Z");
  const state = createThreadsStateToken(issuedAt);

  assert.equal(validateThreadsStateToken(state, new Date("2026-03-27T20:09:59.000Z")), true);
  assert.equal(validateThreadsStateToken(state, new Date("2026-03-27T20:10:01.000Z")), false);
});

test("uses the signed Threads state token inside the authorization request", () => {
  process.env.APP_URL = "http://127.0.0.1:3000";
  process.env.THREADS_APP_URL = "https://example.ngrok-free.app";
  process.env.THREADS_APP_ID = "threads-app-id";
  process.env.THREADS_APP_SECRET = "threads-secret";

  const authorizationRequest = createThreadsAuthorizationRequest(
    "http://127.0.0.1:3000/api/auth/threads/start",
  );
  const authorizeUrl = new URL(authorizationRequest.authorizeUrl);
  const returnedState = authorizeUrl.searchParams.get("state");

  assert.ok(returnedState);
  assert.equal(validateThreadsStateToken(returnedState ?? ""), true);
  assert.equal(
    authorizeUrl.searchParams.get("scope"),
    "threads_basic,threads_content_publish",
  );
  assert.equal(
    authorizeUrl.searchParams.get("redirect_uri"),
    "https://example.ngrok-free.app/api/auth/threads/callback",
  );
});
