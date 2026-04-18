import assert from "node:assert/strict";
import test from "node:test";

import {
  createYouTubeAuthorizationRequest,
  createYouTubeStateToken,
  getYouTubeCallbackUrl,
  getYouTubeConnectionsReturnUrl,
  getYouTubeConnectStartUrl,
  validateYouTubeStateToken,
  YOUTUBE_OAUTH_SCOPES,
} from "./youtube-oauth";

const ORIGINAL_ENV = {
  APP_URL: process.env.APP_URL,
  YOUTUBE_APP_URL: process.env.YOUTUBE_APP_URL,
  YOUTUBE_CLIENT_ID: process.env.YOUTUBE_CLIENT_ID,
  YOUTUBE_CLIENT_SECRET: process.env.YOUTUBE_CLIENT_SECRET,
};

function restoreEnv() {
  process.env.APP_URL = ORIGINAL_ENV.APP_URL;
  process.env.YOUTUBE_APP_URL = ORIGINAL_ENV.YOUTUBE_APP_URL;
  process.env.YOUTUBE_CLIENT_ID = ORIGINAL_ENV.YOUTUBE_CLIENT_ID;
  process.env.YOUTUBE_CLIENT_SECRET = ORIGINAL_ENV.YOUTUBE_CLIENT_SECRET;
}

test.afterEach(() => {
  restoreEnv();
});

test("starts YouTube auth on the primary app host while keeping the callback on the public YouTube app host", () => {
  process.env.APP_URL = "http://127.0.0.1:3000";
  process.env.YOUTUBE_APP_URL = "https://example.ngrok-free.app";

  assert.equal(getYouTubeConnectStartUrl(), "http://127.0.0.1:3000/api/auth/youtube/start");
  assert.equal(getYouTubeConnectionsReturnUrl(), "http://127.0.0.1:3000/connections");
  assert.equal(
    getYouTubeCallbackUrl("http://127.0.0.1:3000/api/auth/youtube/start"),
    "https://example.ngrok-free.app/api/auth/youtube/callback",
  );
});

test("creates a signed YouTube state token that validates while fresh and fails after expiry", () => {
  process.env.YOUTUBE_CLIENT_SECRET = "youtube-client-secret";

  const issuedAt = new Date("2026-04-17T12:00:00.000Z");
  const state = createYouTubeStateToken(issuedAt);

  assert.equal(validateYouTubeStateToken(state, new Date("2026-04-17T12:09:59.000Z")), true);
  assert.equal(validateYouTubeStateToken(state, new Date("2026-04-17T12:10:01.000Z")), false);
});

test("creates a YouTube authorization request with offline access and upload scopes", () => {
  process.env.APP_URL = "http://127.0.0.1:3000";
  process.env.YOUTUBE_APP_URL = "https://example.ngrok-free.app";
  process.env.YOUTUBE_CLIENT_ID = "youtube-client-id";
  process.env.YOUTUBE_CLIENT_SECRET = "youtube-client-secret";

  const authorizationRequest = createYouTubeAuthorizationRequest(
    "http://127.0.0.1:3000/api/auth/youtube/start",
  );
  const authorizeUrl = new URL(authorizationRequest.authorizeUrl);
  const returnedScope = authorizeUrl.searchParams.get("scope");
  const returnedState = authorizeUrl.searchParams.get("state");

  assert.ok(returnedState);
  assert.equal(validateYouTubeStateToken(returnedState ?? ""), true);
  assert.equal(returnedScope, YOUTUBE_OAUTH_SCOPES.join(" "));
  assert.match(returnedScope ?? "", /youtube\.force-ssl/);
  assert.equal(authorizeUrl.searchParams.get("access_type"), "offline");
  assert.equal(authorizeUrl.searchParams.get("include_granted_scopes"), "true");
  assert.equal(authorizeUrl.searchParams.get("prompt"), "consent");
  assert.equal(
    authorizeUrl.searchParams.get("redirect_uri"),
    "https://example.ngrok-free.app/api/auth/youtube/callback",
  );
});
