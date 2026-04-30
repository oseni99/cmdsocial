import assert from "node:assert/strict";
import test from "node:test";

import {
  canManageWorkspace,
  canManageWorkspaceConnections,
  canWriteWorkspace,
  isStarterWorkspaceName,
  isValidWorkspaceName,
  getWorkspaceRoleLabel,
  normalizeWorkspaceName,
  WORKSPACE_NAME_MAX_LENGTH,
} from "./settings";

test("normalizeWorkspaceName trims and collapses whitespace", () => {
  assert.equal(normalizeWorkspaceName("  CMD   Social   Team  "), "CMD Social Team");
});

test("isValidWorkspaceName enforces a reasonable name length", () => {
  assert.equal(isValidWorkspaceName("Hi"), false);
  assert.equal(isValidWorkspaceName("CMD Social Team"), true);
  assert.equal(isValidWorkspaceName("A".repeat(WORKSPACE_NAME_MAX_LENGTH)), true);
  assert.equal(isValidWorkspaceName("A".repeat(WORKSPACE_NAME_MAX_LENGTH + 1)), false);
});

test("only owners can manage workspace connections", () => {
  assert.equal(canManageWorkspaceConnections("owner"), true);
  assert.equal(canManageWorkspaceConnections("member"), false);
  assert.equal(canManageWorkspaceConnections("viewer"), false);
});

test("workspace write access is blocked for viewers only", () => {
  assert.equal(canWriteWorkspace("owner"), true);
  assert.equal(canWriteWorkspace("member"), true);
  assert.equal(canWriteWorkspace("viewer"), false);
});

test("workspace admin access stays limited to owners", () => {
  assert.equal(canManageWorkspace("owner"), true);
  assert.equal(canManageWorkspace("member"), false);
  assert.equal(canManageWorkspace("viewer"), false);
});

test("workspace roles are exposed with clear user-facing labels", () => {
  assert.equal(getWorkspaceRoleLabel("owner"), "Admin");
  assert.equal(getWorkspaceRoleLabel("member"), "Member");
  assert.equal(getWorkspaceRoleLabel("viewer"), "Viewer");
});

test("detects the standard starter workspace name", () => {
  assert.equal(isStarterWorkspaceName("default-cmd"), true);
  assert.equal(isStarterWorkspaceName("  Default-Cmd  "), true);
  assert.equal(isStarterWorkspaceName("Acme Studio"), false);
});
