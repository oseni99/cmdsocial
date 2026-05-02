import { NextRequest, NextResponse } from "next/server";

import { requireConnectionsAdmin } from "../../connections-admin";
import {
  MetaOAuthError,
  createMetaAuthorizationRequest,
  getMetaConnectionsReturnUrl,
} from "@/lib/connections/meta-oauth";

function createConnectionsRedirect(
  feedback: "success" | "error",
  message: string,
) {
  const redirectUrl = new URL(getMetaConnectionsReturnUrl());

  redirectUrl.searchParams.set("feedback", feedback);
  redirectUrl.searchParams.set("message", message);

  return NextResponse.redirect(redirectUrl);
}

export async function GET(request: NextRequest) {
  try {
    const deniedResponse = await requireConnectionsAdmin(
      request,
      getMetaConnectionsReturnUrl(),
    );

    if (deniedResponse) {
      return deniedResponse;
    }

    const requestedScopeSet = request.nextUrl.searchParams.get("scope");
    const authorizationRequest = createMetaAuthorizationRequest(
      request.url,
      requestedScopeSet === "facebook" ? "facebook" : "all",
    );
    return NextResponse.redirect(authorizationRequest.authorizeUrl);
  } catch (error) {
    const message =
      error instanceof MetaOAuthError
        ? error.message
        : "The Meta connect flow could not be started. Check the app configuration and try again.";

    return createConnectionsRedirect("error", message);
  }
}
