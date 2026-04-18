import { NextRequest, NextResponse } from "next/server";

import { saveYouTubeConnectionForDefaultWorkspace } from "@/lib/connections/service";
import {
  exchangeYouTubeAuthorizationCode,
  getAuthenticatedYouTubeChannel,
  getYouTubeConnectionsReturnUrl,
  validateYouTubeStateToken,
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
  const error = request.nextUrl.searchParams.get("error");
  const errorDescription = request.nextUrl.searchParams.get("error_description");
  const state = request.nextUrl.searchParams.get("state");
  const code = request.nextUrl.searchParams.get("code");

  if (error) {
    return createConnectionsRedirect(
      "error",
      errorDescription || "The YouTube connection request was not completed.",
    );
  }

  if (!state || !validateYouTubeStateToken(state)) {
    return createConnectionsRedirect(
      "error",
      "The YouTube connect session expired or could not be validated. Start the connect flow again.",
    );
  }

  if (!code) {
    return createConnectionsRedirect(
      "error",
      "Google did not return an authorization code. Start the YouTube connect flow again.",
    );
  }

  try {
    const tokens = await exchangeYouTubeAuthorizationCode({
      code,
      requestUrl: request.url,
    });
    const channel = await getAuthenticatedYouTubeChannel(tokens.accessToken);
    const savedConnection = await saveYouTubeConnectionForDefaultWorkspace({
      channel,
      tokens,
    });

    const actionMessage =
      savedConnection.action === "created"
        ? `YouTube is connected as ${savedConnection.accountLabel}.`
        : `YouTube is ready again as ${savedConnection.accountLabel}.`;

    return createConnectionsRedirect("success", actionMessage);
  } catch (routeError) {
    const message =
      routeError instanceof YouTubeOAuthError
        ? routeError.message
        : "The YouTube connection could not be completed. Check the configuration and try again.";

    return createConnectionsRedirect("error", message);
  }
}
