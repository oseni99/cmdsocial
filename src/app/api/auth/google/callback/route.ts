import { NextRequest, NextResponse } from "next/server";

import { findOrCreateGoogleUser } from "@/lib/auth/accounts";
import { createPostAuthRedirectUrl } from "@/lib/auth/post-auth";
import { createUserSession } from "@/lib/auth/session";
import {
  exchangeGoogleAuthorizationCode,
  getAuthenticatedGoogleUser,
  GoogleOAuthError,
  normalizeAuthRedirectPath,
  readGoogleStateToken,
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
  const error = request.nextUrl.searchParams.get("error");
  const errorDescription = request.nextUrl.searchParams.get("error_description");
  const state = request.nextUrl.searchParams.get("state");
  const code = request.nextUrl.searchParams.get("code");
  const parsedState = state ? readGoogleStateToken(state) : null;
  const redirectTo = parsedState?.redirectTo ?? "/content";

  if (error) {
    return createLoginRedirect(
      "error",
      errorDescription || "The Google sign-in request was not completed.",
      redirectTo,
    );
  }

  if (!parsedState) {
    return createLoginRedirect(
      "error",
      "The Google sign-in session expired or could not be validated. Start again.",
      "/content",
    );
  }

  if (!code) {
    return createLoginRedirect(
      "error",
      "Google did not return an authorization code. Start the sign-in flow again.",
      redirectTo,
    );
  }

  try {
    const tokens = await exchangeGoogleAuthorizationCode({
      code,
      requestUrl: request.url,
    });
    const googleUser = await getAuthenticatedGoogleUser(tokens.accessToken);

    if (!googleUser.emailVerified) {
      return createLoginRedirect(
        "error",
        "Google did not confirm that this email address is verified yet. Use another sign-in method for now.",
        redirectTo,
      );
    }

    const user = await findOrCreateGoogleUser({
      email: googleUser.email,
      displayName: googleUser.displayName,
      googleSubject: googleUser.subject,
      emailVerifiedAt: new Date(),
    });

    await createUserSession(user.userId);
    return NextResponse.redirect(
      createPostAuthRedirectUrl({
        userId: user.userId,
        redirectTo,
        requestUrl: request.url,
      }),
    );
  } catch (routeError) {
    const message =
      routeError instanceof GoogleOAuthError
        ? routeError.message
        : routeError instanceof Error &&
            (routeError.message === "google_email_conflict" ||
              routeError.message === "google_subject_conflict")
          ? "This Google account could not be linked safely. Sign in with your existing method first, then we can connect Google from inside the account later."
          : "Google sign-in could not be completed. Check the configuration and try again.";

    return createLoginRedirect("error", message, redirectTo);
  }
}
