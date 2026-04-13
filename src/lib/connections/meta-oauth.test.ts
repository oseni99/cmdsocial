import assert from "node:assert/strict";
import test from "node:test";

import {
  createMetaAuthorizationRequest,
  createMetaStateToken,
  getMetaCallbackUrl,
  getMetaConnectStartUrl,
  META_FACEBOOK_OAUTH_SCOPES,
  META_OAUTH_SCOPES,
  readMetaStateToken,
  validateMetaStateToken,
} from "./meta-oauth";

const ORIGINAL_ENV = {
  APP_URL: process.env.APP_URL,
  META_APP_URL: process.env.META_APP_URL,
  META_APP_ID: process.env.META_APP_ID,
  META_APP_SECRET: process.env.META_APP_SECRET,
};

function restoreEnv() {
  process.env.APP_URL = ORIGINAL_ENV.APP_URL;
  process.env.META_APP_URL = ORIGINAL_ENV.META_APP_URL;
  process.env.META_APP_ID = ORIGINAL_ENV.META_APP_ID;
  process.env.META_APP_SECRET = ORIGINAL_ENV.META_APP_SECRET;
}

test.afterEach(() => {
  restoreEnv();
});

test("starts Meta auth on the primary app host while keeping the callback on the Meta HTTPS host", () => {
  process.env.APP_URL = "http://127.0.0.1:3000";
  process.env.META_APP_URL = "https://example.ngrok-free.app";

  assert.equal(getMetaConnectStartUrl(), "http://127.0.0.1:3000/api/auth/meta/start");
  assert.equal(
    getMetaConnectStartUrl("facebook"),
    "http://127.0.0.1:3000/api/auth/meta/start?scope=facebook",
  );
  assert.equal(
    getMetaCallbackUrl("http://127.0.0.1:3000/api/auth/meta/start"),
    "https://example.ngrok-free.app/api/auth/meta/callback",
  );
});

test("creates a signed Meta state token that validates while fresh and fails after expiry", () => {
  process.env.META_APP_SECRET = "meta-secret";

  const issuedAt = new Date("2026-03-25T20:00:00.000Z");
  const state = createMetaStateToken("facebook", issuedAt);

  assert.equal(validateMetaStateToken(state, new Date("2026-03-25T20:09:59.000Z")), true);
  assert.equal(validateMetaStateToken(state, new Date("2026-03-25T20:10:01.000Z")), false);
  assert.equal(readMetaStateToken(state, new Date("2026-03-25T20:09:59.000Z"))?.scopeSet, "facebook");
});

test("uses the signed Meta state token inside the authorization request", () => {
  process.env.APP_URL = "http://127.0.0.1:3000";
  process.env.META_APP_URL = "https://example.ngrok-free.app";
  process.env.META_APP_ID = "meta-app-id";
  process.env.META_APP_SECRET = "meta-secret";

  const authorizationRequest = createMetaAuthorizationRequest(
    "http://127.0.0.1:3000/api/auth/meta/start",
  );
  const authorizeUrl = new URL(authorizationRequest.authorizeUrl);
  const returnedState = authorizeUrl.searchParams.get("state");
  const returnedScope = authorizeUrl.searchParams.get("scope");

  assert.ok(returnedState);
  assert.equal(validateMetaStateToken(returnedState ?? ""), true);
  assert.equal(returnedScope, META_OAUTH_SCOPES.join(","));
  assert.ok(returnedScope?.includes("pages_show_list"));
  assert.ok(returnedScope?.includes("pages_manage_posts"));
  assert.ok(returnedScope?.includes("pages_read_engagement"));
  assert.ok(returnedScope?.includes("instagram_basic"));
  assert.ok(returnedScope?.includes("instagram_content_publish"));
  assert.equal(
    authorizeUrl.searchParams.get("redirect_uri"),
    "https://example.ngrok-free.app/api/auth/meta/callback",
  );
});

test("can build a Facebook-only Meta authorization request without Instagram scopes", () => {
  process.env.APP_URL = "http://127.0.0.1:3000";
  process.env.META_APP_URL = "https://example.ngrok-free.app";
  process.env.META_APP_ID = "meta-app-id";
  process.env.META_APP_SECRET = "meta-secret";

  const authorizationRequest = createMetaAuthorizationRequest(
    "http://127.0.0.1:3000/api/auth/meta/start?scope=facebook",
    "facebook",
  );
  const authorizeUrl = new URL(authorizationRequest.authorizeUrl);
  const returnedState = authorizeUrl.searchParams.get("state");
  const returnedScope = authorizeUrl.searchParams.get("scope");

  assert.ok(returnedState);
  assert.equal(readMetaStateToken(returnedState ?? "")?.scopeSet, "facebook");
  assert.equal(returnedScope, META_FACEBOOK_OAUTH_SCOPES.join(","));
  assert.ok(returnedScope?.includes("pages_show_list"));
  assert.ok(returnedScope?.includes("pages_manage_posts"));
  assert.ok(returnedScope?.includes("pages_manage_metadata"));
  assert.ok(returnedScope?.includes("pages_read_engagement"));
  assert.ok(!returnedScope?.includes("instagram_basic"));
  assert.ok(!returnedScope?.includes("instagram_content_publish"));
});
