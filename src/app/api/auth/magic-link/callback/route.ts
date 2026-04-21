import { NextRequest, NextResponse } from "next/server";

import { findOrCreateEmailUser } from "@/lib/auth/accounts";
import { consumeAuthMagicLink } from "@/lib/auth/magic-link";
import { getPostAuthCompletionPath } from "@/lib/auth/post-auth";
import { createUserSession } from "@/lib/auth/session";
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

function createPostAuthRedirect(redirectTo?: string | null) {
  return NextResponse.redirect(
    new URL(
      getPostAuthCompletionPath(redirectTo),
      process.env.APP_URL?.trim() || "http://127.0.0.1:3000",
    ),
  );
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
    await createUserSession(user.userId);

    return createPostAuthRedirect(link.redirectTo);
  } catch {
    return createLoginRedirect(
      "error",
      "That sign-in link could not finish opening your workspace. Request a fresh one and try again.",
      link.redirectTo,
    );
  }
}
