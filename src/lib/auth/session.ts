import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq, gt, sql } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { getDatabaseSetupHint } from "@/lib/db/config";
import {
  userSessions,
  users,
  workspaceMemberships,
  workspaces,
} from "@/lib/db/schema";
import type { WorkspaceAccentToken, WorkspaceRole } from "@/lib/workspaces/settings";

const SESSION_COOKIE_NAME = "cmdsocial_session";
const SESSION_DURATION_MS = 1000 * 60 * 60 * 24 * 30;

export class AuthRequiredError extends Error {
  constructor(message = "Authentication required.") {
    super(message);
    this.name = "AuthRequiredError";
  }
}

export class DatabaseUnavailableError extends Error {
  constructor(message = `Database unavailable. ${getDatabaseSetupHint()}`) {
    super(message);
    this.name = "DatabaseUnavailableError";
  }
}

export function isAuthRequiredError(error: unknown): error is AuthRequiredError {
  return error instanceof AuthRequiredError;
}

export function isDatabaseUnavailableError(error: unknown): error is DatabaseUnavailableError {
  return error instanceof DatabaseUnavailableError;
}

function getSessionExpiryDate() {
  return new Date(Date.now() + SESSION_DURATION_MS);
}

function hashSessionToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function getWorkspaceDisplayName(name: string | null | undefined) {
  const trimmedName = name?.trim();
  return trimmedName ? trimmedName : "Workspace";
}

async function readSessionCookie() {
  try {
    const store = await cookies();

    return {
      available: true,
      token: store.get(SESSION_COOKIE_NAME)?.value ?? null,
    };
  } catch {
    return {
      available: false,
      token: null,
    };
  }
}

export async function runSessionDbQuery<T>(operation: () => Promise<T>) {
  try {
    return await operation();
  } catch (error) {
    if (isDatabaseUnavailableError(error)) {
      throw error;
    }

    throw new DatabaseUnavailableError();
  }
}

export async function getSessionCookieState() {
  return readSessionCookie();
}

async function writeSessionCookie(token: string, expiresAt: Date) {
  const store = await cookies();

  store.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function clearSessionCookie() {
  const store = await cookies();

  store.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export async function createUserSession(userId: number) {
  const db = getDb();
  const token = randomBytes(32).toString("base64url");
  const tokenHash = hashSessionToken(token);
  const expiresAt = getSessionExpiryDate();

  await db.insert(userSessions).values({
    userId,
    tokenHash,
    expiresAt,
  });

  await writeSessionCookie(token, expiresAt);

  return {
    token,
    expiresAt,
  };
}

export async function invalidateCurrentSession() {
  const db = getDb();
  const { token } = await readSessionCookie();

  if (token) {
    await db
      .delete(userSessions)
      .where(eq(userSessions.tokenHash, hashSessionToken(token)));
  }

  await clearSessionCookie();
}

export async function getCurrentSession() {
  const db = getDb();
  const { available, token } = await readSessionCookie();

  if (!available || !token) {
    return null;
  }

  const tokenHash = hashSessionToken(token);
  const now = new Date();
  const rows = await runSessionDbQuery(() =>
    db
      .select({
        sessionId: userSessions.id,
        sessionUserId: userSessions.userId,
        sessionExpiresAt: userSessions.expiresAt,
        userId: users.id,
        email: users.email,
        displayName: users.displayName,
        activeWorkspaceId: users.activeWorkspaceId,
        timezone: users.timezone,
      })
      .from(userSessions)
      .innerJoin(users, eq(users.id, userSessions.userId))
      .where(
        and(
          eq(userSessions.tokenHash, tokenHash),
          gt(userSessions.expiresAt, now),
        ),
      )
      .limit(1),
  );

  const session = rows[0] ?? null;

  if (!session) {
    await clearSessionCookie();
    return null;
  }

  await runSessionDbQuery(() =>
    db
      .update(userSessions)
      .set({
        lastSeenAt: now,
      })
      .where(eq(userSessions.id, session.sessionId)),
  );

  return {
    id: session.sessionId,
    userId: session.userId,
    email: session.email,
    displayName: session.displayName,
    activeWorkspaceId: session.activeWorkspaceId,
    timezone: session.timezone,
    expiresAt: session.sessionExpiresAt,
  };
}

export async function requireCurrentUser(options?: {
  onMissing?: "redirect" | "throw";
}) {
  const session = await getCurrentSession();

  if (session) {
    return session;
  }

  if (options?.onMissing === "throw") {
    throw new AuthRequiredError();
  }

  redirect("/login");
}

export async function getCurrentUserDefaultWorkspace() {
  const db = getDb();
  const session = await getCurrentSession();

  if (!session) {
    return null;
  }

  const rows = await db
    .select({
      id: workspaces.id,
      name: workspaces.name,
      accentToken: workspaces.accentToken,
      timezone: workspaces.timezone,
      logoMediaAssetId: workspaces.logoMediaAssetId,
      ownerName: users.displayName,
      ownerEmail: users.email,
    })
    .from(workspaces)
    .innerJoin(
      workspaceMemberships,
      eq(workspaceMemberships.workspaceId, workspaces.id),
    )
    .innerJoin(users, eq(users.id, workspaces.userId))
    .where(
      and(
        eq(workspaceMemberships.userId, session.userId),
        eq(workspaces.id, session.activeWorkspaceId ?? -1),
      ),
    )
    .orderBy(workspaces.id)
    .limit(1);

  if (rows[0]) {
    return rows[0];
  }

  const fallbackRows = await db
    .select({
      id: workspaces.id,
      name: workspaces.name,
      accentToken: workspaces.accentToken,
      timezone: workspaces.timezone,
      logoMediaAssetId: workspaces.logoMediaAssetId,
      ownerName: users.displayName,
      ownerEmail: users.email,
    })
    .from(workspaces)
    .innerJoin(
      workspaceMemberships,
      eq(workspaceMemberships.workspaceId, workspaces.id),
    )
    .innerJoin(users, eq(users.id, workspaces.userId))
    .where(eq(workspaceMemberships.userId, session.userId))
    .orderBy(workspaces.id)
    .limit(1);

  const fallbackWorkspace = fallbackRows[0] ?? null;

  if (fallbackWorkspace) {
    await db
      .update(users)
      .set({
        activeWorkspaceId: fallbackWorkspace.id,
      })
      .where(eq(users.id, session.userId));
  }

  return fallbackWorkspace;
}

export async function listCurrentUserWorkspaces() {
  const db = getDb();
  const session = await getCurrentSession();

  if (!session) {
    return [];
  }

  const rows = await runSessionDbQuery(() =>
    db
      .select({
        workspaceId: workspaces.id,
        workspaceName: workspaces.name,
        accentToken: workspaces.accentToken,
        timezone: workspaces.timezone,
        logoMediaAssetId: workspaces.logoMediaAssetId,
        role: workspaceMemberships.role,
      })
      .from(workspaceMemberships)
      .innerJoin(workspaces, eq(workspaceMemberships.workspaceId, workspaces.id))
      .where(eq(workspaceMemberships.userId, session.userId))
      .orderBy(workspaces.name),
  );

  return rows.map((row) => ({
    id: row.workspaceId,
    name: getWorkspaceDisplayName(row.workspaceName),
    accentToken: row.accentToken as WorkspaceAccentToken,
    timezone: row.timezone,
    logoMediaAssetId: row.logoMediaAssetId,
    role: row.role as WorkspaceRole,
    isActive: row.workspaceId === session.activeWorkspaceId,
  }));
}

export async function setCurrentUserActiveWorkspace(workspaceId: number) {
  const db = getDb();
  const session = await requireCurrentUser({ onMissing: "throw" });

  const membership = await db
    .select({
      id: workspaceMemberships.id,
    })
    .from(workspaceMemberships)
    .where(
      and(
        eq(workspaceMemberships.userId, session.userId),
        eq(workspaceMemberships.workspaceId, workspaceId),
      ),
    )
    .limit(1);

  if (!membership[0]) {
    throw new AuthRequiredError("That workspace is not available for this user.");
  }

  await db
    .update(users)
    .set({
      activeWorkspaceId: workspaceId,
    })
    .where(eq(users.id, session.userId));
}

export async function deleteExpiredSessions() {
  const db = getDb();

  await db.delete(userSessions).where(sql`${userSessions.expiresAt} <= now()`);
}
