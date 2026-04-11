import assert from "node:assert/strict";
import test from "node:test";

import { createXAuthorizationRequest, X_OAUTH_SCOPES } from "./x-oauth";

const ORIGINAL_ENV = {
  APP_URL: process.env.APP_URL,
  X_CLIENT_ID: process.env.X_CLIENT_ID,
  X_CLIENT_SECRET: process.env.X_CLIENT_SECRET,
};

function restoreEnv() {
  process.env.APP_URL = ORIGINAL_ENV.APP_URL;
  process.env.X_CLIENT_ID = ORIGINAL_ENV.X_CLIENT_ID;
  process.env.X_CLIENT_SECRET = ORIGINAL_ENV.X_CLIENT_SECRET;
}

test.afterEach(() => {
  restoreEnv();
});

test("uses media.write in the X authorization request scope", () => {
  process.env.APP_URL = "http://127.0.0.1:3000";
  process.env.X_CLIENT_ID = "x-client-id";
  process.env.X_CLIENT_SECRET = "x-client-secret";

  const authorizationRequest = createXAuthorizationRequest("http://127.0.0.1:3000/api/auth/x/start");
  const authorizeUrl = new URL(authorizationRequest.authorizeUrl);
  const returnedScope = authorizeUrl.searchParams.get("scope");

  assert.equal(returnedScope, X_OAUTH_SCOPES.join(" "));
  assert.ok(returnedScope?.includes("media.write"));
  assert.equal(
    authorizeUrl.searchParams.get("redirect_uri"),
    "http://127.0.0.1:3000/api/auth/x/callback",
  );
});
