import { NextRequest, NextResponse } from "next/server";

import { requireConnectionsAdmin } from "../../connections-admin";
import {
  ThreadsOAuthError,
  createThreadsAuthorizationRequest,
  getThreadsConnectionsReturnUrl,
} from "@/lib/connections/threads-oauth";

function createConnectionsRedirect(
  feedback: "success" | "error",
  message: string,
) {
  const redirectUrl = new URL(getThreadsConnectionsReturnUrl());

  redirectUrl.searchParams.set("feedback", feedback);
  redirectUrl.searchParams.set("message", message);

  return NextResponse.redirect(redirectUrl);
}

export async function GET(request: NextRequest) {
  try {
    const deniedResponse = await requireConnectionsAdmin(
      request,
      getThreadsConnectionsReturnUrl(),
    );

    if (deniedResponse) {
      return deniedResponse;
    }

    const authorizationRequest = createThreadsAuthorizationRequest(request.url);
    return NextResponse.redirect(authorizationRequest.authorizeUrl);
  } catch (error) {
    const message =
      error instanceof ThreadsOAuthError
        ? error.message
        : "The Threads connect flow could not be started. Check the app configuration and try again.";

    return createConnectionsRedirect("error", message);
  }
}
