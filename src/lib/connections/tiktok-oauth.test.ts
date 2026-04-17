import assert from "node:assert/strict";
import test from "node:test";

import {
  createTikTokAuthorizationRequest,
  createTikTokStateToken,
  getTikTokCallbackUrl,
  getTikTokConnectStartUrl,
  readTikTokStateToken,
  validateTikTokStateToken,
} from "./tiktok-oauth";

const ORIGINAL_ENV = {
  APP_URL: process.env.APP_URL,
  TIKTOK_APP_URL: process.env.TIKTOK_APP_URL,
  TIKTOK_CLIENT_KEY: process.env.TIKTOK_CLIENT_KEY,
  TIKTOK_CLIENT_SECRET: process.env.TIKTOK_CLIENT_SECRET,
};

function restoreEnv() {
  process.env.APP_URL = ORIGINAL_ENV.APP_URL;
  process.env.TIKTOK_APP_URL = ORIGINAL_ENV.TIKTOK_APP_URL;
  process.env.TIKTOK_CLIENT_KEY = ORIGINAL_ENV.TIKTOK_CLIENT_KEY;
  process.env.TIKTOK_CLIENT_SECRET = ORIGINAL_ENV.TIKTOK_CLIENT_SECRET;
}

test.afterEach(() => {
  restoreEnv();
});

test("starts TikTok auth on the primary app host while keeping the callback on the TikTok HTTPS host", () => {
  process.env.APP_URL = "http://127.0.0.1:3000";
  process.env.TIKTOK_APP_URL = "https://example.ngrok-free.app";

  assert.equal(getTikTokConnectStartUrl(), "http://127.0.0.1:3000/api/auth/tiktok/start");
  assert.equal(
    getTikTokCallbackUrl("http://127.0.0.1:3000/api/auth/tiktok/start"),
    "https://example.ngrok-free.app/api/auth/tiktok/callback",
  );
});

test("creates a signed TikTok state token that validates while fresh and preserves the PKCE verifier", () => {
  process.env.TIKTOK_CLIENT_SECRET = "tiktok-secret";

  const issuedAt = new Date("2026-04-13T03:00:00.000Z");
  const state = createTikTokStateToken("pkce-verifier", issuedAt);

  assert.equal(validateTikTokStateToken(state, new Date("2026-04-13T03:09:59.000Z")), true);
  assert.equal(validateTikTokStateToken(state, new Date("2026-04-13T03:10:01.000Z")), false);
  assert.equal(readTikTokStateToken(state, new Date("2026-04-13T03:09:59.000Z"))?.codeVerifier, "pkce-verifier");
});

test("uses PKCE and the signed state token inside the TikTok authorization request", () => {
  process.env.APP_URL = "http://127.0.0.1:3000";
  process.env.TIKTOK_APP_URL = "https://example.ngrok-free.app";
  process.env.TIKTOK_CLIENT_KEY = "tiktok-client-key";
  process.env.TIKTOK_CLIENT_SECRET = "tiktok-secret";

  const authorizationRequest = createTikTokAuthorizationRequest(
    "http://127.0.0.1:3000/api/auth/tiktok/start",
  );
  const authorizeUrl = new URL(authorizationRequest.authorizeUrl);
  const returnedState = authorizeUrl.searchParams.get("state");

  assert.ok(returnedState);
  assert.equal(validateTikTokStateToken(returnedState ?? ""), true);
  assert.equal(authorizeUrl.searchParams.get("client_key"), "tiktok-client-key");
  assert.equal(authorizeUrl.searchParams.get("scope"), "user.info.basic,video.publish");
  assert.equal(authorizeUrl.searchParams.get("response_type"), "code");
  assert.equal(authorizeUrl.searchParams.get("code_challenge_method"), "S256");
  assert.ok(authorizeUrl.searchParams.get("code_challenge"));
  assert.equal(
    authorizeUrl.searchParams.get("redirect_uri"),
    "https://example.ngrok-free.app/api/auth/tiktok/callback",
  );
});
