"use server";

import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";

import { normalizeEmail } from "@/lib/auth/user-provisioning";
import { requireCurrentUser, setCurrentUserActiveWorkspace } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { requireWorkspaceOwner } from "@/lib/db/workspace";
import { users, workspaceInvitations, workspaceMemberships, workspaces } from "@/lib/db/schema";
import { sendWorkspaceInvitationEmail } from "@/lib/email/mailer";
import {
  canChangeWorkspaceMemberRole,
  canRemoveWorkspaceMember,
  getWorkspaceMembersState,
} from "@/lib/workspaces/members";
import { isValidWorkspaceTeammateEmail } from "@/lib/forms/server-action-validation";
import { parseWorkspaceMemberRole } from "@/lib/forms/server-action-validation";
import {
  createWorkspaceInvitationToken,
  getWorkspaceInvitationExpiryDate,
  getWorkspaceInvitationPath,
} from "@/lib/workspaces/invitations";
import {
  isValidWorkspaceName,
  normalizeWorkspaceName,
  WORKSPACE_NAME_MAX_LENGTH,
  WORKSPACE_NAME_MIN_LENGTH,
} from "@/lib/workspaces/settings";
import { getActionErrorMessage } from "@/lib/navigation/action-redirects";

function buildWorkspacePath(params: {
  feedback: "error" | "success";
  message: string;
}) {
  const searchParams = new URLSearchParams({
    feedback: params.feedback,
    message: params.message,
  });

  return `/settings?${searchParams.toString()}`;
}

function getTrimmedFormValue(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function getLocalRedirectTarget(formData: FormData) {
  const redirectTo = getTrimmedFormValue(formData, "redirectTo");

  if (redirectTo.startsWith("/") && !redirectTo.startsWith("//")) {
    return redirectTo;
  }

  return "/content";
}

export async function createWorkspace(formData: FormData) {
  const db = getDb();
  const currentUser = await requireCurrentUser();
  const redirectTo = getLocalRedirectTarget(formData);
  const workspaceName = normalizeWorkspaceName(getTrimmedFormValue(formData, "name"));

  if (!isValidWorkspaceName(workspaceName)) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: `Use a workspace name between ${WORKSPACE_NAME_MIN_LENGTH} and ${WORKSPACE_NAME_MAX_LENGTH} characters.`,
    }));
  }

  try {
    const workspaceId = await db.transaction(async (tx) => {
      const insertedWorkspaces = await tx
        .insert(workspaces)
        .values({
          userId: currentUser.userId,
          name: workspaceName,
          isDefault: false,
        })
        .returning({
          id: workspaces.id,
        });

      const nextWorkspaceId = insertedWorkspaces[0]?.id;

      if (!nextWorkspaceId) {
        throw new Error("workspace_create_failed");
      }

      await tx.insert(workspaceMemberships).values({
        workspaceId: nextWorkspaceId,
        userId: currentUser.userId,
        role: "owner",
      });

      await tx
        .update(users)
        .set({
          activeWorkspaceId: nextWorkspaceId,
        })
        .where(eq(users.id, currentUser.userId));

      return nextWorkspaceId;
    });

    await setCurrentUserActiveWorkspace(workspaceId);
    redirect(redirectTo);
  } catch (error) {
    console.error("[create-workspace-failed]", {
      userId: currentUser.userId,
      workspaceName,
      error,
    });

    redirect(buildWorkspacePath({
      feedback: "error",
      message: getActionErrorMessage(error, "We could not create a new workspace right now."),
    }));
  }
}

export async function renameWorkspace(formData: FormData) {
  const db = getDb();
  const workspace = await requireWorkspaceOwner();
  const nextName = normalizeWorkspaceName(getTrimmedFormValue(formData, "name"));

  if (!isValidWorkspaceName(nextName)) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: `Use a workspace name between ${WORKSPACE_NAME_MIN_LENGTH} and ${WORKSPACE_NAME_MAX_LENGTH} characters.`,
    }));
  }

  if (workspace.name === nextName) {
    redirect(buildWorkspacePath({
      feedback: "success",
      message: `The workspace is already named ${nextName}.`,
    }));
  }

  await db
    .update(workspaces)
    .set({
      name: nextName,
      updatedAt: new Date(),
    })
    .where(eq(workspaces.id, workspace.id));

  redirect(buildWorkspacePath({
    feedback: "success",
    message: `Workspace renamed to ${nextName}.`,
  }));
}

export async function addWorkspaceMember(formData: FormData) {
  const db = getDb();
  const workspace = await requireWorkspaceOwner();
  const email = normalizeEmail(getTrimmedFormValue(formData, "email"));
  const role = parseWorkspaceMemberRole(getTrimmedFormValue(formData, "role"));

  if (!email) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: "Enter the email address for the teammate you want to add.",
    }));
  }

  if (!isValidWorkspaceTeammateEmail(email)) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: "Enter a valid teammate email address before adding them.",
    }));
  }

  const matchedUsers = await db
    .select({
      id: users.id,
      email: users.email,
    })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  const matchedUser = matchedUsers[0];

  if (!matchedUser) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: "That user does not have an account yet. Ask them to sign up first, then add them here.",
    }));
  }

  const existingMembership = await db
    .select({
      id: workspaceMemberships.id,
    })
    .from(workspaceMemberships)
    .where(
      and(
        eq(workspaceMemberships.workspaceId, workspace.id),
        eq(workspaceMemberships.userId, matchedUser.id),
      ),
    )
    .limit(1);

  if (existingMembership[0]) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: `${matchedUser.email} is already a member of this workspace.`,
    }));
  }

  await db.insert(workspaceMemberships).values({
    workspaceId: workspace.id,
    userId: matchedUser.id,
    role,
  });

  redirect(buildWorkspacePath({
    feedback: "success",
    message: `${matchedUser.email} was added to the workspace as ${role}.`,
  }));
}

export async function createWorkspaceInvitation(formData: FormData) {
  const db = getDb();
  const workspace = await requireWorkspaceOwner();
  const currentUser = await requireCurrentUser({ onMissing: "throw" });
  const invitedEmail = normalizeEmail(getTrimmedFormValue(formData, "email"));
  const role = parseWorkspaceMemberRole(getTrimmedFormValue(formData, "role"));

  if (!invitedEmail) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: "Enter the teammate email you want to invite.",
    }));
  }

  if (!isValidWorkspaceTeammateEmail(invitedEmail)) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: "Enter a valid teammate email address before sending an invite.",
    }));
  }

  const existingUser = await db
    .select({
      id: users.id,
    })
    .from(users)
    .where(eq(users.email, invitedEmail))
    .limit(1);

  if (existingUser[0]) {
    const existingMembership = await db
      .select({
        id: workspaceMemberships.id,
      })
      .from(workspaceMemberships)
      .where(
        and(
          eq(workspaceMemberships.workspaceId, workspace.id),
          eq(workspaceMemberships.userId, existingUser[0].id),
        ),
      )
      .limit(1);

    if (existingMembership[0]) {
      redirect(buildWorkspacePath({
        feedback: "error",
        message: `${invitedEmail} is already a member of this workspace.`,
      }));
    }
  }

  const existingPendingInvite = await db
    .select({
      id: workspaceInvitations.id,
    })
    .from(workspaceInvitations)
    .where(
      and(
        eq(workspaceInvitations.workspaceId, workspace.id),
        eq(workspaceInvitations.invitedEmail, invitedEmail),
        eq(workspaceInvitations.status, "pending"),
      ),
    )
    .limit(1);

  if (existingPendingInvite[0]) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: `There is already a pending invitation for ${invitedEmail}.`,
    }));
  }

  const token = createWorkspaceInvitationToken();
  const expiresAt = getWorkspaceInvitationExpiryDate();

  await db.insert(workspaceInvitations).values({
    workspaceId: workspace.id,
    invitedByUserId: workspace.currentUserId,
    invitedEmail,
    role,
    tokenHash: token.tokenHash,
    expiresAt,
  });

  const invitePath = getWorkspaceInvitationPath(token.rawToken);
  let message = `Invitation created for ${invitedEmail}.`;

  try {
    const delivery = await sendWorkspaceInvitationEmail({
      invitedEmail,
      workspaceName: workspace.name,
      inviterName: currentUser.displayName ?? currentUser.email,
      role,
      invitePath,
      expiresAt,
    });

    message = delivery.delivered
      ? `Invitation created for ${invitedEmail} and emailed successfully.`
      : `Invitation created for ${invitedEmail}. Email delivery is not configured here yet, so share the invite link manually.`;
  } catch (error) {
    console.error("[workspace-invite-email-failed]", {
      invitedEmail,
      workspaceId: workspace.id,
      error,
    });
    message = `Invitation created for ${invitedEmail}, but email delivery failed. Share the invite link manually for now.`;
  }

  redirect(
    `/workspace?feedback=success&message=${encodeURIComponent(
      message,
    )}&inviteLink=${encodeURIComponent(invitePath)}`,
  );
}

export async function revokeWorkspaceInvitation(formData: FormData) {
  const db = getDb();
  const workspace = await requireWorkspaceOwner();
  const invitationId = Number(getTrimmedFormValue(formData, "invitationId"));

  if (!Number.isInteger(invitationId) || invitationId <= 0) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: "We could not find that invitation.",
    }));
  }

  const invitation = await db
    .select({
      id: workspaceInvitations.id,
      invitedEmail: workspaceInvitations.invitedEmail,
      status: workspaceInvitations.status,
    })
    .from(workspaceInvitations)
    .where(
      and(
        eq(workspaceInvitations.id, invitationId),
        eq(workspaceInvitations.workspaceId, workspace.id),
      ),
    )
    .limit(1);

  const matchedInvitation = invitation[0];

  if (!matchedInvitation) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: "That invitation is no longer available.",
    }));
  }

  await db
    .update(workspaceInvitations)
    .set({
      status: "revoked",
      revokedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(workspaceInvitations.id, invitationId));

  redirect(buildWorkspacePath({
    feedback: "success",
    message: `Invitation for ${matchedInvitation.invitedEmail} was revoked.`,
  }));
}

export async function updateWorkspaceMemberRole(formData: FormData) {
  const db = getDb();
  const workspace = await requireWorkspaceOwner();
  const membershipId = Number(getTrimmedFormValue(formData, "membershipId"));
  const nextRole = parseWorkspaceMemberRole(getTrimmedFormValue(formData, "role"));

  if (!Number.isInteger(membershipId) || membershipId <= 0) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: "We could not find that workspace member.",
    }));
  }

  const state = await getWorkspaceMembersState();
  const member = state.members.find((entry) => entry.membershipId === membershipId);

  if (!member) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: "That workspace member is no longer available.",
    }));
  }

  if (member.role === nextRole) {
    redirect(buildWorkspacePath({
      feedback: "success",
      message: `${member.email} is already an ${nextRole}.`,
    }));
  }

  const policy = canChangeWorkspaceMemberRole({
    currentUserId: workspace.currentUserId,
    currentUserRole: workspace.role,
    targetUserId: member.userId,
    targetRole: member.role,
    nextRole,
    ownerCount: state.ownerCount,
  });

  if (!policy.ok) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: policy.message,
    }));
  }

  await db
    .update(workspaceMemberships)
    .set({
      role: nextRole,
      updatedAt: new Date(),
    })
    .where(eq(workspaceMemberships.id, membershipId));

  redirect(buildWorkspacePath({
    feedback: "success",
    message: `${member.email} is now an ${nextRole}.`,
  }));
}

export async function removeWorkspaceMember(formData: FormData) {
  const db = getDb();
  const workspace = await requireWorkspaceOwner();
  const membershipId = Number(getTrimmedFormValue(formData, "membershipId"));

  if (!Number.isInteger(membershipId) || membershipId <= 0) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: "We could not find that workspace member.",
    }));
  }

  const state = await getWorkspaceMembersState();
  const member = state.members.find((entry) => entry.membershipId === membershipId);

  if (!member) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: "That workspace member is no longer available.",
    }));
  }

  const policy = canRemoveWorkspaceMember({
    currentUserId: workspace.currentUserId,
    currentUserRole: workspace.role,
    targetUserId: member.userId,
    targetRole: member.role,
    ownerCount: state.ownerCount,
  });

  if (!policy.ok) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: policy.message,
    }));
  }

  await db.delete(workspaceMemberships).where(eq(workspaceMemberships.id, membershipId));

  redirect(buildWorkspacePath({
    feedback: "success",
    message: `${member.email} was removed from the workspace.`,
  }));
}

export async function switchWorkspace(formData: FormData) {
  const workspaceId = Number(getTrimmedFormValue(formData, "workspaceId"));

  if (!Number.isInteger(workspaceId) || workspaceId <= 0) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: "We could not switch to that workspace.",
    }));
  }

  await setCurrentUserActiveWorkspace(workspaceId);
  redirect("/content");
}
