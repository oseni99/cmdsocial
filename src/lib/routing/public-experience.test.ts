import assert from "node:assert/strict";
import test from "node:test";

import { isPublicExperiencePath } from "@/lib/routing/public-experience";

test("treats landing and auth entry routes as public experiences", () => {
  assert.equal(isPublicExperiencePath("/"), true);
  assert.equal(isPublicExperiencePath("/login"), true);
  assert.equal(isPublicExperiencePath("/signup"), true);
  assert.equal(isPublicExperiencePath("/invite/test-token"), true);
  assert.equal(isPublicExperiencePath("/auth/complete"), true);
});

test("keeps signed-in product surfaces on the app shell", () => {
  assert.equal(isPublicExperiencePath("/content"), false);
  assert.equal(isPublicExperiencePath("/connections"), false);
  assert.equal(isPublicExperiencePath("/publishing"), false);
  assert.equal(isPublicExperiencePath("/workspace"), false);
});
