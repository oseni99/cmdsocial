"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, asc, eq, ne } from "drizzle-orm";

import { normalizeEmail } from "@/lib/auth/user-provisioning";
import { requireCurrentUser, setCurrentUserActiveWorkspace } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { requireWorkspaceOwner } from "@/lib/db/workspace";
import { users, workspaceInvitations, workspaceMemberships, workspaces } from "@/lib/db/schema";
import { sendWorkspaceInvitationEmail } from "@/lib/email/mailer";
import { uploadWorkspaceLogo, removeWorkspaceLogo } from "@/lib/workspaces/identity";
import { appendWorkspaceActivityEvent, appendWorkspaceActivityEvents } from "@/lib/workspaces/activity-events";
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
  refreshWorkspaceInvitationLink,
} from "@/lib/workspaces/invitations";
import {
  getWorkspaceNameKey,
  hasOwnedWorkspaceNameConflict,
  normalizeWorkspaceTimezone,
  pickWorkspaceAccentToken,
  getWorkspaceRoleLabel,
  isValidWorkspaceTimezone,
  isValidWorkspaceName,
  normalizeWorkspaceName,
  WORKSPACE_NAME_MAX_LENGTH,
  WORKSPACE_NAME_MIN_LENGTH,
} from "@/lib/workspaces/settings";
import { getActionErrorMessage } from "@/lib/navigation/action-redirects";

const DUPLICATE_WORKSPACE_NAME_MESSAGE =
  "You already created a workspace with this name. Choose a unique workspace name.";

function buildWorkspacePath(params: {
  feedback: "error" | "success";
  message: string;
  inviteLink?: string;
}) {
  const searchParams = new URLSearchParams({
    feedback: params.feedback,
    message: params.message,
    t: String(Date.now()),
  });

  if (params.inviteLink) {
    searchParams.set("inviteLink", params.inviteLink);
  }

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

  return "/dashboard";
}

export async function createWorkspace(formData: FormData) {
  const db = getDb();
  const currentUser = await requireCurrentUser();
  const redirectTo = getLocalRedirectTarget(formData);
  const workspaceName = normalizeWorkspaceName(getTrimmedFormValue(formData, "name"));
  const accentToken = pickWorkspaceAccentToken(workspaceName);

  if (!isValidWorkspaceName(workspaceName)) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: `Use a workspace name between ${WORKSPACE_NAME_MIN_LENGTH} and ${WORKSPACE_NAME_MAX_LENGTH} characters.`,
    }));
  }

  if (await hasOwnedWorkspaceNameConflict({
    db,
    ownerUserId: currentUser.userId,
    candidateName: workspaceName,
  })) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: DUPLICATE_WORKSPACE_NAME_MESSAGE,
    }));
  }

  try {
    const workspaceId = await db.transaction(async (tx) => {
      const insertedWorkspaces = await tx
        .insert(workspaces)
        .values({
          userId: currentUser.userId,
          name: workspaceName,
          accentToken,
          timezone: normalizeWorkspaceTimezone(currentUser.timezone),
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

      await appendWorkspaceActivityEvent({
        db: tx,
        workspaceId: nextWorkspaceId,
        eventType: "workspace_created",
        actorUserId: currentUser.userId,
        subjectUserId: currentUser.userId,
        metadata: {
          workspaceName,
        },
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
    revalidatePath("/", "layout");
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
  const previousName = workspace.name;

  if (!isValidWorkspaceName(nextName)) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: `Use a workspace name between ${WORKSPACE_NAME_MIN_LENGTH} and ${WORKSPACE_NAME_MAX_LENGTH} characters.`,
    }));
  }

  if (previousName === nextName) {
    redirect(buildWorkspacePath({
      feedback: "success",
      message: "Workspace name is already up to date.",
    }));
  }

  if (getWorkspaceNameKey(previousName) !== getWorkspaceNameKey(nextName)) {
    if (await hasOwnedWorkspaceNameConflict({
      db,
      ownerUserId: workspace.currentUserId,
      candidateName: nextName,
      excludeWorkspaceId: workspace.id,
    })) {
      redirect(buildWorkspacePath({
        feedback: "error",
        message: DUPLICATE_WORKSPACE_NAME_MESSAGE,
      }));
    }
  }

  await db
    .update(workspaces)
    .set({
      name: nextName,
      updatedAt: new Date(),
    })
    .where(eq(workspaces.id, workspace.id));

  if (previousName !== nextName) {
    await appendWorkspaceActivityEvent({
      workspaceId: workspace.id,
      eventType: "workspace_renamed",
      actorUserId: workspace.currentUserId,
      metadata: {
        previousName,
        nextName,
      },
    });
  }

  redirect(buildWorkspacePath({
    feedback: "success",
    message:
      previousName === nextName
        ? "Workspace identity updated."
        : `Workspace renamed to ${nextName}.`,
  }));
}

export async function updateWorkspaceReviewPolicy(formData: FormData) {
  const db = getDb();
  const workspace = await requireWorkspaceOwner();
  const requestedPolicy = getTrimmedFormValue(formData, "reviewPolicy");
  const requireReviewApproval = requestedPolicy === "required";

  if (workspace.requireReviewApproval === requireReviewApproval) {
    redirect(buildWorkspacePath({
      feedback: "success",
      message: requireReviewApproval
        ? "Approval is already required before scheduling."
        : "Approval is already optional before scheduling.",
    }));
  }

  await db
    .update(workspaces)
    .set({
      requireReviewApproval,
      updatedAt: new Date(),
    })
    .where(eq(workspaces.id, workspace.id));

  redirect(buildWorkspacePath({
    feedback: "success",
    message: requireReviewApproval
      ? "Approval is now required before scheduling."
      : "Approval is now optional before scheduling.",
  }));
}

export async function updateWorkspaceTimezone(formData: FormData) {
  const db = getDb();
  const workspace = await requireWorkspaceOwner();
  const timezone = getTrimmedFormValue(formData, "timezone");

  if (!isValidWorkspaceTimezone(timezone)) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: "Choose a valid workspace timezone.",
    }));
  }

  const nextTimezone = normalizeWorkspaceTimezone(timezone);

  if (workspace.timezone === nextTimezone) {
    redirect(buildWorkspacePath({
      feedback: "success",
      message: "Workspace timezone is already up to date.",
    }));
  }

  await db
    .update(workspaces)
    .set({
      timezone: nextTimezone,
      updatedAt: new Date(),
    })
    .where(eq(workspaces.id, workspace.id));

  redirect(buildWorkspacePath({
    feedback: "success",
    message: `Workspace timezone updated to ${nextTimezone}.`,
  }));
}

export async function updateWorkspaceLogo(formData: FormData) {
  const workspace = await requireWorkspaceOwner();
  const uploadedFile = formData.get("logo");

  if (!(uploadedFile instanceof File)) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: "Choose an image file for the workspace logo.",
    }));
  }

  try {
    await uploadWorkspaceLogo({
      workspaceId: workspace.id,
      file: uploadedFile,
    });
  } catch (error) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message:
        error instanceof Error && error.message
          ? error.message
          : "That workspace logo could not be uploaded right now.",
    }));
  }

  redirect(buildWorkspacePath({
    feedback: "success",
    message: "Workspace logo updated.",
  }));
}

export async function clearWorkspaceLogo() {
  const workspace = await requireWorkspaceOwner();

  await removeWorkspaceLogo({
    workspaceId: workspace.id,
  });

  redirect(buildWorkspacePath({
    feedback: "success",
    message: "Workspace logo removed.",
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

  await appendWorkspaceActivityEvent({
    workspaceId: workspace.id,
    eventType: "member_added",
    actorUserId: workspace.currentUserId,
    subjectUserId: matchedUser.id,
    metadata: {
      memberEmail: matchedUser.email,
      role,
    },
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
      status: workspaceInvitations.status,
      expiresAt: workspaceInvitations.expiresAt,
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

  const pendingInvite = existingPendingInvite[0];

  if (pendingInvite) {
    const now = new Date();
    const isExpiredPendingInvite =
      pendingInvite.status === "pending" && pendingInvite.expiresAt <= now;

    if (isExpiredPendingInvite) {
      await db
        .update(workspaceInvitations)
        .set({
          status: "expired",
          updatedAt: now,
        })
        .where(eq(workspaceInvitations.id, pendingInvite.id));
    } else {
      redirect(buildWorkspacePath({
        feedback: "error",
        message: `There is already a pending invitation for ${invitedEmail}.`,
      }));
    }
  }

  const token = createWorkspaceInvitationToken();
  const expiresAt = getWorkspaceInvitationExpiryDate();

  const insertedInvitations = await db.insert(workspaceInvitations).values({
    workspaceId: workspace.id,
    invitedByUserId: workspace.currentUserId,
    invitedEmail,
    role,
    tokenHash: token.tokenHash,
    expiresAt,
  }).returning({
    id: workspaceInvitations.id,
  });

  const invitationId = insertedInvitations[0]?.id ?? null;

  if (invitationId) {
    await appendWorkspaceActivityEvent({
      workspaceId: workspace.id,
      eventType: "invitation_created",
      actorUserId: workspace.currentUserId,
      invitationId,
      metadata: {
        invitedEmail,
        role,
      },
    });
  }

  const invitePath = getWorkspaceInvitationPath(token.rawToken);
  let message = `Invitation created for ${invitedEmail}.`;
  let emailFailed = false;

  try {
    const delivery = await sendWorkspaceInvitationEmail({
      invitedEmail,
      workspaceName: workspace.name,
      inviterName: currentUser.displayName ?? currentUser.email,
      role,
      invitePath,
      expiresAt,
    });

    if (delivery.delivered) {
      message = `Invitation created for ${invitedEmail} and emailed successfully.`;
    } else {
      emailFailed = true;
      message =
        delivery.mode === "resend"
          ? `Invitation created for ${invitedEmail}, but the email provider rejected delivery. Share the invite link manually for now.`
          : `Invitation created for ${invitedEmail}. Email delivery is not configured, so share the invite link manually.`;
    }
  } catch (error) {
    emailFailed = true;
    console.error("[workspace-invite-email-failed]", {
      invitedEmail,
      workspaceId: workspace.id,
      error,
    });
    message = `Invitation created for ${invitedEmail}, but email delivery failed. Share the invite link manually for now.`;
  }

  redirect(buildWorkspacePath({
    feedback: "success",
    message,
    inviteLink: emailFailed ? invitePath : undefined,
  }));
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

  await appendWorkspaceActivityEvent({
    workspaceId: workspace.id,
    eventType: "invitation_revoked",
    actorUserId: workspace.currentUserId,
    invitationId,
    metadata: {
      invitedEmail: matchedInvitation.invitedEmail,
    },
  });

  redirect(buildWorkspacePath({
    feedback: "success",
    message: `Invitation for ${matchedInvitation.invitedEmail} was revoked.`,
  }));
}

export async function copyWorkspaceInvitationLink(formData: FormData) {
  const workspace = await requireWorkspaceOwner();
  const invitationId = Number(getTrimmedFormValue(formData, "invitationId"));

  if (!Number.isInteger(invitationId) || invitationId <= 0) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: "We could not find that invitation.",
    }));
  }

  const refreshedInvitation = await refreshWorkspaceInvitationLink({
    workspaceId: workspace.id,
    invitationId,
  });

  if (!refreshedInvitation.ok) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: refreshedInvitation.message,
    }));
  }

  redirect(buildWorkspacePath({
    feedback: "success",
    message: `Fresh invite link ready for ${refreshedInvitation.invitedEmail}.`,
    inviteLink: refreshedInvitation.invitePath,
  }));
}

export async function resendWorkspaceInvitation(formData: FormData) {
  const workspace = await requireWorkspaceOwner();
  const currentUser = await requireCurrentUser({ onMissing: "throw" });
  const invitationId = Number(getTrimmedFormValue(formData, "invitationId"));

  if (!Number.isInteger(invitationId) || invitationId <= 0) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: "We could not find that invitation.",
    }));
  }

  const refreshedInvitation = await refreshWorkspaceInvitationLink({
    workspaceId: workspace.id,
    invitationId,
  });

  if (!refreshedInvitation.ok) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: refreshedInvitation.message,
    }));
  }

  let message = `Fresh invite link ready for ${refreshedInvitation.invitedEmail}. Share it manually for now.`;
  let emailFailed = false;

  try {
    const delivery = await sendWorkspaceInvitationEmail({
      invitedEmail: refreshedInvitation.invitedEmail,
      workspaceName: workspace.name,
      inviterName: currentUser.displayName ?? currentUser.email,
      role: refreshedInvitation.role,
      invitePath: refreshedInvitation.invitePath,
      expiresAt: refreshedInvitation.expiresAt,
    });

    if (delivery.delivered) {
      message = `Invitation resent to ${refreshedInvitation.invitedEmail}.`;
    } else {
      emailFailed = true;
      message =
        delivery.mode === "resend"
          ? `The email provider rejected delivery, so share the fresh invite link with ${refreshedInvitation.invitedEmail} manually for now.`
          : `Email delivery is not configured, so share the fresh invite link with ${refreshedInvitation.invitedEmail} manually.`;
    }
  } catch (error) {
    emailFailed = true;
    console.error("[workspace-invitation-resend-failed]", {
      invitationId,
      invitedEmail: refreshedInvitation.invitedEmail,
      workspaceId: workspace.id,
      error,
    });

    message = `We generated a fresh invite link for ${refreshedInvitation.invitedEmail}, but email delivery failed. Share it manually for now.`;
  }

  redirect(buildWorkspacePath({
    feedback: "success",
    message,
    inviteLink: emailFailed ? refreshedInvitation.invitePath : undefined,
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

  await appendWorkspaceActivityEvent({
    workspaceId: workspace.id,
    eventType: "member_role_changed",
    actorUserId: workspace.currentUserId,
    subjectUserId: member.userId,
    metadata: {
      memberEmail: member.email,
      fromRole: member.role,
      toRole: nextRole,
    },
  });

  redirect(buildWorkspacePath({
    feedback: "success",
    message: `${member.email} is now ${getWorkspaceRoleLabel(nextRole)}.`,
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

  await appendWorkspaceActivityEvent({
    workspaceId: workspace.id,
    eventType: "member_removed",
    actorUserId: workspace.currentUserId,
    subjectUserId: member.userId,
    metadata: {
      memberEmail: member.email,
      removedRole: member.role,
    },
  });

  redirect(buildWorkspacePath({
    feedback: "success",
    message: `${member.email} was removed from the workspace.`,
  }));
}

export async function leaveWorkspace() {
  const db = getDb();
  const state = await getWorkspaceMembersState();
  const currentMembership = state.members.find(
    (member) => member.userId === state.workspace.currentUserId,
  );

  if (!currentMembership) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: "We could not find your membership for this workspace.",
    }));
  }

  if (currentMembership.role === "owner" && state.ownerCount <= 1) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: "Add or promote another owner before leaving this workspace.",
    }));
  }

  const fallbackMemberships = await db
    .select({
      workspaceId: workspaces.id,
      workspaceName: workspaces.name,
    })
    .from(workspaceMemberships)
    .innerJoin(workspaces, eq(workspaces.id, workspaceMemberships.workspaceId))
    .where(eq(workspaceMemberships.userId, state.workspace.currentUserId))
    .orderBy(asc(workspaces.id));

  const nextWorkspace = fallbackMemberships.find(
    (workspace) => workspace.workspaceId !== state.workspace.id,
  );

  if (!nextWorkspace) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: "Create or join another workspace before leaving this one.",
    }));
  }

  const currentWorkspaceRows = await db
    .select({
      ownerUserId: workspaces.userId,
    })
    .from(workspaces)
    .where(eq(workspaces.id, state.workspace.id))
    .limit(1);

  const currentWorkspace = currentWorkspaceRows[0];

  if (!currentWorkspace) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: "This workspace is no longer available.",
    }));
  }

  const replacementOwnerId =
    currentMembership.role === "owner" && currentWorkspace.ownerUserId === state.workspace.currentUserId
      ? state.members.find(
          (member) =>
            member.userId !== state.workspace.currentUserId && member.role === "owner",
        )?.userId ?? null
      : null;

  await db.transaction(async (tx) => {
    await appendWorkspaceActivityEvent({
      db: tx,
      workspaceId: state.workspace.id,
      eventType: "workspace_left",
      actorUserId: state.workspace.currentUserId,
      subjectUserId: state.workspace.currentUserId,
      metadata: {
        memberEmail: currentMembership.email,
        role: currentMembership.role,
      },
    });

    if (replacementOwnerId) {
      await tx
        .update(workspaces)
        .set({
          userId: replacementOwnerId,
          updatedAt: new Date(),
        })
        .where(eq(workspaces.id, state.workspace.id));
    }

    await tx
      .delete(workspaceMemberships)
      .where(eq(workspaceMemberships.id, currentMembership.membershipId));

    await tx
      .update(users)
      .set({
        activeWorkspaceId: nextWorkspace.workspaceId,
      })
      .where(eq(users.id, state.workspace.currentUserId));
  });

  await setCurrentUserActiveWorkspace(nextWorkspace.workspaceId);
  revalidatePath("/", "layout");

  redirect(buildWorkspacePath({
    feedback: "success",
    message: `You left ${state.workspace.name} and switched to ${nextWorkspace.workspaceName}.`,
  }));
}

export async function transferWorkspaceOwnership(formData: FormData) {
  const db = getDb();
  const workspace = await requireWorkspaceOwner();
  const membershipId = Number(getTrimmedFormValue(formData, "membershipId"));

  if (!Number.isInteger(membershipId) || membershipId <= 0) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: "Choose a teammate to transfer ownership to.",
    }));
  }

  const state = await getWorkspaceMembersState();
  const currentOwnerMembership = state.members.find(
    (member) => member.userId === workspace.currentUserId,
  );
  const nextOwnerMembership = state.members.find(
    (member) => member.membershipId === membershipId,
  );

  if (!currentOwnerMembership || currentOwnerMembership.role !== "owner") {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: "Only workspace admins can transfer ownership.",
    }));
  }

  if (!nextOwnerMembership) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: "That teammate is no longer available in this workspace.",
    }));
  }

  if (nextOwnerMembership.userId === workspace.currentUserId) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: "Choose another teammate to transfer ownership to.",
    }));
  }

  await db.transaction(async (tx) => {
    await tx
      .update(workspaceMemberships)
      .set({
        role: "owner",
        updatedAt: new Date(),
      })
      .where(eq(workspaceMemberships.id, nextOwnerMembership.membershipId));

    await tx
      .update(workspaceMemberships)
      .set({
        role: "member",
        updatedAt: new Date(),
      })
      .where(eq(workspaceMemberships.id, currentOwnerMembership.membershipId));

    await tx
      .update(workspaces)
      .set({
        userId: nextOwnerMembership.userId,
        updatedAt: new Date(),
      })
      .where(eq(workspaces.id, workspace.id));

    await appendWorkspaceActivityEvents(tx, [
      {
        workspaceId: workspace.id,
        eventType: "member_role_changed",
        actorUserId: workspace.currentUserId,
        subjectUserId: nextOwnerMembership.userId,
        metadata: {
          memberEmail: nextOwnerMembership.email,
          fromRole: nextOwnerMembership.role,
          toRole: "owner",
        },
      },
      {
        workspaceId: workspace.id,
        eventType: "member_role_changed",
        actorUserId: workspace.currentUserId,
        subjectUserId: currentOwnerMembership.userId,
        metadata: {
          memberEmail: currentOwnerMembership.email,
          fromRole: currentOwnerMembership.role,
          toRole: "member",
        },
      },
      {
        workspaceId: workspace.id,
        eventType: "ownership_transferred",
        actorUserId: workspace.currentUserId,
        subjectUserId: nextOwnerMembership.userId,
        metadata: {
          previousOwnerEmail: currentOwnerMembership.email,
          nextOwnerEmail: nextOwnerMembership.email,
        },
      },
    ]);
  });

  redirect(buildWorkspacePath({
    feedback: "success",
    message: `Workspace ownership transferred to ${nextOwnerMembership.email}.`,
  }));
}

export async function deleteWorkspace(formData: FormData) {
  const db = getDb();
  const workspace = await requireWorkspaceOwner();
  const confirmationName = normalizeWorkspaceName(getTrimmedFormValue(formData, "confirmationName"));

  if (confirmationName !== workspace.name) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: `Enter ${workspace.name} exactly to confirm workspace deletion.`,
    }));
  }

  const fallbackMemberships = await db
    .select({
      workspaceId: workspaces.id,
      workspaceName: workspaces.name,
    })
    .from(workspaceMemberships)
    .innerJoin(workspaces, eq(workspaces.id, workspaceMemberships.workspaceId))
    .where(eq(workspaceMemberships.userId, workspace.currentUserId))
    .orderBy(asc(workspaces.id));

  const nextWorkspace = fallbackMemberships.find(
    (entry) => entry.workspaceId !== workspace.id,
  );

  if (!nextWorkspace) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: "Create or join another workspace before deleting this one.",
    }));
  }

  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({
        activeWorkspaceId: null,
      })
      .where(eq(users.activeWorkspaceId, workspace.id));

    await appendWorkspaceActivityEvent({
      db: tx,
      workspaceId: workspace.id,
      eventType: "workspace_deleted",
      actorUserId: workspace.currentUserId,
      metadata: {
        workspaceName: workspace.name,
        fallbackWorkspaceId: nextWorkspace.workspaceId,
        fallbackWorkspaceName: nextWorkspace.workspaceName,
      },
    });

    await tx.delete(workspaces).where(eq(workspaces.id, workspace.id));

    await tx
      .update(users)
      .set({
        activeWorkspaceId: nextWorkspace.workspaceId,
      })
      .where(eq(users.id, workspace.currentUserId));
  });

  await setCurrentUserActiveWorkspace(nextWorkspace.workspaceId);
  revalidatePath("/", "layout");

  redirect(buildWorkspacePath({
    feedback: "success",
    message: `${workspace.name} was deleted. You are now in ${nextWorkspace.workspaceName}.`,
  }));
}

export async function switchWorkspace(formData: FormData) {
  const workspaceId = Number(getTrimmedFormValue(formData, "workspaceId"));
  const redirectTo = getLocalRedirectTarget(formData);

  if (!Number.isInteger(workspaceId) || workspaceId <= 0) {
    redirect(buildWorkspacePath({
      feedback: "error",
      message: "We could not switch to that workspace.",
    }));
  }

  await setCurrentUserActiveWorkspace(workspaceId);
  revalidatePath("/", "layout");
  redirect(redirectTo);
}
