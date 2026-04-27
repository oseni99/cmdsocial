import assert from "node:assert/strict";
import test from "node:test";

import {
  getConnectionPlatformCardCopy,
  getConnectionPlatformStartPath,
} from "./platform-config";

test("returns the empty-state card copy for platforms without linked accounts", () => {
  const copy = getConnectionPlatformCardCopy("facebook", 0);

  assert.equal(copy.label, "Facebook");
  assert.equal(copy.actionLabel, "Connect another Facebook account");
  assert.equal(copy.actionHref, "/api/auth/meta/start");
  assert.equal(copy.headline, "Connect Meta once here to discover Facebook Page destinations.");
});

test("returns the connected-state card copy with the right singular/plural headline", () => {
  assert.equal(
    getConnectionPlatformCardCopy("x", 1).headline,
    "1 X account linked to this workspace.",
  );
  assert.equal(
    getConnectionPlatformCardCopy("linkedin", 2).headline,
    "2 LinkedIn accounts linked to this workspace.",
  );
});

test("exposes the relative auth start path for each shared platform config", () => {
  assert.equal(getConnectionPlatformStartPath("instagram"), "/api/auth/instagram/start");
  assert.equal(getConnectionPlatformStartPath("threads"), "/api/auth/threads/start");
  assert.equal(getConnectionPlatformStartPath("youtube"), "/api/auth/youtube/start");
});
