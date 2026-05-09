import assert from "node:assert/strict";
import test from "node:test";

import {
  canManageWorkspace,
  canManageWorkspaceConnections,
  getWorkspaceAccentLabel,
  getWorkspaceInitials,
  getWorkspaceNameKey,
  hasWorkspaceNameConflict,
  canWriteWorkspace,
  DEFAULT_WORKSPACE_TIMEZONE,
  isStarterWorkspaceName,
  isValidWorkspaceLogoSize,
  isValidWorkspaceName,
  isValidWorkspaceTimezone,
  getWorkspaceRoleLabel,
  normalizeWorkspaceTimezone,
  normalizeWorkspaceName,
  parseWorkspaceAccentToken,
  pickWorkspaceAccentToken,
  WORKSPACE_NAME_MAX_LENGTH,
  WORKSPACE_LOGO_MAX_BYTES,
} from "./settings";

test("normalizeWorkspaceName trims and collapses whitespace", () => {
  assert.equal(normalizeWorkspaceName("  CMD   Social   Team  "), "CMD Social Team");
});

test("getWorkspaceNameKey treats case and whitespace differences as the same name", () => {
  assert.equal(getWorkspaceNameKey("  CMD   Social   Team  "), "cmd social team");
  assert.equal(getWorkspaceNameKey("cmd social team"), "cmd social team");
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

test("workspace accent parsing falls back safely", () => {
  assert.equal(parseWorkspaceAccentToken("ocean"), "ocean");
  assert.equal(parseWorkspaceAccentToken("unknown"), "spruce");
});

test("workspace accent defaults are deterministic from the workspace name", () => {
  assert.equal(pickWorkspaceAccentToken("Acme Studio"), pickWorkspaceAccentToken("Acme Studio"));
  assert.notEqual(pickWorkspaceAccentToken("Acme Studio"), "");
  assert.equal(getWorkspaceAccentLabel("spruce"), "Spruce");
});

test("workspace initials stay compact and readable", () => {
  assert.equal(getWorkspaceInitials("Acme Studio"), "AS");
  assert.equal(getWorkspaceInitials("North"), "N");
  assert.equal(getWorkspaceInitials(""), "W");
});

test("workspace logo uploads enforce the 5 MB limit", () => {
  assert.equal(isValidWorkspaceLogoSize(0), false);
  assert.equal(isValidWorkspaceLogoSize(1024), true);
  assert.equal(isValidWorkspaceLogoSize(WORKSPACE_LOGO_MAX_BYTES), true);
  assert.equal(isValidWorkspaceLogoSize(WORKSPACE_LOGO_MAX_BYTES + 1), false);
});

test("workspace timezone validation accepts IANA timezone names", () => {
  assert.equal(isValidWorkspaceTimezone("America/Chicago"), true);
  assert.equal(isValidWorkspaceTimezone("Asia/Tokyo"), true);
  assert.equal(isValidWorkspaceTimezone("Europe/London"), true);
  assert.equal(isValidWorkspaceTimezone("Not/AZone"), false);
});

test("workspace timezone normalization falls back safely", () => {
  assert.equal(normalizeWorkspaceTimezone(" America/Los_Angeles "), "America/Los_Angeles");
  assert.equal(normalizeWorkspaceTimezone("Asia/Tokyo"), "Asia/Tokyo");
  assert.equal(normalizeWorkspaceTimezone(""), DEFAULT_WORKSPACE_TIMEZONE);
  assert.equal(normalizeWorkspaceTimezone("Not/AZone"), DEFAULT_WORKSPACE_TIMEZONE);
  assert.equal(normalizeWorkspaceTimezone(null), DEFAULT_WORKSPACE_TIMEZONE);
});

test("hasWorkspaceNameConflict detects an exact name match", () => {
  const existing = [{ workspaceName: "Acme Studio" }];
  assert.equal(hasWorkspaceNameConflict("Acme Studio", existing), true);
});

test("hasWorkspaceNameConflict is case-insensitive", () => {
  const existing = [{ workspaceName: "Acme Studio" }];
  assert.equal(hasWorkspaceNameConflict("acme studio", existing), true);
  assert.equal(hasWorkspaceNameConflict("ACME STUDIO", existing), true);
});

test("hasWorkspaceNameConflict ignores whitespace differences", () => {
  const existing = [{ workspaceName: "Acme Studio" }];
  assert.equal(hasWorkspaceNameConflict("  Acme   Studio  ", existing), true);
});

test("hasWorkspaceNameConflict returns false for unique names", () => {
  const existing = [
    { workspaceName: "Acme Studio" },
    { workspaceName: "North Labs" },
  ];
  assert.equal(hasWorkspaceNameConflict("Brand New Team", existing), false);
});

test("hasWorkspaceNameConflict returns false for an empty workspace list", () => {
  assert.equal(hasWorkspaceNameConflict("Acme Studio", []), false);
});

test("hasWorkspaceNameConflict finds the conflict among multiple workspaces", () => {
  const existing = [
    { workspaceName: "Alpha" },
    { workspaceName: "Beta" },
    { workspaceName: "Gamma" },
  ];
  assert.equal(hasWorkspaceNameConflict("beta", existing), true);
  assert.equal(hasWorkspaceNameConflict("Delta", existing), false);
});
