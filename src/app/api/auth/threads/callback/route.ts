import { NextRequest, NextResponse } from "next/server";

import { saveThreadsConnectionForDefaultWorkspace } from "@/lib/connections/service";
import {
  ThreadsOAuthError,
  exchangeThreadsAuthorizationCode,
  getAuthenticatedThreadsUser,
  getThreadsConnectionsReturnUrl,
  validateThreadsStateToken,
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
  const error = request.nextUrl.searchParams.get("error");
  const errorDescription = request.nextUrl.searchParams.get("error_description");
  const state = request.nextUrl.searchParams.get("state");
  const code = request.nextUrl.searchParams.get("code");

  if (error) {
    return createConnectionsRedirect(
      "error",
      errorDescription || "The Threads connection request was not completed.",
    );
  }

  if (!state || !validateThreadsStateToken(state)) {
    return createConnectionsRedirect(
      "error",
      "The Threads connect session expired or could not be validated. Start the connect flow again.",
    );
  }

  if (!code) {
    return createConnectionsRedirect(
      "error",
      "Threads did not return an authorization code. Start the connect flow again.",
    );
  }

  try {
    const tokens = await exchangeThreadsAuthorizationCode({
      code,
      requestUrl: request.url,
    });
    const user = await getAuthenticatedThreadsUser(tokens.accessToken);
    const savedConnection = await saveThreadsConnectionForDefaultWorkspace({
      user,
      tokens,
    });

    const actionMessage =
      savedConnection.action === "created"
        ? `Threads is connected as ${savedConnection.accountLabel}.`
        : `Threads is ready again as ${savedConnection.accountLabel}.`;

    return createConnectionsRedirect("success", actionMessage);
  } catch (routeError) {
    const message =
      routeError instanceof ThreadsOAuthError
        ? routeError.message
        : "The Threads connection could not be completed. Check the configuration and try again.";

    return createConnectionsRedirect("error", message);
  }
}
