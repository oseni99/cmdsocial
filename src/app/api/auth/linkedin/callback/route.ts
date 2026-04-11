import { NextRequest, NextResponse } from "next/server";

import { saveLinkedInConnectionForDefaultWorkspace } from "@/lib/connections/service";
import {
  LINKEDIN_OAUTH_COOKIE_STATE,
  LinkedInOAuthError,
  exchangeLinkedInAuthorizationCode,
  getAuthenticatedLinkedInUser,
} from "@/lib/connections/linkedin-oauth";

function withClearedStateCookie(response: NextResponse) {
  response.cookies.set({
    name: LINKEDIN_OAUTH_COOKIE_STATE,
    value: "",
    httpOnly: true,
    maxAge: 0,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });

  return response;
}

function createConnectionsRedirect(
  request: NextRequest,
  feedback: "success" | "error",
  message: string,
) {
  const redirectUrl = new URL("/connections", request.url);

  redirectUrl.searchParams.set("feedback", feedback);
  redirectUrl.searchParams.set("message", message);

  return withClearedStateCookie(NextResponse.redirect(redirectUrl));
}

export async function GET(request: NextRequest) {
  const error = request.nextUrl.searchParams.get("error");
  const errorDescription = request.nextUrl.searchParams.get("error_description");
  const state = request.nextUrl.searchParams.get("state");
  const code = request.nextUrl.searchParams.get("code");
  const storedState = request.cookies.get(LINKEDIN_OAUTH_COOKIE_STATE)?.value ?? null;

  if (error) {
    return createConnectionsRedirect(
      request,
      "error",
      errorDescription || "The LinkedIn connection request was not completed.",
    );
  }

  if (!state || !storedState || state !== storedState) {
    return createConnectionsRedirect(
      request,
      "error",
      "The LinkedIn connect session expired or could not be validated. Start the connect flow again.",
    );
  }

  if (!code) {
    return createConnectionsRedirect(
      request,
      "error",
      "LinkedIn did not return an authorization code. Start the connect flow again.",
    );
  }

  try {
    const tokens = await exchangeLinkedInAuthorizationCode({
      code,
      requestUrl: request.url,
    });
    const user = await getAuthenticatedLinkedInUser(tokens.accessToken);
    const savedConnection = await saveLinkedInConnectionForDefaultWorkspace({
      user,
      tokens,
    });

    const actionMessage =
      savedConnection.action === "created"
        ? `LinkedIn is connected as ${savedConnection.accountLabel}.`
        : `LinkedIn is ready again as ${savedConnection.accountLabel}.`;

    return createConnectionsRedirect(request, "success", actionMessage);
  } catch (routeError) {
    const message =
      routeError instanceof LinkedInOAuthError
        ? routeError.message
        : "The LinkedIn connection could not be completed. Check the configuration and try again.";

    return createConnectionsRedirect(request, "error", message);
  }
}
