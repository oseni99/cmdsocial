import { and, eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { users, workspaceMemberships, workspaces } from "@/lib/db/schema";
import { normalizeOptionalDisplayNameForStorage } from "@/lib/forms/server-action-validation";

import {
  normalizeWorkspaceTimezone,
  pickWorkspaceAccentToken,
} from "@/lib/workspaces/settings";

import { buildDefaultWorkspaceName, isValidEmail, normalizeEmail } from "./user-provisioning";

async function createWorkspaceOwnerUser(params: {
  clerkUserId?: string | null;
  email: string;
  firstName?: string | null;
  lastName?: string | null;
  displayName: string | null;
  emailVerifiedAt?: Date | null;
}) {
  const db = getDb();
  const normalizedEmail = normalizeEmail(params.email);

  if (!isValidEmail(normalizedEmail)) {
    throw new Error("invalid_email");
  }

  const normalizedDisplayName = normalizeOptionalDisplayNameForStorage(params.displayName);
  const normalizedFirstName = normalizeOptionalClerkNameForStorage(params.firstName);
  const normalizedLastName = normalizeOptionalClerkNameForStorage(params.lastName);
  const insertedUsers = await db
    .insert(users)
    .values({
      email: normalizedEmail,
      clerkUserId: params.clerkUserId ?? null,
      firstName: normalizedFirstName,
      lastName: normalizedLastName,
      displayName: normalizedDisplayName,
      emailVerifiedAt: params.emailVerifiedAt ?? null,
      timezone: "America/Chicago",
    })
    .returning({
      id: users.id,
    });

  const userId = insertedUsers[0]?.id;

  if (!userId) {
    throw new Error("user_create_failed");
  }

  const defaultName = buildDefaultWorkspaceName({
    displayName: normalizedDisplayName,
    firstName: normalizedFirstName,
    lastName: normalizedLastName,
    email: params.email,
  });
  const insertedWorkspaces = await db
    .insert(workspaces)
    .values({
      userId,
      name: defaultName,
      accentToken: pickWorkspaceAccentToken(defaultName),
      timezone: normalizeWorkspaceTimezone("America/Chicago"),
      isDefault: true,
    })
    .returning({
      id: workspaces.id,
    });

  const workspaceId = insertedWorkspaces[0]?.id;

  if (!workspaceId) {
    throw new Error("workspace_create_failed");
  }

  await db.insert(workspaceMemberships).values({
    workspaceId,
    userId,
    role: "owner",
  });

  await db
    .update(users)
    .set({
      activeWorkspaceId: workspaceId,
    })
    .where(eq(users.id, userId));

  return {
    userId,
    workspaceId,
    action: "created" as const,
  };
}

function normalizeClerkUserId(clerkUserId: string) {
  const normalizedClerkUserId = clerkUserId.trim();

  if (!normalizedClerkUserId) {
    throw new Error("invalid_clerk_user_id");
  }

  return normalizedClerkUserId;
}

function normalizeOptionalClerkNameForStorage(value: string | null | undefined) {
  const trimmedValue = value?.trim() ?? "";

  if (!trimmedValue) {
    return null;
  }

  return trimmedValue.slice(0, 255);
}

async function createDefaultWorkspaceForExistingUser(params: {
  userId: number;
  email: string;
  firstName?: string | null;
  lastName?: string | null;
  displayName: string | null;
}) {
  const db = getDb();
  const normalizedDisplayName = normalizeOptionalDisplayNameForStorage(params.displayName);
  const normalizedFirstName = normalizeOptionalClerkNameForStorage(params.firstName);
  const normalizedLastName = normalizeOptionalClerkNameForStorage(params.lastName);
  const defaultName = buildDefaultWorkspaceName({
    displayName: normalizedDisplayName,
    firstName: normalizedFirstName,
    lastName: normalizedLastName,
    email: params.email,
  });
  const insertedWorkspaces = await db
    .insert(workspaces)
    .values({
      userId: params.userId,
      name: defaultName,
      accentToken: pickWorkspaceAccentToken(defaultName),
      timezone: normalizeWorkspaceTimezone("America/Chicago"),
      isDefault: true,
    })
    .returning({
      id: workspaces.id,
    });

  const workspaceId = insertedWorkspaces[0]?.id;

  if (!workspaceId) {
    throw new Error("workspace_create_failed");
  }

  await db.insert(workspaceMemberships).values({
    workspaceId,
    userId: params.userId,
    role: "owner",
  });

  await db
    .update(users)
    .set({
      activeWorkspaceId: workspaceId,
    })
    .where(eq(users.id, params.userId));

  return workspaceId;
}

async function ensureUserHasWorkspace(params: {
  userId: number;
  email: string;
  firstName?: string | null;
  lastName?: string | null;
  displayName: string | null;
}) {
  const db = getDb();
  const userRows = await db
    .select({
      activeWorkspaceId: users.activeWorkspaceId,
    })
    .from(users)
    .where(eq(users.id, params.userId))
    .limit(1);

  const activeWorkspaceId = userRows[0]?.activeWorkspaceId ?? null;

  if (activeWorkspaceId) {
    const activeMembership = await db
      .select({
        id: workspaceMemberships.id,
      })
      .from(workspaceMemberships)
      .where(
        and(
          eq(workspaceMemberships.userId, params.userId),
          eq(workspaceMemberships.workspaceId, activeWorkspaceId),
        ),
      )
      .limit(1);

    if (activeMembership[0]) {
      return activeWorkspaceId;
    }
  }

  const membershipRows = await db
    .select({
      workspaceId: workspaceMemberships.workspaceId,
    })
    .from(workspaceMemberships)
    .where(eq(workspaceMemberships.userId, params.userId))
    .limit(1);

  const existingWorkspaceId = membershipRows[0]?.workspaceId;

  if (existingWorkspaceId) {
    await db
      .update(users)
      .set({
        activeWorkspaceId: existingWorkspaceId,
      })
      .where(eq(users.id, params.userId));

    return existingWorkspaceId;
  }

  return createDefaultWorkspaceForExistingUser({
    userId: params.userId,
    email: params.email,
    firstName: params.firstName,
    lastName: params.lastName,
    displayName: params.displayName,
  });
}

export async function findOrCreateClerkUser(params: {
  clerkUserId: string;
  email: string;
  firstName?: string | null;
  lastName?: string | null;
  displayName: string | null;
  emailVerifiedAt: Date;
}) {
  const db = getDb();
  const clerkUserId = normalizeClerkUserId(params.clerkUserId);
  const normalizedEmail = normalizeEmail(params.email);
  const normalizedFirstName = normalizeOptionalClerkNameForStorage(params.firstName);
  const normalizedLastName = normalizeOptionalClerkNameForStorage(params.lastName);
  const normalizedDisplayName = normalizeOptionalDisplayNameForStorage(params.displayName);

  if (!isValidEmail(normalizedEmail)) {
    throw new Error("invalid_email");
  }

  const matchedByClerkId = await db
    .select({
      id: users.id,
      email: users.email,
      displayName: users.displayName,
      deactivatedAt: users.deactivatedAt,
    })
    .from(users)
    .where(eq(users.clerkUserId, clerkUserId))
    .limit(1);
  const matchedClerkUser = matchedByClerkId[0];

  if (matchedClerkUser) {
    if (matchedClerkUser.deactivatedAt) {
      throw new Error("account_deactivated");
    }

    if (matchedClerkUser.email !== normalizedEmail) {
      throw new Error("clerk_email_conflict");
    }

    await db
      .update(users)
      .set({
        emailVerifiedAt: params.emailVerifiedAt,
        firstName: normalizedFirstName,
        lastName: normalizedLastName,
        displayName: normalizeOptionalDisplayNameForStorage(
          matchedClerkUser.displayName ?? normalizedDisplayName,
        ),
        updatedAt: new Date(),
      })
      .where(eq(users.id, matchedClerkUser.id));

    const workspaceId = await ensureUserHasWorkspace({
      userId: matchedClerkUser.id,
      email: normalizedEmail,
      firstName: normalizedFirstName,
      lastName: normalizedLastName,
      displayName: normalizeOptionalDisplayNameForStorage(
        matchedClerkUser.displayName ?? normalizedDisplayName,
      ),
    });

    return {
      userId: matchedClerkUser.id,
      workspaceId,
      action: "existing" as const,
    };
  }

  const matchedByEmail = await db
    .select({
      id: users.id,
      clerkUserId: users.clerkUserId,
      displayName: users.displayName,
      deactivatedAt: users.deactivatedAt,
    })
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);
  const matchedEmailUser = matchedByEmail[0];

  if (matchedEmailUser) {
    if (matchedEmailUser.deactivatedAt) {
      throw new Error("account_deactivated");
    }

    if (matchedEmailUser.clerkUserId && matchedEmailUser.clerkUserId !== clerkUserId) {
      throw new Error("clerk_user_conflict");
    }

    await db
      .update(users)
      .set({
        clerkUserId,
        emailVerifiedAt: params.emailVerifiedAt,
        firstName: normalizedFirstName,
        lastName: normalizedLastName,
        displayName: normalizeOptionalDisplayNameForStorage(
          matchedEmailUser.displayName ?? normalizedDisplayName,
        ),
        updatedAt: new Date(),
      })
      .where(eq(users.id, matchedEmailUser.id));

    const workspaceId = await ensureUserHasWorkspace({
      userId: matchedEmailUser.id,
      email: normalizedEmail,
      firstName: normalizedFirstName,
      lastName: normalizedLastName,
      displayName: normalizeOptionalDisplayNameForStorage(
        matchedEmailUser.displayName ?? normalizedDisplayName,
      ),
    });

    return {
      userId: matchedEmailUser.id,
      workspaceId,
      action: "linked" as const,
    };
  }

  return createWorkspaceOwnerUser({
    clerkUserId,
    email: normalizedEmail,
    firstName: normalizedFirstName,
    lastName: normalizedLastName,
    displayName: normalizedDisplayName,
    emailVerifiedAt: params.emailVerifiedAt,
  });
}
