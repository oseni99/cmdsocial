import { NextRequest, NextResponse } from "next/server";

import { requireConnectionsAdmin } from "../../connections-admin";
import {
  TikTokOAuthError,
  createTikTokAuthorizationRequest,
  getTikTokConnectionsReturnUrl,
} from "@/lib/connections/tiktok-oauth";

function createConnectionsRedirect(
  feedback: "success" | "error",
  message: string,
) {
  const redirectUrl = new URL(getTikTokConnectionsReturnUrl());

  redirectUrl.searchParams.set("feedback", feedback);
  redirectUrl.searchParams.set("message", message);

  return NextResponse.redirect(redirectUrl);
}

export async function GET(request: NextRequest) {
  try {
    const deniedResponse = await requireConnectionsAdmin(
      request,
      getTikTokConnectionsReturnUrl(),
    );

    if (deniedResponse) {
      return deniedResponse;
    }

    const authorizationRequest = createTikTokAuthorizationRequest(request.url);
    return NextResponse.redirect(authorizationRequest.authorizeUrl);
  } catch (error) {
    const message =
      error instanceof TikTokOAuthError
        ? error.message
        : "The TikTok connect flow could not be started. Check the app configuration and try again.";

    return createConnectionsRedirect("error", message);
  }
}
