import assert from "node:assert/strict";
import test from "node:test";

import {
  canAcceptWorkspaceInvitation,
  getEffectiveWorkspaceInvitationStatus,
  getPendingInvitationWorkspaceLogoDataUrl,
} from "./invitations";

test("effective invitation status marks expired pending invites as expired", () => {
  assert.equal(
    getEffectiveWorkspaceInvitationStatus({
      status: "pending",
      expiresAt: new Date("2026-04-01T12:00:00.000Z"),
      now: new Date("2026-04-02T12:00:00.000Z"),
    }),
    "expired",
  );
});

test("effective invitation status preserves accepted invites after expiry", () => {
  assert.equal(
    getEffectiveWorkspaceInvitationStatus({
      status: "accepted",
      expiresAt: new Date("2026-04-01T12:00:00.000Z"),
      now: new Date("2026-04-02T12:00:00.000Z"),
    }),
    "accepted",
  );
});

test("accept policy requires a pending invitation", () => {
  assert.deepEqual(
    canAcceptWorkspaceInvitation({
      signedInEmail: "owner@example.com",
      invitedEmail: "owner@example.com",
      status: "revoked",
    }),
    {
      ok: false,
      message: "This invitation is revoked and can no longer be accepted.",
    },
  );
});

test("accept policy requires a signed-in user", () => {
  assert.deepEqual(
    canAcceptWorkspaceInvitation({
      signedInEmail: null,
      invitedEmail: "teammate@example.com",
      status: "pending",
    }),
    {
      ok: false,
      message: "Sign in first before accepting this invitation.",
    },
  );
});

test("accept policy requires the invited email to match the signed-in user", () => {
  assert.deepEqual(
    canAcceptWorkspaceInvitation({
      signedInEmail: "other@example.com",
      invitedEmail: "teammate@example.com",
      status: "pending",
    }),
    {
      ok: false,
      message: "This invitation was sent to teammate@example.com. Sign in with that email to accept it.",
    },
  );
});

test("accept policy allows a matching pending invitation", () => {
  assert.deepEqual(
    canAcceptWorkspaceInvitation({
      signedInEmail: "teammate@example.com",
      invitedEmail: "teammate@example.com",
      status: "pending",
    }),
    { ok: true },
  );
});

test("invite-page inline logo is skipped for non-pending invitations", async () => {
  assert.equal(
    await getPendingInvitationWorkspaceLogoDataUrl({
      workspaceId: 1,
      status: "accepted",
      workspaceLogoMediaAssetId: 99,
    }),
    null,
  );
});

test("invite-page inline logo is skipped when no logo asset is configured", async () => {
  assert.equal(
    await getPendingInvitationWorkspaceLogoDataUrl({
      workspaceId: 1,
      status: "pending",
      workspaceLogoMediaAssetId: null,
    }),
    null,
  );
});
