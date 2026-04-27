import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { normalizeAuthRedirectPath } from "./google-oauth";

const DEFAULT_APP_URL = "http://127.0.0.1:3000";
const HANDOFF_MAX_AGE_SECONDS = 60 * 5;

type AuthHandoffPayload = {
  iat: number;
  nonce: string;
  userId: number;
  redirectTo: string;
};

function getPrimaryAppUrl() {
  const configuredAppUrl = process.env.APP_URL?.trim();

  if (!configuredAppUrl) {
    return DEFAULT_APP_URL;
  }

  return configuredAppUrl.replace(/\/$/, "");
}

function getAuthHandoffSecret() {
  const secret =
    process.env.GOOGLE_CLIENT_SECRET?.trim() ||
    process.env.YOUTUBE_CLIENT_SECRET?.trim();

  if (!secret) {
    throw new Error("auth_handoff_secret_missing");
  }

  return secret;
}

function signAuthHandoffPayload(encodedPayload: string) {
  return createHmac("sha256", getAuthHandoffSecret())
    .update(encodedPayload)
    .digest("base64url");
}

export function getPostAuthCompletionPath(redirectTo?: string | null) {
  const safeRedirectTo = normalizeAuthRedirectPath(redirectTo);

  if (safeRedirectTo === "/content") {
    return "/api/auth/complete";
  }

  return `/api/auth/complete?redirectTo=${encodeURIComponent(safeRedirectTo)}`;
}

export function shouldReplaceSessionWithAuthHandoff(params: {
  currentUserId?: number | null;
  handoffUserId?: number | null;
}) {
  if (!params.handoffUserId) {
    return false;
  }

  if (!params.currentUserId) {
    return true;
  }

  return params.currentUserId !== params.handoffUserId;
}

export function createAuthHandoffToken(params: {
  userId: number;
  redirectTo?: string | null;
  now?: Date;
}) {
  const payload = Buffer.from(
    JSON.stringify({
      iat: Math.floor((params.now ?? new Date()).getTime() / 1000),
      nonce: randomBytes(24).toString("base64url"),
      userId: params.userId,
      redirectTo: normalizeAuthRedirectPath(params.redirectTo),
    } satisfies AuthHandoffPayload),
  ).toString("base64url");

  return `${payload}.${signAuthHandoffPayload(payload)}`;
}

export function readAuthHandoffToken(token: string, now = new Date()) {
  const [encodedPayload, encodedSignature, ...remainder] = token.split(".");

  if (!encodedPayload || !encodedSignature || remainder.length > 0) {
    return null;
  }

  const expectedSignature = signAuthHandoffPayload(encodedPayload);
  const providedSignatureBuffer = Buffer.from(encodedSignature);
  const expectedSignatureBuffer = Buffer.from(expectedSignature);

  if (
    providedSignatureBuffer.length !== expectedSignatureBuffer.length ||
    !timingSafeEqual(providedSignatureBuffer, expectedSignatureBuffer)
  ) {
    return null;
  }

  let payload: AuthHandoffPayload;

  try {
    payload = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8"),
    ) as AuthHandoffPayload;
  } catch {
    return null;
  }

  if (
    typeof payload.iat !== "number" ||
    !Number.isFinite(payload.iat) ||
    typeof payload.nonce !== "string" ||
    payload.nonce.length === 0 ||
    typeof payload.userId !== "number" ||
    !Number.isInteger(payload.userId) ||
    payload.userId <= 0 ||
    typeof payload.redirectTo !== "string"
  ) {
    return null;
  }

  const tokenAgeSeconds = Math.floor(now.getTime() / 1000) - payload.iat;

  if (tokenAgeSeconds < 0 || tokenAgeSeconds > HANDOFF_MAX_AGE_SECONDS) {
    return null;
  }

  return {
    userId: payload.userId,
    redirectTo: normalizeAuthRedirectPath(payload.redirectTo),
  };
}

export function createPostAuthRedirectUrl(params: {
  userId?: number | null;
  redirectTo?: string | null;
  requestUrl?: string | null;
}) {
  const appUrl = new URL(getPrimaryAppUrl());
  const completionUrl = new URL(getPostAuthCompletionPath(params.redirectTo), appUrl);
  const requestUrl = params.requestUrl ? new URL(params.requestUrl) : null;

  if (
    params.userId &&
    requestUrl &&
    requestUrl.origin !== appUrl.origin
  ) {
    completionUrl.searchParams.delete("redirectTo");
    completionUrl.searchParams.set(
      "handoff",
      createAuthHandoffToken({
        userId: params.userId,
        redirectTo: params.redirectTo,
      }),
    );
  }

  return completionUrl;
}
