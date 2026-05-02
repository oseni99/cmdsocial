import { NextRequest, NextResponse } from "next/server";

import { getCurrentUserWorkspaceAccess } from "@/lib/db/workspace";

const CONNECTIONS_ADMIN_MESSAGE =
  "Only workspace admins can connect or reconnect shared accounts.";

export async function requireConnectionsAdmin(
  request: NextRequest,
  connectionsReturnUrl: string,
) {
  const workspaceAccess = await getCurrentUserWorkspaceAccess();

  if (!workspaceAccess) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("redirectTo", "/connections");
    loginUrl.searchParams.set("feedback", "error");
    loginUrl.searchParams.set("message", CONNECTIONS_ADMIN_MESSAGE);
    return NextResponse.redirect(loginUrl);
  }

  if (workspaceAccess.role !== "owner") {
    const redirectUrl = new URL(connectionsReturnUrl);
    redirectUrl.searchParams.set("feedback", "error");
    redirectUrl.searchParams.set("message", CONNECTIONS_ADMIN_MESSAGE);
    return NextResponse.redirect(redirectUrl);
  }

  return null;
}
