import assert from "node:assert/strict";
import test from "node:test";

import { hasWorkspaceAccessSession } from "./workspace";

test("workspace access treats a missing session as a graceful signed-out state", () => {
  assert.equal(hasWorkspaceAccessSession(null), false);
});

test("workspace access proceeds to lookup when a signed-in session exists", () => {
  assert.equal(
    hasWorkspaceAccessSession({
      userId: 1,
      email: "person@example.com",
      displayName: "Person",
      activeWorkspaceId: 10,
      timezone: "America/Chicago",
    }),
    true,
  );
});
