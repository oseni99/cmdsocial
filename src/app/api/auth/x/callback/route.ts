import { NextRequest, NextResponse } from "next/server";

import { saveXConnectionForDefaultWorkspace } from "@/lib/connections/service";
import {
  X_OAUTH_COOKIE_STATE,
  X_OAUTH_COOKIE_VERIFIER,
  XOAuthError,
  exchangeXAuthorizationCode,
  getAuthenticatedXUser,
} from "@/lib/connections/x-oauth";

function withClearedPkceCookies(response: NextResponse) {
  response.cookies.set({
    name: X_OAUTH_COOKIE_STATE,
    value: "",
    httpOnly: true,
    maxAge: 0,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });

  response.cookies.set({
    name: X_OAUTH_COOKIE_VERIFIER,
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

  return withClearedPkceCookies(NextResponse.redirect(redirectUrl));
}

export async function GET(request: NextRequest) {
  const error = request.nextUrl.searchParams.get("error");
  const errorDescription = request.nextUrl.searchParams.get("error_description");
  const state = request.nextUrl.searchParams.get("state");
  const code = request.nextUrl.searchParams.get("code");
  const storedState = request.cookies.get(X_OAUTH_COOKIE_STATE)?.value ?? null;
  const codeVerifier = request.cookies.get(X_OAUTH_COOKIE_VERIFIER)?.value ?? null;

  if (error) {
    return createConnectionsRedirect(
      request,
      "error",
      errorDescription || "The X connection request was not completed.",
    );
  }

  if (!state || !storedState || state !== storedState || !codeVerifier) {
    return createConnectionsRedirect(
      request,
      "error",
      "The X connect session expired or could not be validated. Start the connect flow again.",
    );
  }

  if (!code) {
    return createConnectionsRedirect(
      request,
      "error",
      "X did not return an authorization code. Start the connect flow again.",
    );
  }

  try {
    const tokens = await exchangeXAuthorizationCode({
      code,
      codeVerifier,
      requestUrl: request.url,
    });
    const xUser = await getAuthenticatedXUser(tokens.accessToken);
    const savedConnection = await saveXConnectionForDefaultWorkspace({
      user: xUser,
      tokens,
    });

    const actionMessage =
      savedConnection.action === "created"
        ? `X is connected as ${savedConnection.accountLabel}.`
        : `X is ready again as ${savedConnection.accountLabel}.`;

    return createConnectionsRedirect(request, "success", actionMessage);
  } catch (error) {
    const message =
      error instanceof XOAuthError
        ? error.message
        : "The X connection could not be completed. Check the configuration and try again.";

    return createConnectionsRedirect(request, "error", message);
  }
}
