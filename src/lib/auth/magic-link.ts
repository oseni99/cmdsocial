import { createHash, randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { authMagicLinks } from "@/lib/db/schema";

import { normalizeAuthRedirectPath } from "./google-oauth";
import { normalizeEmail } from "./user-provisioning";

const MAGIC_LINK_DURATION_MS = 1000 * 60 * 20;

function hashMagicLinkToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function createMagicLinkToken() {
  const rawToken = randomBytes(32).toString("base64url");

  return {
    rawToken,
    tokenHash: hashMagicLinkToken(rawToken),
  };
}

export function getMagicLinkExpiryDate() {
  return new Date(Date.now() + MAGIC_LINK_DURATION_MS);
}

export function getMagicLinkPath(rawToken: string) {
  return `/api/auth/magic-link/callback?token=${encodeURIComponent(rawToken)}`;
}

export function canUseMagicLink(params: {
  expiresAt: Date;
  usedAt: Date | null;
  now?: Date;
}) {
  const now = params.now ?? new Date();

  if (params.usedAt) {
    return {
      ok: false,
      message: "That sign-in link has already been used. Request a fresh one.",
    } as const;
  }

  if (params.expiresAt <= now) {
    return {
      ok: false,
      message: "That sign-in link expired. Request a fresh one.",
    } as const;
  }

  return {
    ok: true,
  } as const;
}

export async function createAuthMagicLink(params: {
  email: string;
  redirectTo?: string | null;
}) {
  const db = getDb();
  const { rawToken, tokenHash } = createMagicLinkToken();
  const expiresAt = getMagicLinkExpiryDate();

  await db.insert(authMagicLinks).values({
    email: normalizeEmail(params.email),
    tokenHash,
    redirectTo: normalizeAuthRedirectPath(params.redirectTo),
    expiresAt,
  });

  return {
    rawToken,
    expiresAt,
    path: getMagicLinkPath(rawToken),
  };
}

export async function consumeAuthMagicLink(rawToken: string) {
  const db = getDb();
  const tokenHash = hashMagicLinkToken(rawToken);

  const rows = await db
    .select({
      id: authMagicLinks.id,
      email: authMagicLinks.email,
      redirectTo: authMagicLinks.redirectTo,
      expiresAt: authMagicLinks.expiresAt,
      usedAt: authMagicLinks.usedAt,
    })
    .from(authMagicLinks)
    .where(eq(authMagicLinks.tokenHash, tokenHash))
    .limit(1);

  const link = rows[0];

  if (!link) {
    return {
      ok: false,
      message: "That sign-in link could not be found.",
    } as const;
  }

  const policy = canUseMagicLink({
    expiresAt: link.expiresAt,
    usedAt: link.usedAt,
  });

  if (!policy.ok) {
    return policy;
  }

  const now = new Date();

  await db
    .update(authMagicLinks)
    .set({
      usedAt: now,
    })
    .where(
      and(
        eq(authMagicLinks.id, link.id),
        eq(authMagicLinks.tokenHash, tokenHash),
      ),
    );

  return {
    ok: true,
    email: normalizeEmail(link.email),
    redirectTo: normalizeAuthRedirectPath(link.redirectTo),
  } as const;
}
