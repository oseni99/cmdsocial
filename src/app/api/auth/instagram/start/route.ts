import { NextRequest, NextResponse } from "next/server";

import { requireConnectionsAdmin } from "../../connections-admin";
import {
  InstagramOAuthError,
  createInstagramAuthorizationRequest,
  getInstagramConnectionsReturnUrl,
} from "@/lib/connections/instagram-oauth";

function createConnectionsRedirect(
  feedback: "success" | "error",
  message: string,
) {
  const redirectUrl = new URL(getInstagramConnectionsReturnUrl());

  redirectUrl.searchParams.set("feedback", feedback);
  redirectUrl.searchParams.set("message", message);

  return NextResponse.redirect(redirectUrl);
}

export async function GET(request: NextRequest) {
  try {
    const deniedResponse = await requireConnectionsAdmin(
      request,
      getInstagramConnectionsReturnUrl(),
    );

    if (deniedResponse) {
      return deniedResponse;
    }

    const authorizationRequest = createInstagramAuthorizationRequest(request.url);
    return NextResponse.redirect(authorizationRequest.authorizeUrl);
  } catch (error) {
    const message =
      error instanceof InstagramOAuthError
        ? error.message
        : "The Instagram connect flow could not be started. Check the app configuration and try again.";

    return createConnectionsRedirect("error", message);
  }
}
