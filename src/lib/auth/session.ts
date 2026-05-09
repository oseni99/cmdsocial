import { auth as getClerkAuth, currentUser as getClerkCurrentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";

import { findOrCreateClerkUser } from "@/lib/auth/accounts";
import { getDb } from "@/lib/db/client";
import { getDatabaseSetupHint } from "@/lib/db/config";
import {
  users,
  workspaceMemberships,
  workspaces,
} from "@/lib/db/schema";
import type { WorkspaceAccentToken, WorkspaceRole } from "@/lib/workspaces/settings";

type CurrentProductSession = {
  userId: number;
  email: string;
  displayName: string | null;
  activeWorkspaceId: number | null;
  timezone: string;
};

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

function getWorkspaceDisplayName(name: string | null | undefined) {
  const trimmedName = name?.trim();
  return trimmedName ? trimmedName : "Workspace";
}

function isMissingClerkMiddlewareError(error: unknown) {
  return (
    error instanceof Error &&
    (error.message.includes("clerkMiddleware() was not run") ||
      error.message.includes("can't detect usage of clerkMiddleware"))
  );
}

function getClerkDisplayName(user: Awaited<ReturnType<typeof getClerkCurrentUser>>) {
  if (!user) {
    return null;
  }

  const fullName = user.fullName?.trim();

  if (fullName) {
    return fullName;
  }

  const composedName = [user.firstName, user.lastName]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join(" ");

  return composedName || null;
}

function getVerifiedClerkEmail(user: Awaited<ReturnType<typeof getClerkCurrentUser>>) {
  if (!user) {
    return null;
  }

  const primaryEmail = user.primaryEmailAddress;

  if (primaryEmail?.emailAddress && primaryEmail.verification?.status === "verified") {
    return primaryEmail.emailAddress;
  }

  return user.emailAddresses.find(
    (emailAddress) => emailAddress.verification?.status === "verified",
  )?.emailAddress ?? null;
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

async function getClerkBackedSession(): Promise<CurrentProductSession | null> {
  let clerkAuth: Awaited<ReturnType<typeof getClerkAuth>>;

  try {
    clerkAuth = await getClerkAuth();
  } catch (error) {
    if (isMissingClerkMiddlewareError(error)) {
      return null;
    }

    throw error;
  }

  if (!clerkAuth.userId) {
    return null;
  }

  const clerkUser = await getClerkCurrentUser();

  if (!clerkUser) {
    return null;
  }

  const email = getVerifiedClerkEmail(clerkUser);

  if (!email) {
    return null;
  }

  const db = getDb();

  const existingRows = await db
    .select({
      userId: users.id,
      email: users.email,
      displayName: users.displayName,
      activeWorkspaceId: users.activeWorkspaceId,
      timezone: users.timezone,
      deactivatedAt: users.deactivatedAt,
    })
    .from(users)
    .where(eq(users.clerkUserId, clerkUser.id))
    .limit(1);
  const existingUser = existingRows[0];

  if (existingUser) {
    if (existingUser.deactivatedAt) {
      return null;
    }

    return {
      userId: existingUser.userId,
      email: existingUser.email,
      displayName: existingUser.displayName,
      activeWorkspaceId: existingUser.activeWorkspaceId,
      timezone: existingUser.timezone,
    };
  }

  const mappedUser = await findOrCreateClerkUser({
    clerkUserId: clerkUser.id,
    displayName: getClerkDisplayName(clerkUser),
    email,
    emailVerifiedAt: new Date(),
  });

  const localRows = await db
    .select({
      userId: users.id,
      email: users.email,
      displayName: users.displayName,
      activeWorkspaceId: users.activeWorkspaceId,
      timezone: users.timezone,
    })
    .from(users)
    .where(eq(users.id, mappedUser.userId))
    .limit(1);
  const localUser = localRows[0];

  if (!localUser) {
    return null;
  }

  return {
    userId: localUser.userId,
    email: localUser.email,
    displayName: localUser.displayName,
    activeWorkspaceId: localUser.activeWorkspaceId ?? mappedUser.workspaceId,
    timezone: localUser.timezone,
  };
}

export async function getCurrentSession() {
  return getClerkBackedSession();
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
