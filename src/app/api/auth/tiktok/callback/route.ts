import { NextRequest, NextResponse } from "next/server";

import { saveTikTokConnectionForDefaultWorkspace } from "@/lib/connections/service";
import {
  TikTokOAuthError,
  exchangeTikTokAuthorizationCode,
  getAuthenticatedTikTokUser,
  getTikTokConnectionsReturnUrl,
  validateTikTokStateToken,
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
  const error = request.nextUrl.searchParams.get("error");
  const errorDescription = request.nextUrl.searchParams.get("error_description");
  const state = request.nextUrl.searchParams.get("state");
  const code = request.nextUrl.searchParams.get("code");

  if (error) {
    return createConnectionsRedirect(
      "error",
      errorDescription || "The TikTok connection request was not completed.",
    );
  }

  if (!state || !validateTikTokStateToken(state)) {
    return createConnectionsRedirect(
      "error",
      "The TikTok connect session expired or could not be validated. Start the connect flow again.",
    );
  }

  if (!code) {
    return createConnectionsRedirect(
      "error",
      "TikTok did not return an authorization code. Start the connect flow again.",
    );
  }

  try {
    const tokens = await exchangeTikTokAuthorizationCode({
      code,
      requestUrl: request.url,
      state,
    });
    const user = await getAuthenticatedTikTokUser(tokens.accessToken);
    const savedConnection = await saveTikTokConnectionForDefaultWorkspace({
      user,
      tokens,
    });

    const actionMessage =
      savedConnection.action === "created"
        ? `TikTok is connected as ${savedConnection.accountLabel}.`
        : `TikTok is ready again as ${savedConnection.accountLabel}.`;

    return createConnectionsRedirect("success", actionMessage);
  } catch (routeError) {
    const message =
      routeError instanceof TikTokOAuthError
        ? routeError.message
        : "The TikTok connection could not be completed. Check the configuration and try again.";

    return createConnectionsRedirect("error", message);
  }
}
