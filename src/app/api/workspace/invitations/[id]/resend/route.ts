import { NextResponse } from "next/server";

import { requireCurrentUser } from "@/lib/auth/session";
import { requireWorkspaceOwner } from "@/lib/db/workspace";
import { buildAbsoluteAppUrl, sendWorkspaceInvitationEmail } from "@/lib/email/mailer";
import { appendWorkspaceActivityEvent } from "@/lib/workspaces/activity-events";
import { ensurePendingWorkspaceInvitationLink } from "@/lib/workspaces/invitations";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  const invitationId = Number(id);

  if (!Number.isInteger(invitationId) || invitationId <= 0) {
    return NextResponse.json({ error: "Invalid invitation id." }, { status: 400 });
  }

  try {
    const workspace = await requireWorkspaceOwner();
    const currentUser = await requireCurrentUser({ onMissing: "throw" });
    const invitationLink = await ensurePendingWorkspaceInvitationLink({
      workspaceId: workspace.id,
      invitationId,
    });

    if (!invitationLink.ok) {
      return NextResponse.json({ error: invitationLink.message }, { status: 400 });
    }

    const manualInviteLink = buildAbsoluteAppUrl(invitationLink.invitePath);

    let delivery: Awaited<ReturnType<typeof sendWorkspaceInvitationEmail>>;

    try {
      delivery = await sendWorkspaceInvitationEmail({
        invitedEmail: invitationLink.invitedEmail,
        workspaceName: workspace.name,
        inviterName: currentUser.displayName ?? currentUser.email,
        role: invitationLink.role,
        invitePath: invitationLink.invitePath,
        expiresAt: invitationLink.expiresAt,
      });
    } catch (innerError) {
      console.error("[workspace-invitation-resend-failed]", {
        invitationId,
        invitedEmail: invitationLink.invitedEmail,
        workspaceId: workspace.id,
        error: innerError,
      });

      return NextResponse.json({
        message: `Invite link ready for ${invitationLink.invitedEmail}. Copy and share it with them.`,
        inviteLink: manualInviteLink,
      });
    }

    try {
      await appendWorkspaceActivityEvent({
        workspaceId: workspace.id,
        eventType: "invitation_resent",
        actorUserId: workspace.currentUserId,
        invitationId,
        metadata: {
          invitedEmail: invitationLink.invitedEmail,
          role: invitationLink.role,
          deliveryMode: delivery.mode,
          delivered: String(delivery.delivered),
        },
      });
    } catch (innerError) {
      console.error("[workspace-invitation-resend-activity-failed]", {
        invitationId,
        invitedEmail: invitationLink.invitedEmail,
        workspaceId: workspace.id,
        error: innerError,
      });
    }

    return NextResponse.json({
      message: delivery.delivered
        ? `Invitation resent to ${invitationLink.invitedEmail}.`
        : `Invite link ready for ${invitationLink.invitedEmail}. Copy and share it with them.`,
      ...(delivery.delivered ? {} : { inviteLink: manualInviteLink }),
    });
  } catch (error) {
    if (error instanceof Error && error.message) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }
}
