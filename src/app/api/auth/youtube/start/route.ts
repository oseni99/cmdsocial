import { NextRequest, NextResponse } from "next/server";

import { requireConnectionsAdmin } from "../../connections-admin";
import {
  createYouTubeAuthorizationRequest,
  getYouTubeConnectionsReturnUrl,
  YouTubeOAuthError,
} from "@/lib/connections/youtube-oauth";

function createConnectionsRedirect(
  feedback: "success" | "error",
  message: string,
) {
  const redirectUrl = new URL(getYouTubeConnectionsReturnUrl());

  redirectUrl.searchParams.set("feedback", feedback);
  redirectUrl.searchParams.set("message", message);

  return NextResponse.redirect(redirectUrl);
}

export async function GET(request: NextRequest) {
  try {
    const deniedResponse = await requireConnectionsAdmin(
      request,
      getYouTubeConnectionsReturnUrl(),
    );

    if (deniedResponse) {
      return deniedResponse;
    }

    const authorizationRequest = createYouTubeAuthorizationRequest(request.url);
    return NextResponse.redirect(authorizationRequest.authorizeUrl);
  } catch (error) {
    const message =
      error instanceof YouTubeOAuthError
        ? error.message
        : "The YouTube connect flow could not be started. Check the app configuration and try again.";

    return createConnectionsRedirect("error", message);
  }
}
