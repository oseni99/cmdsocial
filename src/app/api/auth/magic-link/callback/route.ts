import { NextRequest, NextResponse } from "next/server";

import { findOrCreateEmailUser } from "@/lib/auth/accounts";
import { consumeAuthMagicLink } from "@/lib/auth/magic-link";
import { createAuthHandoffToken } from "@/lib/auth/post-auth";
import { invalidateCurrentSession } from "@/lib/auth/session";
import { normalizeAuthRedirectPath } from "@/lib/auth/google-oauth";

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

function createPostAuthRedirect(userId: number, redirectTo?: string | null) {
  const appUrl = process.env.APP_URL?.trim() || "http://127.0.0.1:3000";
  const redirectUrl = new URL("/api/auth/complete", appUrl);

  redirectUrl.searchParams.set(
    "handoff",
    createAuthHandoffToken({
      userId,
      redirectTo,
    }),
  );

  return NextResponse.redirect(redirectUrl);
}

export async function GET(request: NextRequest) {
  const rawToken = request.nextUrl.searchParams.get("token");

  if (!rawToken) {
    return createLoginRedirect(
      "error",
      "That sign-in link is missing its token. Request a fresh one.",
      "/content",
    );
  }

  const link = await consumeAuthMagicLink(rawToken);

  if (!link.ok) {
    return createLoginRedirect("error", link.message, "/content");
  }

  try {
    const user = await findOrCreateEmailUser({
      email: link.email,
    });
    await invalidateCurrentSession();

    return createPostAuthRedirect(user.userId, link.redirectTo);
  } catch {
    return createLoginRedirect(
      "error",
      "That sign-in link could not finish opening your workspace. Request a fresh one and try again.",
      link.redirectTo,
    );
  }
}
