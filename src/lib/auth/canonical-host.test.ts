import assert from "node:assert/strict";
import test from "node:test";

import { getCanonicalAppRedirectUrl } from "./canonical-host";

const ORIGINAL_APP_URL = process.env.APP_URL;

test.afterEach(() => {
  process.env.APP_URL = ORIGINAL_APP_URL;
});

test("redirects localhost requests to the configured 127.0.0.1 app host", () => {
  process.env.APP_URL = "http://127.0.0.1:3000";

  assert.equal(
    getCanonicalAppRedirectUrl("http://localhost:3000/login?redirectTo=%2Fcontent"),
    "http://127.0.0.1:3000/login?redirectTo=%2Fcontent",
  );
});

test("does not redirect when the request is already on the configured host", () => {
  process.env.APP_URL = "http://127.0.0.1:3000";

  assert.equal(
    getCanonicalAppRedirectUrl("http://127.0.0.1:3000/login"),
    null,
  );
});

test("does not redirect non-local hosts", () => {
  process.env.APP_URL = "https://cmdsocial.app";

  assert.equal(
    getCanonicalAppRedirectUrl("https://staging.cmdsocial.app/login"),
    null,
  );
});
