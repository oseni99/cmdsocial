import assert from "node:assert/strict";
import test from "node:test";
import { eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import {
  users,
  workspaceInvitations,
  workspaces,
} from "@/lib/db/schema";

import {
  canAcceptWorkspaceInvitation,
  createWorkspaceInvitationToken,
  ensurePendingWorkspaceInvitationLink,
  getEffectiveWorkspaceInvitationStatus,
  getPendingInvitationWorkspaceLogoDataUrl,
} from "./invitations";

const INVITATION_TEST_FUTURE_OFFSET_MS = 7 * 24 * 60 * 60 * 1000;

test.after(async () => {
  await globalThis.__cmdSocialSql?.end({ timeout: 0 });
  globalThis.__cmdSocialSql = undefined;
  globalThis.__cmdSocialDb = undefined;
});

async function createInvitationFixture(params?: {
  rawToken?: string | null;
  tokenHash?: string;
  expiresAt?: Date;
}) {
  const db = getDb();
  const prefix = `workspace-invite-${process.pid}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2)}`;
  const userRows = await db
    .insert(users)
    .values({
      email: `${prefix}@example.com`,
      displayName: `${prefix} user`,
    })
    .returning({ id: users.id });
  const userId = userRows[0].id;

  const workspaceRows = await db
    .insert(workspaces)
    .values({
      userId,
      name: `${prefix} workspace`,
      isDefault: false,
    })
    .returning({ id: workspaces.id });
  const workspaceId = workspaceRows[0].id;

  const token = createWorkspaceInvitationToken();
  const invitedEmail = `${prefix}-invited@example.com`;
  const rawToken = Object.hasOwn(params ?? {}, "rawToken")
    ? params?.rawToken
    : token.rawToken;
  const invitationRows = await db
    .insert(workspaceInvitations)
    .values({
      workspaceId,
      invitedByUserId: userId,
      invitedEmail,
      role: "member",
      rawToken,
      tokenHash: params?.tokenHash ?? token.tokenHash,
      expiresAt:
        params?.expiresAt
        ?? new Date(Date.now() + INVITATION_TEST_FUTURE_OFFSET_MS),
    })
    .returning({ id: workspaceInvitations.id });

  return {
    userId,
    workspaceId,
    invitationId: invitationRows[0].id,
    invitedEmail,
  };
}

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

test("pending invitation links reuse the stored token until expiry", async () => {
  const db = getDb();
  const token = createWorkspaceInvitationToken();
  const fixture = await createInvitationFixture({
    rawToken: token.rawToken,
    tokenHash: token.tokenHash,
  });

  try {
    const firstResult = await ensurePendingWorkspaceInvitationLink({
      workspaceId: fixture.workspaceId,
      invitationId: fixture.invitationId,
    });
    const secondResult = await ensurePendingWorkspaceInvitationLink({
      workspaceId: fixture.workspaceId,
      invitationId: fixture.invitationId,
    });

    assert.equal(firstResult.ok, true);
    assert.equal(secondResult.ok, true);
    if (!firstResult.ok || !secondResult.ok) {
      throw new Error("Expected pending invite link results.");
    }

    assert.equal(firstResult.invitedEmail, fixture.invitedEmail);
    assert.equal(firstResult.role, "member");
    assert.equal(firstResult.invitePath, `/invite/${encodeURIComponent(token.rawToken)}`);
    assert.equal(firstResult.storedNewToken, false);
    assert.equal(
      secondResult.invitePath,
      firstResult.invitePath,
    );

    const rows = await db
      .select({
        rawToken: workspaceInvitations.rawToken,
        tokenHash: workspaceInvitations.tokenHash,
      })
      .from(workspaceInvitations)
      .where(eq(workspaceInvitations.id, fixture.invitationId))
      .limit(1);

    assert.equal(rows[0]?.rawToken, token.rawToken);
    assert.equal(rows[0]?.tokenHash, token.tokenHash);
  } finally {
    await db.delete(users).where(eq(users.id, fixture.userId));
  }
});

test("legacy pending invitations store one reusable token without extending expiry", async () => {
  const db = getDb();
  const legacyToken = createWorkspaceInvitationToken();
  const expiresAt = new Date(Date.now() + INVITATION_TEST_FUTURE_OFFSET_MS);
  const fixture = await createInvitationFixture({
    rawToken: null,
    tokenHash: legacyToken.tokenHash,
    expiresAt,
  });

  try {
    const firstResult = await ensurePendingWorkspaceInvitationLink({
      workspaceId: fixture.workspaceId,
      invitationId: fixture.invitationId,
    });
    const secondResult = await ensurePendingWorkspaceInvitationLink({
      workspaceId: fixture.workspaceId,
      invitationId: fixture.invitationId,
    });

    assert.equal(firstResult.ok, true);
    assert.equal(secondResult.ok, true);
    if (!firstResult.ok || !secondResult.ok) {
      throw new Error("Expected pending invite link results.");
    }

    assert.equal(firstResult.storedNewToken, true);
    assert.equal(secondResult.storedNewToken, false);
    assert.equal(secondResult.invitePath, firstResult.invitePath);
    assert.equal(firstResult.expiresAt.toISOString(), expiresAt.toISOString());

    const rows = await db
      .select({
        rawToken: workspaceInvitations.rawToken,
        tokenHash: workspaceInvitations.tokenHash,
        expiresAt: workspaceInvitations.expiresAt,
      })
      .from(workspaceInvitations)
      .where(eq(workspaceInvitations.id, fixture.invitationId))
      .limit(1);

    assert.ok(rows[0]?.rawToken);
    assert.notEqual(rows[0]?.rawToken, legacyToken.rawToken);
    assert.notEqual(rows[0]?.tokenHash, legacyToken.tokenHash);
    assert.equal(rows[0]?.expiresAt.toISOString(), expiresAt.toISOString());
  } finally {
    await db.delete(users).where(eq(users.id, fixture.userId));
  }
});
