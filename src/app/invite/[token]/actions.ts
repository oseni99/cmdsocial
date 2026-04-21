"use server";

import { redirect } from "next/navigation";

import { acceptWorkspaceInvitation, getWorkspaceInvitationByToken } from "@/lib/workspaces/invitations";

export async function acceptInvitationAction(formData: FormData) {
  const token = typeof formData.get("token") === "string" ? String(formData.get("token")) : "";

  if (!token) {
    redirect("/login?feedback=error&message=That%20invitation%20is%20missing%20a%20token.");
  }

  const invitation = await getWorkspaceInvitationByToken(token);

  if (!invitation) {
    redirect("/login?feedback=error&message=That%20invitation%20could%20not%20be%20found.");
  }

  const result = await acceptWorkspaceInvitation(token);

  if (!result.ok) {
    redirect(`/invite/${encodeURIComponent(token)}?feedback=error&message=${encodeURIComponent(result.message)}`);
  }

  redirect(`/workspace?feedback=success&message=${encodeURIComponent(`You joined ${result.workspaceName}.`)}`);
}
