import { NextResponse } from "next/server";

import { requireWorkspaceOwner } from "@/lib/db/workspace";
import { buildAbsoluteAppUrl } from "@/lib/email/mailer";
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
    const invitationLink = await ensurePendingWorkspaceInvitationLink({
      workspaceId: workspace.id,
      invitationId,
    });

    if (!invitationLink.ok) {
      return NextResponse.json({ error: invitationLink.message }, { status: 400 });
    }

    return NextResponse.json({
      inviteLink: buildAbsoluteAppUrl(invitationLink.invitePath),
    });
  } catch {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }
}
