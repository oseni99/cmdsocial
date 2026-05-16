import { NextResponse } from "next/server";

import { requireCurrentUser } from "@/lib/auth/session";
import { requireWorkspaceOwner } from "@/lib/db/workspace";
import { buildAbsoluteAppUrl, sendWorkspaceInvitationEmail } from "@/lib/email/mailer";
import { appendWorkspaceActivityEvent } from "@/lib/workspaces/activity-events";
import { refreshWorkspaceInvitationLink } from "@/lib/workspaces/invitations";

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
    const refreshedInvitation = await refreshWorkspaceInvitationLink({
      workspaceId: workspace.id,
      invitationId,
    });

    if (!refreshedInvitation.ok) {
      return NextResponse.json({ error: refreshedInvitation.message }, { status: 400 });
    }

    const manualInviteLink = buildAbsoluteAppUrl(refreshedInvitation.invitePath);

    try {
      await appendWorkspaceActivityEvent({
        workspaceId: workspace.id,
        eventType: "invitation_link_refreshed",
        actorUserId: workspace.currentUserId,
        invitationId,
        metadata: {
          invitedEmail: refreshedInvitation.invitedEmail,
          role: refreshedInvitation.role,
          source: "resend",
        },
      });

      const delivery = await sendWorkspaceInvitationEmail({
        invitedEmail: refreshedInvitation.invitedEmail,
        workspaceName: workspace.name,
        inviterName: currentUser.displayName ?? currentUser.email,
        role: refreshedInvitation.role,
        invitePath: refreshedInvitation.invitePath,
        expiresAt: refreshedInvitation.expiresAt,
      });

      await appendWorkspaceActivityEvent({
        workspaceId: workspace.id,
        eventType: "invitation_resent",
        actorUserId: workspace.currentUserId,
        invitationId,
        metadata: {
          invitedEmail: refreshedInvitation.invitedEmail,
          role: refreshedInvitation.role,
          deliveryMode: delivery.mode,
          delivered: String(delivery.delivered),
        },
      });

      const message = delivery.delivered
        ? `Invitation resent to ${refreshedInvitation.invitedEmail}.`
        : delivery.mode === "resend"
          ? `The email provider could not send the message, so share the fresh invite link with ${refreshedInvitation.invitedEmail} manually.`
          : `Email delivery is not configured, so share the fresh invite link with ${refreshedInvitation.invitedEmail} manually.`;

      return NextResponse.json({
        message,
        ...(delivery.delivered ? {} : { inviteLink: manualInviteLink }),
      });
    } catch (innerError) {
      console.error("[workspace-invitation-resend-partial-failure]", {
        invitationId,
        workspaceId: workspace.id,
        invitedEmail: refreshedInvitation.invitedEmail,
        error: innerError,
      });

      return NextResponse.json({
        message: `We refreshed the invite for ${refreshedInvitation.invitedEmail}, but sending email did not finish. Share this link manually.`,
        inviteLink: manualInviteLink,
      });
    }
  } catch (error) {
    if (error instanceof Error && error.message) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }
}
