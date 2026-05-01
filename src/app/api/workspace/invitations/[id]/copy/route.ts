import { NextResponse } from "next/server";

import { requireWorkspaceOwner } from "@/lib/db/workspace";
import { buildAbsoluteAppUrl } from "@/lib/email/mailer";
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
    const refreshedInvitation = await refreshWorkspaceInvitationLink({
      workspaceId: workspace.id,
      invitationId,
    });

    if (!refreshedInvitation.ok) {
      return NextResponse.json({ error: refreshedInvitation.message }, { status: 400 });
    }

    await appendWorkspaceActivityEvent({
      workspaceId: workspace.id,
      eventType: "invitation_link_refreshed",
      actorUserId: workspace.currentUserId,
      invitationId,
      metadata: {
        invitedEmail: refreshedInvitation.invitedEmail,
        role: refreshedInvitation.role,
        source: "copy_link",
      },
    });

    return NextResponse.json({
      inviteLink: buildAbsoluteAppUrl(refreshedInvitation.invitePath),
    });
  } catch {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }
}
