import assert from "node:assert/strict";
import test from "node:test";

import {
  createInstagramAuthorizationRequest,
  createInstagramStateToken,
  getDisplayedInstagramCallbackUrl,
  INSTAGRAM_OAUTH_SCOPES,
  validateInstagramStateToken,
} from "./instagram-oauth";

const ORIGINAL_ENV = {
  APP_URL: process.env.APP_URL,
  INSTAGRAM_APP_ID: process.env.INSTAGRAM_APP_ID,
  INSTAGRAM_APP_SECRET: process.env.INSTAGRAM_APP_SECRET,
  INSTAGRAM_APP_URL: process.env.INSTAGRAM_APP_URL,
};

function restoreEnv() {
  process.env.APP_URL = ORIGINAL_ENV.APP_URL;
  process.env.INSTAGRAM_APP_ID = ORIGINAL_ENV.INSTAGRAM_APP_ID;
  process.env.INSTAGRAM_APP_SECRET = ORIGINAL_ENV.INSTAGRAM_APP_SECRET;
  process.env.INSTAGRAM_APP_URL = ORIGINAL_ENV.INSTAGRAM_APP_URL;
}

test.afterEach(() => {
  restoreEnv();
});

test("uses the configured Instagram callback host for direct Instagram login", () => {
  process.env.APP_URL = "http://127.0.0.1:3000";
  process.env.INSTAGRAM_APP_URL = "https://example.ngrok-free.app";

  assert.equal(
    getDisplayedInstagramCallbackUrl(),
    "https://example.ngrok-free.app/api/auth/instagram/callback",
  );
});

test("uses the current Instagram business-login authorize params", () => {
  process.env.APP_URL = "http://127.0.0.1:3000";
  process.env.INSTAGRAM_APP_URL = "https://example.ngrok-free.app";
  process.env.INSTAGRAM_APP_ID = "instagram-app-id";
  process.env.INSTAGRAM_APP_SECRET = "instagram-app-secret";

  const issuedAt = new Date("2026-04-05T23:00:00.000Z");
  const state = createInstagramStateToken(issuedAt);
  const authorizationRequest = createInstagramAuthorizationRequest(
    "http://127.0.0.1:3000/api/auth/instagram/start",
  );
  const authorizeUrl = new URL(authorizationRequest.authorizeUrl);
  const returnedState = authorizeUrl.searchParams.get("state");

  assert.equal(authorizeUrl.origin, "https://www.instagram.com");
  assert.equal(authorizeUrl.pathname, "/oauth/authorize");
  assert.equal(authorizeUrl.searchParams.get("client_id"), "instagram-app-id");
  assert.equal(
    authorizeUrl.searchParams.get("redirect_uri"),
    "https://example.ngrok-free.app/api/auth/instagram/callback",
  );
  assert.equal(authorizeUrl.searchParams.get("response_type"), "code");
  assert.equal(authorizeUrl.searchParams.get("scope"), INSTAGRAM_OAUTH_SCOPES.join(","));
  assert.equal(authorizeUrl.searchParams.get("force_reauth"), "true");
  assert.equal(authorizeUrl.searchParams.get("enable_fb_login"), null);
  assert.ok(returnedState);
  assert.equal(validateInstagramStateToken(state, new Date("2026-04-05T23:09:59.000Z")), true);
  assert.equal(validateInstagramStateToken(returnedState ?? ""), true);
});
