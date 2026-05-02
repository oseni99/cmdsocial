import { NextRequest, NextResponse } from "next/server";

import { requireConnectionsAdmin } from "../../connections-admin";
import {
  LINKEDIN_OAUTH_COOKIE_STATE,
  LinkedInOAuthError,
  createLinkedInAuthorizationRequest,
} from "@/lib/connections/linkedin-oauth";

const COOKIE_MAX_AGE_SECONDS = 60 * 10;

function createConnectionsRedirect(
  request: NextRequest,
  feedback: "success" | "error",
  message: string,
) {
  const redirectUrl = new URL("/connections", request.url);

  redirectUrl.searchParams.set("feedback", feedback);
  redirectUrl.searchParams.set("message", message);

  return NextResponse.redirect(redirectUrl);
}

export async function GET(request: NextRequest) {
  try {
    const deniedResponse = await requireConnectionsAdmin(
      request,
      new URL("/connections", request.url).toString(),
    );

    if (deniedResponse) {
      return deniedResponse;
    }

    const authorizationRequest = createLinkedInAuthorizationRequest(request.url);
    const response = NextResponse.redirect(authorizationRequest.authorizeUrl);

    response.cookies.set({
      name: LINKEDIN_OAUTH_COOKIE_STATE,
      value: authorizationRequest.state,
      httpOnly: true,
      maxAge: COOKIE_MAX_AGE_SECONDS,
      path: "/",
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    });

    return response;
  } catch (error) {
    const message =
      error instanceof LinkedInOAuthError
        ? error.message
        : "The LinkedIn connect flow could not be started. Check the app configuration and try again.";

    return createConnectionsRedirect(request, "error", message);
  }
}
