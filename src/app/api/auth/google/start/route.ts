import { NextRequest, NextResponse } from "next/server";

import {
  createGoogleAuthorizationRequest,
  GoogleOAuthError,
  normalizeAuthRedirectPath,
} from "@/lib/auth/google-oauth";

function createLoginRedirect(
  feedback: "success" | "error",
  message: string,
  redirectTo?: string | null,
) {
  const redirectUrl = new URL("/login", process.env.APP_URL?.trim() || "http://127.0.0.1:3000");

  redirectUrl.searchParams.set("feedback", feedback);
  redirectUrl.searchParams.set("message", message);

  const safeRedirectTo = normalizeAuthRedirectPath(redirectTo);

  if (safeRedirectTo !== "/content") {
    redirectUrl.searchParams.set("redirectTo", safeRedirectTo);
  }

  return NextResponse.redirect(redirectUrl);
}

export async function GET(request: NextRequest) {
  const redirectTo = request.nextUrl.searchParams.get("redirectTo");

  try {
    const authorizationRequest = createGoogleAuthorizationRequest({
      requestUrl: request.url,
      redirectTo,
    });
    return NextResponse.redirect(authorizationRequest.authorizeUrl);
  } catch (error) {
    const message =
      error instanceof GoogleOAuthError
        ? error.message
        : "Google sign-in could not be started. Check the app configuration and try again.";

    return createLoginRedirect("error", message, redirectTo);
  }
}
