import { NextRequest, NextResponse } from "next/server";

import { createUserSession, getCurrentSession, invalidateCurrentSession } from "@/lib/auth/session";
import { readAuthHandoffToken, shouldReplaceSessionWithAuthHandoff } from "@/lib/auth/post-auth";
import { normalizeAuthRedirectPath } from "@/lib/auth/google-oauth";

function createLoginRedirect(
  message: string,
  redirectTo?: string | null,
) {
  const redirectUrl = new URL(
    "/login",
    process.env.APP_URL?.trim() || "http://127.0.0.1:3000",
  );

  redirectUrl.searchParams.set("feedback", "error");
  redirectUrl.searchParams.set("message", message);

  const safeRedirectTo = normalizeAuthRedirectPath(redirectTo);

  if (safeRedirectTo !== "/content") {
    redirectUrl.searchParams.set("redirectTo", safeRedirectTo);
  }

  return NextResponse.redirect(redirectUrl);
}

export async function GET(request: NextRequest) {
  const redirectTo = normalizeAuthRedirectPath(
    request.nextUrl.searchParams.get("redirectTo"),
  );
  const handoffToken = request.nextUrl.searchParams.get("handoff");
  const handoff = handoffToken ? readAuthHandoffToken(handoffToken) : null;
  const session = await getCurrentSession();

  if (
    shouldReplaceSessionWithAuthHandoff({
      currentUserId: session?.userId ?? null,
      handoffUserId: handoff?.userId ?? null,
    }) &&
    handoff
  ) {
    if (session) {
      await invalidateCurrentSession();
    }

    await createUserSession(handoff.userId);
    return NextResponse.redirect(
      new URL(handoff.redirectTo, process.env.APP_URL?.trim() || "http://127.0.0.1:3000"),
    );
  }

  if (!session) {
    return createLoginRedirect(
      "We could not finish signing you in. Try again.",
      redirectTo,
    );
  }

  return NextResponse.redirect(
    new URL(redirectTo, process.env.APP_URL?.trim() || "http://127.0.0.1:3000"),
  );
}
