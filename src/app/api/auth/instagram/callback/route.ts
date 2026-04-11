import { NextRequest, NextResponse } from "next/server";

import {
  InstagramOAuthError,
  exchangeInstagramAuthorizationCode,
  getAuthenticatedInstagramUser,
  getInstagramConnectionsReturnUrl,
  saveInstagramConnectionForDefaultWorkspace,
  validateInstagramStateToken,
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
  const error = request.nextUrl.searchParams.get("error");
  const errorDescription = request.nextUrl.searchParams.get("error_description");
  const state = request.nextUrl.searchParams.get("state");
  const code = request.nextUrl.searchParams.get("code");

  if (error) {
    return createConnectionsRedirect(
      "error",
      errorDescription || "The Instagram connection request was not completed.",
    );
  }

  if (!state || !validateInstagramStateToken(state)) {
    return createConnectionsRedirect(
      "error",
      "The Instagram connect session expired or could not be validated. Start the connect flow again.",
    );
  }

  if (!code) {
    return createConnectionsRedirect(
      "error",
      "Instagram did not return an authorization code. Start the connect flow again.",
    );
  }

  try {
    const tokens = await exchangeInstagramAuthorizationCode({
      code,
      requestUrl: request.url,
    });
    const user = await getAuthenticatedInstagramUser(tokens.accessToken);
    const savedConnection = await saveInstagramConnectionForDefaultWorkspace({
      user,
      tokens,
    });

    const actionMessage =
      savedConnection.action === "created"
        ? `Instagram is connected as ${savedConnection.accountLabel}.`
        : `Instagram is ready again as ${savedConnection.accountLabel}.`;

    return createConnectionsRedirect("success", actionMessage);
  } catch (routeError) {
    const message =
      routeError instanceof InstagramOAuthError
        ? routeError.message
        : "The Instagram connection could not be completed. Check the configuration and try again.";

    return createConnectionsRedirect("error", message);
  }
}
