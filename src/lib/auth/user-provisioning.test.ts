import assert from "node:assert/strict";
import test from "node:test";

import {
  buildDefaultWorkspaceName,
  isValidEmail,
  normalizeEmail,
} from "./user-provisioning";

test("normalizeEmail trims and lowercases email addresses", () => {
  assert.equal(normalizeEmail("  OluwaTosin@Example.COM "), "oluwatosin@example.com");
});

test("isValidEmail requires basic email shape", () => {
  assert.equal(isValidEmail("missing-at-symbol"), false);
  assert.equal(isValidEmail("creator@example.com"), true);
  assert.equal(isValidEmail(`${"a".repeat(245)}@example.com`), false);
});

test("buildDefaultWorkspaceName prefers display name, then Clerk name, then email prefix", () => {
  assert.equal(
    buildDefaultWorkspaceName({
      displayName: "Oluwatosin",
      firstName: "Clerk",
      lastName: "Name",
      email: "creator@example.com",
    }),
    "Oluwatosin's workspace",
  );
  assert.equal(
    buildDefaultWorkspaceName({
      displayName: null,
      firstName: "Clerk",
      lastName: "Name",
      email: "creator@example.com",
    }),
    "Clerk Name's workspace",
  );
  assert.equal(
    buildDefaultWorkspaceName({
      displayName: null,
      firstName: null,
      lastName: null,
      email: "creator@example.com",
    }),
    "creator's workspace",
  );
  assert.equal(
    buildDefaultWorkspaceName({
      displayName: "",
      firstName: "",
      lastName: "",
      email: "cmd.social@example.com",
    }),
    "cmd.social's workspace",
  );
});
