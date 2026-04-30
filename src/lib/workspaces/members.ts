import { asc, eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { requireCurrentUserWorkspaceAccess } from "@/lib/db/workspace";
import { users, workspaceMemberships } from "@/lib/db/schema";
import type { WorkspaceRole } from "@/lib/workspaces/settings";

export type WorkspaceMember = {
  membershipId: number;
  userId: number;
  email: string;
  displayName: string | null;
  role: WorkspaceRole;
  createdAt: Date;
  updatedAt: Date;
};

export type WorkspaceMembersState = {
  workspace: Awaited<ReturnType<typeof requireCurrentUserWorkspaceAccess>>;
  members: WorkspaceMember[];
  ownerCount: number;
};

export function canChangeWorkspaceMemberRole(params: {
  currentUserId: number;
  currentUserRole: WorkspaceRole;
  targetUserId: number;
  targetRole: WorkspaceRole;
  nextRole: WorkspaceRole;
  ownerCount: number;
}) {
  if (params.currentUserRole !== "owner") {
    return {
      ok: false,
      message: "Only workspace admins can change member roles.",
    } as const;
  }

  if (params.targetRole === "owner" && params.nextRole === "member" && params.ownerCount <= 1) {
    return {
      ok: false,
      message: "Keep at least one admin on the workspace before demoting that admin.",
    } as const;
  }

  if (params.currentUserId === params.targetUserId && params.targetRole === "owner" && params.nextRole === "member" && params.ownerCount <= 1) {
    return {
      ok: false,
      message: "You cannot remove the last admin role from yourself.",
    } as const;
  }

  return {
    ok: true,
  } as const;
}

export function canRemoveWorkspaceMember(params: {
  currentUserId: number;
  currentUserRole: WorkspaceRole;
  targetUserId: number;
  targetRole: WorkspaceRole;
  ownerCount: number;
}) {
  if (params.currentUserRole !== "owner") {
    return {
      ok: false,
      message: "Only workspace admins can remove members.",
    } as const;
  }

  if (params.targetRole === "owner" && params.ownerCount <= 1) {
    return {
      ok: false,
      message: "Add another admin before removing the last admin from this workspace.",
    } as const;
  }

  if (params.currentUserId === params.targetUserId && params.targetRole === "owner" && params.ownerCount <= 1) {
    return {
      ok: false,
      message: "You cannot remove yourself while you are still the last admin.",
    } as const;
  }

  return {
    ok: true,
  } as const;
}

export async function getWorkspaceMembersState(): Promise<WorkspaceMembersState> {
  const db = getDb();
  const workspace = await requireCurrentUserWorkspaceAccess();
  const rows = await db
    .select({
      membershipId: workspaceMemberships.id,
      userId: users.id,
      email: users.email,
      displayName: users.displayName,
      role: workspaceMemberships.role,
      createdAt: workspaceMemberships.createdAt,
      updatedAt: workspaceMemberships.updatedAt,
    })
    .from(workspaceMemberships)
    .innerJoin(users, eq(users.id, workspaceMemberships.userId))
    .where(eq(workspaceMemberships.workspaceId, workspace.id))
    .orderBy(asc(workspaceMemberships.role), asc(users.email));

  const members = rows.map((row) => ({
    ...row,
    role: row.role as WorkspaceRole,
  }));

  return {
    workspace,
    members,
    ownerCount: members.filter((member) => member.role === "owner").length,
  };
}
