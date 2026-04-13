import { NextRequest, NextResponse } from "next/server";

import { saveMetaConnectionsForDefaultWorkspace } from "@/lib/connections/service";
import {
  MetaOAuthError,
  discoverMetaDestinations,
  exchangeMetaAuthorizationCode,
  getAuthenticatedMetaUser,
  getMetaConnectionsReturnUrl,
  readMetaStateToken,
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
  const error = request.nextUrl.searchParams.get("error");
  const errorDescription = request.nextUrl.searchParams.get("error_description");
  const state = request.nextUrl.searchParams.get("state");
  const code = request.nextUrl.searchParams.get("code");

  if (error) {
    return createConnectionsRedirect(
      "error",
      errorDescription || "The Meta connection request was not completed.",
    );
  }

  const statePayload = state ? readMetaStateToken(state) : null;

  if (!statePayload) {
    return createConnectionsRedirect(
      "error",
      "The Meta connect session expired or could not be validated. Start the connect flow again.",
    );
  }

  if (!code) {
    return createConnectionsRedirect(
      "error",
      "Meta did not return an authorization code. Start the connect flow again.",
    );
  }

  try {
    const tokens = await exchangeMetaAuthorizationCode({
      code,
      requestUrl: request.url,
      scopeSet: statePayload.scopeSet,
    });
    const user = await getAuthenticatedMetaUser(tokens.accessToken);
    const destinations = await discoverMetaDestinations(tokens.accessToken);

    if (
      destinations.facebookPages.length === 0 &&
      destinations.instagramAccounts.length === 0
    ) {
      return createConnectionsRedirect(
        "success",
        "Meta connected successfully, but this account does not currently expose any Facebook Pages or linked Instagram professional accounts for CMD Social to use yet.",
      );
    }

    const savedConnections = await saveMetaConnectionsForDefaultWorkspace({
      user,
      tokens,
      destinations,
    });

    return createConnectionsRedirect(
      "success",
      `Meta is connected. Saved ${savedConnections.facebookPageCount} Facebook page${savedConnections.facebookPageCount === 1 ? "" : "s"} and ${savedConnections.instagramAccountCount} Instagram account${savedConnections.instagramAccountCount === 1 ? "" : "s"}.`,
    );
  } catch (routeError) {
    const message =
      routeError instanceof MetaOAuthError
        ? routeError.message
        : "The Meta connection could not be completed. Check the configuration and try again.";

    return createConnectionsRedirect("error", message);
  }
}
