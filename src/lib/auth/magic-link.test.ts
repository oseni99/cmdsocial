import assert from "node:assert/strict";
import test from "node:test";

import { canUseMagicLink, createMagicLinkToken, getMagicLinkPath } from "./magic-link";

test("createMagicLinkToken returns a raw token and sha256-sized hash", () => {
  const token = createMagicLinkToken();

  assert.equal(typeof token.rawToken, "string");
  assert.equal(token.rawToken.length > 20, true);
  assert.equal(token.tokenHash.length, 64);
});

test("getMagicLinkPath creates the callback path", () => {
  assert.equal(
    getMagicLinkPath("abc123"),
    "/api/auth/magic-link/callback?token=abc123",
  );
});

test("canUseMagicLink rejects used links", () => {
  const result = canUseMagicLink({
    expiresAt: new Date("2026-04-19T18:30:00.000Z"),
    usedAt: new Date("2026-04-19T18:00:00.000Z"),
    now: new Date("2026-04-19T18:05:00.000Z"),
  });

  assert.deepEqual(result, {
    ok: false,
    message: "That sign-in link has already been used. Request a fresh one.",
  });
});

test("canUseMagicLink rejects expired links", () => {
  const result = canUseMagicLink({
    expiresAt: new Date("2026-04-19T18:00:00.000Z"),
    usedAt: null,
    now: new Date("2026-04-19T18:05:00.000Z"),
  });

  assert.deepEqual(result, {
    ok: false,
    message: "That sign-in link expired. Request a fresh one.",
  });
});

test("canUseMagicLink allows a fresh unused link", () => {
  const result = canUseMagicLink({
    expiresAt: new Date("2026-04-19T18:30:00.000Z"),
    usedAt: null,
    now: new Date("2026-04-19T18:05:00.000Z"),
  });

  assert.deepEqual(result, {
    ok: true,
  });
});
