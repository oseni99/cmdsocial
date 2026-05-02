import { NextRequest, NextResponse } from "next/server";

import { requireConnectionsAdmin } from "../../connections-admin";
import {
  X_OAUTH_COOKIE_STATE,
  X_OAUTH_COOKIE_VERIFIER,
  XOAuthError,
  createXAuthorizationRequest,
} from "@/lib/connections/x-oauth";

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

    const authorizationRequest = createXAuthorizationRequest(request.url);
    const response = NextResponse.redirect(authorizationRequest.authorizeUrl);

    response.cookies.set({
      name: X_OAUTH_COOKIE_STATE,
      value: authorizationRequest.state,
      httpOnly: true,
      maxAge: COOKIE_MAX_AGE_SECONDS,
      path: "/",
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    });

    response.cookies.set({
      name: X_OAUTH_COOKIE_VERIFIER,
      value: authorizationRequest.codeVerifier,
      httpOnly: true,
      maxAge: COOKIE_MAX_AGE_SECONDS,
      path: "/",
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    });

    return response;
  } catch (error) {
    const message =
      error instanceof XOAuthError
        ? error.message
        : "The X connect flow could not be started. Check the app configuration and try again.";

    return createConnectionsRedirect(request, "error", message);
  }
}
