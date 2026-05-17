import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";

import { getCurrentSession, setCurrentUserActiveWorkspace } from "@/lib/auth/session";
import { normalizeEmail } from "@/lib/auth/user-provisioning";
import { getDb } from "@/lib/db/client";
import { requireCurrentUserWorkspaceAccess } from "@/lib/db/workspace";
import {
  mediaAssets,
  users,
  workspaceInvitations,
  workspaceMemberships,
  workspaces,
} from "@/lib/db/schema";
import { getMediaStorage } from "@/lib/media/storage";
import { appendWorkspaceActivityEvent } from "@/lib/workspaces/activity-events";
import type { WorkspaceRole } from "@/lib/workspaces/settings";

const INVITATION_DURATION_MS = 1000 * 60 * 60 * 24 * 7;
const INVITATION_STATUS_VALUES = ["pending", "accepted", "revoked", "expired"] as const;
const INVITE_PAGE_INLINE_LOGO_MAX_BYTES = 512 * 1024;

function hashInvitationToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function createWorkspaceInvitationToken() {
  const rawToken = randomBytes(32).toString("base64url");

  return {
    rawToken,
    tokenHash: hashInvitationToken(rawToken),
  };
}

export function getWorkspaceInvitationExpiryDate() {
  return new Date(Date.now() + INVITATION_DURATION_MS);
}

export function getWorkspaceInvitationPath(rawToken: string) {
  return `/invite/${encodeURIComponent(rawToken)}`;
}

export type WorkspaceInvitationRecord = {
  id: number;
  invitedEmail: string;
  invitedByEmail?: string;
  invitedByDisplayName?: string | null;
  role: WorkspaceRole;
  status: "pending" | "accepted" | "revoked" | "expired";
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
};

export type PendingWorkspaceInvitationLinkResult =
  | {
      ok: true;
      invitedEmail: string;
      role: WorkspaceRole;
      expiresAt: Date;
      invitePath: string;
      storedNewToken: boolean;
    }
  | {
      ok: false;
      message: string;
    };

export function getEffectiveWorkspaceInvitationStatus(params: {
  status: (typeof INVITATION_STATUS_VALUES)[number];
  expiresAt: Date;
  now: Date;
}) {
  return params.status === "pending" && params.expiresAt <= params.now
    ? "expired"
    : params.status;
}

export async function getWorkspaceInvitationsState() {
  const db = getDb();
  const workspace = await requireCurrentUserWorkspaceAccess();
  const now = new Date();
  const rows = await db
    .select({
      id: workspaceInvitations.id,
      invitedEmail: workspaceInvitations.invitedEmail,
      invitedByEmail: users.email,
      invitedByDisplayName: users.displayName,
      role: workspaceInvitations.role,
      status: workspaceInvitations.status,
      expiresAt: workspaceInvitations.expiresAt,
      acceptedAt: workspaceInvitations.acceptedAt,
      revokedAt: workspaceInvitations.revokedAt,
      createdAt: workspaceInvitations.createdAt,
    })
    .from(workspaceInvitations)
    .innerJoin(users, eq(users.id, workspaceInvitations.invitedByUserId))
    .where(eq(workspaceInvitations.workspaceId, workspace.id))
    .orderBy(desc(workspaceInvitations.createdAt), desc(workspaceInvitations.id));

  const expiredInvitationIds = rows
    .filter(
      (row) =>
        getEffectiveWorkspaceInvitationStatus({
          status: row.status,
          expiresAt: row.expiresAt,
          now,
        }) === "expired" && row.status !== "expired",
    )
    .map((row) => row.id);

  if (expiredInvitationIds.length > 0) {
    await db
      .update(workspaceInvitations)
      .set({
        status: "expired",
        updatedAt: now,
      })
      .where(inArray(workspaceInvitations.id, expiredInvitationIds));
  }

  return rows.map((row) => ({
    ...row,
    role: row.role as WorkspaceRole,
    status: getEffectiveWorkspaceInvitationStatus({
      status: row.status as (typeof INVITATION_STATUS_VALUES)[number],
      expiresAt: row.expiresAt,
      now,
    }) as "pending" | "accepted" | "revoked" | "expired",
  })) satisfies WorkspaceInvitationRecord[];
}

export async function getWorkspaceInvitationByToken(rawToken: string) {
  const db = getDb();
  const tokenHash = hashInvitationToken(rawToken);
  const now = new Date();

  const rows = await db
    .select({
      id: workspaceInvitations.id,
      workspaceId: workspaces.id,
      workspaceName: workspaces.name,
      workspaceAccentToken: workspaces.accentToken,
      workspaceLogoMediaAssetId: workspaces.logoMediaAssetId,
      ownerEmail: users.email,
      ownerName: users.displayName,
      invitedEmail: workspaceInvitations.invitedEmail,
      role: workspaceInvitations.role,
      status: workspaceInvitations.status,
      expiresAt: workspaceInvitations.expiresAt,
      acceptedAt: workspaceInvitations.acceptedAt,
      revokedAt: workspaceInvitations.revokedAt,
    })
    .from(workspaceInvitations)
    .innerJoin(workspaces, eq(workspaces.id, workspaceInvitations.workspaceId))
    .innerJoin(users, eq(users.id, workspaces.userId))
    .where(eq(workspaceInvitations.tokenHash, tokenHash))
    .limit(1);

  const invitation = rows[0];

  if (!invitation) {
    return null;
  }

  const effectiveStatus = getEffectiveWorkspaceInvitationStatus({
    status: invitation.status as (typeof INVITATION_STATUS_VALUES)[number],
    expiresAt: invitation.expiresAt,
    now,
  });

  if (effectiveStatus === "expired" && invitation.status !== "expired") {
    await db
      .update(workspaceInvitations)
      .set({
        status: "expired",
        updatedAt: now,
      })
      .where(eq(workspaceInvitations.id, invitation.id));
  }

  return {
    ...invitation,
    role: invitation.role as WorkspaceRole,
    status: effectiveStatus as "pending" | "accepted" | "revoked" | "expired",
  };
}

export type WorkspaceInvitationInvitePageBrandingInput = {
  workspaceId: number;
  status: "pending" | "accepted" | "revoked" | "expired";
  workspaceLogoMediaAssetId: number | null;
};

/**
 * Inline data URL for the workspace logo on the invite page. Pending invitees are not
 * workspace members yet, so `/api/media/[id]` (membership-gated) cannot serve the file.
 */
export async function getPendingInvitationWorkspaceLogoDataUrl(
  invitation: WorkspaceInvitationInvitePageBrandingInput,
): Promise<string | null> {
  if (invitation.status !== "pending") {
    return null;
  }

  const logoMediaAssetId = invitation.workspaceLogoMediaAssetId;

  if (!logoMediaAssetId) {
    return null;
  }

  const db = getDb();
  const rows = await db
    .select({
      mimeType: mediaAssets.mimeType,
      storageKey: mediaAssets.storageKey,
      byteSize: mediaAssets.byteSize,
    })
    .from(mediaAssets)
    .innerJoin(workspaces, eq(workspaces.id, mediaAssets.workspaceId))
    .where(
      and(
        eq(workspaces.id, invitation.workspaceId),
        eq(workspaces.logoMediaAssetId, logoMediaAssetId),
        eq(mediaAssets.id, logoMediaAssetId),
      ),
    )
    .limit(1);

  const asset = rows[0];

  if (!asset) {
    return null;
  }

  if (!asset.mimeType.startsWith("image/")) {
    return null;
  }

  if (asset.byteSize != null && asset.byteSize > INVITE_PAGE_INLINE_LOGO_MAX_BYTES) {
    return null;
  }

  const bytes = await getMediaStorage().read(asset.storageKey);

  if (!bytes || bytes.length === 0 || bytes.length > INVITE_PAGE_INLINE_LOGO_MAX_BYTES) {
    return null;
  }

  return `data:${asset.mimeType};base64,${bytes.toString("base64")}`;
}

export async function ensurePendingWorkspaceInvitationLink(params: {
  workspaceId: number;
  invitationId: number;
}): Promise<PendingWorkspaceInvitationLinkResult> {
  const db = getDb();
  const now = new Date();
  const invitationRows = await db
    .select({
      id: workspaceInvitations.id,
      invitedEmail: workspaceInvitations.invitedEmail,
      role: workspaceInvitations.role,
      rawToken: workspaceInvitations.rawToken,
      status: workspaceInvitations.status,
      expiresAt: workspaceInvitations.expiresAt,
    })
    .from(workspaceInvitations)
    .where(
      and(
        eq(workspaceInvitations.id, params.invitationId),
        eq(workspaceInvitations.workspaceId, params.workspaceId),
      ),
    )
    .limit(1);

  const invitation = invitationRows[0];

  if (!invitation) {
    return {
      ok: false,
      message: "That invitation is no longer available.",
    };
  }

  const effectiveStatus = getEffectiveWorkspaceInvitationStatus({
    status: invitation.status,
    expiresAt: invitation.expiresAt,
    now,
  });

  if (effectiveStatus === "expired" && invitation.status !== "expired") {
    await db
      .update(workspaceInvitations)
      .set({
        status: "expired",
        updatedAt: now,
      })
      .where(eq(workspaceInvitations.id, invitation.id));
  }

  if (effectiveStatus !== "pending") {
    return {
      ok: false,
      message: `This invitation is ${effectiveStatus} and cannot be updated.`,
    };
  }

  if (invitation.rawToken) {
    return {
      ok: true,
      invitedEmail: invitation.invitedEmail,
      role: invitation.role as WorkspaceRole,
      expiresAt: invitation.expiresAt,
      invitePath: getWorkspaceInvitationPath(invitation.rawToken),
      storedNewToken: false,
    };
  }

  const token = createWorkspaceInvitationToken();

  await db
    .update(workspaceInvitations)
    .set({
      rawToken: token.rawToken,
      tokenHash: token.tokenHash,
      updatedAt: now,
    })
    .where(eq(workspaceInvitations.id, invitation.id));

  return {
    ok: true,
    invitedEmail: invitation.invitedEmail,
    role: invitation.role as WorkspaceRole,
    expiresAt: invitation.expiresAt,
    invitePath: getWorkspaceInvitationPath(token.rawToken),
    storedNewToken: true,
  };
}

export function canAcceptWorkspaceInvitation(params: {
  signedInEmail: string | null;
  invitedEmail: string;
  status: "pending" | "accepted" | "revoked" | "expired";
}) {
  if (params.status !== "pending") {
    return {
      ok: false,
      message: `This invitation is ${params.status} and can no longer be accepted.`,
    } as const;
  }

  if (!params.signedInEmail) {
    return {
      ok: false,
      message: "Sign in first before accepting this invitation.",
    } as const;
  }

  if (normalizeEmail(params.signedInEmail) !== normalizeEmail(params.invitedEmail)) {
    return {
      ok: false,
      message: `This invitation was sent to ${params.invitedEmail}. Sign in with that email to accept it.`,
    } as const;
  }

  return {
    ok: true,
  } as const;
}

export async function acceptWorkspaceInvitation(rawToken: string) {
  const db = getDb();
  const session = await getCurrentSession();

  if (!session) {
    return {
      ok: false,
      message: "Sign in first before accepting this invitation.",
    } as const;
  }

  const invitation = await getWorkspaceInvitationByToken(rawToken);

  if (!invitation) {
    return {
      ok: false,
      message: "That invitation could not be found.",
    } as const;
  }

  const policy = canAcceptWorkspaceInvitation({
    signedInEmail: session.email,
    invitedEmail: invitation.invitedEmail,
    status: invitation.status,
  });

  if (!policy.ok) {
    return policy;
  }

  const existingMembership = await db
    .select({
      id: workspaceMemberships.id,
    })
    .from(workspaceMemberships)
    .where(
      and(
        eq(workspaceMemberships.workspaceId, invitation.workspaceId),
        eq(workspaceMemberships.userId, session.userId),
      ),
    )
    .limit(1);

  if (!existingMembership[0]) {
    await db.insert(workspaceMemberships).values({
      workspaceId: invitation.workspaceId,
      userId: session.userId,
      role: invitation.role,
    });
  }

  const acceptedAt = new Date();

  await db
    .update(workspaceInvitations)
    .set({
      status: "accepted",
      acceptedAt,
      updatedAt: acceptedAt,
    })
    .where(eq(workspaceInvitations.id, invitation.id));

  await appendWorkspaceActivityEvent({
    workspaceId: invitation.workspaceId,
    eventType: "invitation_accepted",
    actorUserId: session.userId,
    subjectUserId: session.userId,
    invitationId: invitation.id,
    metadata: {
      invitedEmail: invitation.invitedEmail,
      role: invitation.role,
    },
  });

  await setCurrentUserActiveWorkspace(invitation.workspaceId);

  return {
    ok: true,
    workspaceName: invitation.workspaceName,
  } as const;
}
