import assert from "node:assert/strict";
import test from "node:test";

import nextConfig, { getAllowedDevOriginsFromUrls, SERVER_ACTION_BODY_SIZE_LIMIT } from "./next.config";

test("uses bare hostnames for allowed dev origins and keeps loopback aliases open", () => {
  const allowedOrigins = getAllowedDevOriginsFromUrls([
    "http://127.0.0.1:3000",
    "https://7a54-162-216-145-120.ngrok-free.app",
  ]);

  assert.deepEqual(new Set(allowedOrigins), new Set(["127.0.0.1", "localhost", "7a54-162-216-145-120.ngrok-free.app"]));
});

test("ignores malformed configured URLs", () => {
  const allowedOrigins = getAllowedDevOriginsFromUrls([
    "not a url",
    undefined,
    "http://localhost:3000",
  ]);

  assert.deepEqual(new Set(allowedOrigins), new Set(["localhost", "127.0.0.1"]));
});

test("raises the server action body size limit for media uploads", () => {
  assert.equal(nextConfig.experimental?.serverActions?.bodySizeLimit, SERVER_ACTION_BODY_SIZE_LIMIT);
  assert.equal(SERVER_ACTION_BODY_SIZE_LIMIT, "64mb");
});
