import assert from "node:assert/strict";
import test from "node:test";

import { hashPassword, isValidPassword, verifyPassword } from "./password";

test("hashPassword and verifyPassword accept the original password", async () => {
  const password = "strong-pass-123";
  const hash = await hashPassword(password);

  assert.equal(hash.startsWith("scrypt$"), true);
  assert.equal(await verifyPassword(password, hash), true);
});

test("verifyPassword rejects a wrong password", async () => {
  const hash = await hashPassword("strong-pass-123");

  assert.equal(await verifyPassword("wrong-pass-999", hash), false);
});

test("isValidPassword requires at least eight characters", () => {
  assert.equal(isValidPassword("short"), false);
  assert.equal(isValidPassword("eight888"), true);
});
