import { asc, eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { requireCurrentUserWorkspaceAccess } from "@/lib/db/workspace";
import { users, workspaceMemberships } from "@/lib/db/schema";

export type WorkspaceMember = {
  membershipId: number;
  userId: number;
  email: string;
  displayName: string | null;
  role: "owner" | "member";
  createdAt: Date;
};

export type WorkspaceMembersState = {
  workspace: Awaited<ReturnType<typeof requireCurrentUserWorkspaceAccess>>;
  members: WorkspaceMember[];
  ownerCount: number;
};

export function canChangeWorkspaceMemberRole(params: {
  currentUserId: number;
  currentUserRole: "owner" | "member";
  targetUserId: number;
  targetRole: "owner" | "member";
  nextRole: "owner" | "member";
  ownerCount: number;
}) {
  if (params.currentUserRole !== "owner") {
    return {
      ok: false,
      message: "Only workspace owners can change member roles.",
    } as const;
  }

  if (params.targetRole === "owner" && params.nextRole === "member" && params.ownerCount <= 1) {
    return {
      ok: false,
      message: "Keep at least one owner on the workspace before demoting that owner.",
    } as const;
  }

  if (params.currentUserId === params.targetUserId && params.targetRole === "owner" && params.nextRole === "member" && params.ownerCount <= 1) {
    return {
      ok: false,
      message: "You cannot remove the last owner role from yourself.",
    } as const;
  }

  return {
    ok: true,
  } as const;
}

export function canRemoveWorkspaceMember(params: {
  currentUserId: number;
  currentUserRole: "owner" | "member";
  targetUserId: number;
  targetRole: "owner" | "member";
  ownerCount: number;
}) {
  if (params.currentUserRole !== "owner") {
    return {
      ok: false,
      message: "Only workspace owners can remove members.",
    } as const;
  }

  if (params.targetRole === "owner" && params.ownerCount <= 1) {
    return {
      ok: false,
      message: "Add another owner before removing the last owner from this workspace.",
    } as const;
  }

  if (params.currentUserId === params.targetUserId && params.targetRole === "owner" && params.ownerCount <= 1) {
    return {
      ok: false,
      message: "You cannot remove yourself while you are still the last owner.",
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
    })
    .from(workspaceMemberships)
    .innerJoin(users, eq(users.id, workspaceMemberships.userId))
    .where(eq(workspaceMemberships.workspaceId, workspace.id))
    .orderBy(asc(workspaceMemberships.role), asc(users.email));

  const members = rows.map((row) => ({
    ...row,
    role: row.role as "owner" | "member",
  }));

  return {
    workspace,
    members,
    ownerCount: members.filter((member) => member.role === "owner").length,
  };
}
