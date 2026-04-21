import assert from "node:assert/strict";
import test from "node:test";

import {
  canManageWorkspaceConnections,
  isStarterWorkspaceName,
  isValidWorkspaceName,
  normalizeWorkspaceName,
} from "./settings";

test("normalizeWorkspaceName trims and collapses whitespace", () => {
  assert.equal(normalizeWorkspaceName("  CMD   Social   Team  "), "CMD Social Team");
});

test("isValidWorkspaceName enforces a reasonable name length", () => {
  assert.equal(isValidWorkspaceName("Hi"), false);
  assert.equal(isValidWorkspaceName("CMD Social Team"), true);
});

test("only owners can manage workspace connections", () => {
  assert.equal(canManageWorkspaceConnections("owner"), true);
  assert.equal(canManageWorkspaceConnections("member"), false);
});

test("detects the standard starter workspace name", () => {
  assert.equal(isStarterWorkspaceName("default-cmd"), true);
  assert.equal(isStarterWorkspaceName("  Default-Cmd  "), true);
  assert.equal(isStarterWorkspaceName("Acme Studio"), false);
});
