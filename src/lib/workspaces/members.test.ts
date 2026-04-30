import assert from "node:assert/strict";
import test from "node:test";

import {
  canChangeWorkspaceMemberRole,
  canRemoveWorkspaceMember,
} from "./members";

test("owners can promote a member to owner", () => {
  assert.deepEqual(
    canChangeWorkspaceMemberRole({
      currentUserId: 1,
      currentUserRole: "owner",
      targetUserId: 2,
      targetRole: "member",
      nextRole: "owner",
      ownerCount: 1,
    }),
    { ok: true },
  );
});

test("cannot demote the last owner", () => {
  assert.deepEqual(
    canChangeWorkspaceMemberRole({
      currentUserId: 1,
      currentUserRole: "owner",
      targetUserId: 1,
      targetRole: "owner",
      nextRole: "member",
      ownerCount: 1,
    }),
    {
      ok: false,
      message: "Keep at least one admin on the workspace before demoting that admin.",
    },
  );
});

test("cannot remove the last owner", () => {
  assert.deepEqual(
    canRemoveWorkspaceMember({
      currentUserId: 1,
      currentUserRole: "owner",
      targetUserId: 1,
      targetRole: "owner",
      ownerCount: 1,
    }),
    {
      ok: false,
      message: "Add another admin before removing the last admin from this workspace.",
    },
  );
});

test("non-owners cannot remove members", () => {
  assert.deepEqual(
    canRemoveWorkspaceMember({
      currentUserId: 2,
      currentUserRole: "member",
      targetUserId: 3,
      targetRole: "member",
      ownerCount: 1,
    }),
    {
      ok: false,
      message: "Only workspace admins can remove members.",
    },
  );
});
