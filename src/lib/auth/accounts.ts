import { and, eq, ne } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { users, workspaceMemberships, workspaces } from "@/lib/db/schema";
import { normalizeOptionalDisplayNameForStorage } from "@/lib/forms/server-action-validation";

import {
  normalizeWorkspaceTimezone,
  pickWorkspaceAccentToken,
} from "@/lib/workspaces/settings";

import { buildDefaultWorkspaceName, isValidEmail, normalizeEmail } from "./user-provisioning";

async function createWorkspaceOwnerUser(params: {
  email: string;
  displayName: string | null;
  passwordHash?: string | null;
  googleSubject?: string | null;
  emailVerifiedAt?: Date | null;
}) {
  const db = getDb();
  const normalizedEmail = normalizeEmail(params.email);

  if (!isValidEmail(normalizedEmail)) {
    throw new Error("invalid_email");
  }

  const normalizedDisplayName = normalizeOptionalDisplayNameForStorage(params.displayName);
  const insertedUsers = await db
    .insert(users)
    .values({
      email: normalizedEmail,
      displayName: normalizedDisplayName,
      passwordHash: params.passwordHash ?? null,
      googleSubject: params.googleSubject ?? null,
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

async function createDefaultWorkspaceForExistingUser(params: {
  userId: number;
  email: string;
  displayName: string | null;
}) {
  const db = getDb();
  const normalizedDisplayName = normalizeOptionalDisplayNameForStorage(params.displayName);
  const defaultName = buildDefaultWorkspaceName({
    displayName: normalizedDisplayName,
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
    displayName: params.displayName,
  });
}

export async function registerWorkspaceOwnerUser(params: {
  email: string;
  displayName: string | null;
  passwordHash: string;
}) {
  return createWorkspaceOwnerUser({
    email: params.email,
    displayName: params.displayName,
    passwordHash: params.passwordHash,
  });
}

export async function findOrCreateEmailUser(params: {
  email: string;
}) {
  const db = getDb();
  const normalizedEmail = normalizeEmail(params.email);

  if (!isValidEmail(normalizedEmail)) {
    throw new Error("invalid_email");
  }

  const matchedUsers = await db
    .select({
      id: users.id,
      displayName: users.displayName,
    })
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);

  const matchedUser = matchedUsers[0];

  if (matchedUser) {
    const workspaceId = await ensureUserHasWorkspace({
      userId: matchedUser.id,
      email: normalizedEmail,
      displayName: matchedUser.displayName,
    });

    return {
      userId: matchedUser.id,
      workspaceId,
      action: "existing" as const,
    };
  }

  return createWorkspaceOwnerUser({
    email: normalizedEmail,
    displayName: null,
    emailVerifiedAt: new Date(),
  });
}

export async function findOrCreateGoogleUser(params: {
  email: string;
  displayName: string | null;
  googleSubject: string;
  emailVerifiedAt: Date;
}) {
  const db = getDb();
  const normalizedEmail = normalizeEmail(params.email);
  const normalizedDisplayName = normalizeOptionalDisplayNameForStorage(params.displayName);

  if (!isValidEmail(normalizedEmail)) {
    throw new Error("invalid_email");
  }

  const matchedByGoogleSubject = await db
    .select({
      id: users.id,
      email: users.email,
      displayName: users.displayName,
    })
    .from(users)
    .where(eq(users.googleSubject, params.googleSubject))
    .limit(1);

  const matchedGoogleUser = matchedByGoogleSubject[0];

  if (matchedGoogleUser) {
    const emailConflict = await db
      .select({
        id: users.id,
      })
      .from(users)
      .where(
        and(
          eq(users.email, normalizedEmail),
          ne(users.id, matchedGoogleUser.id),
        ),
      )
      .limit(1);

    if (emailConflict[0]) {
      throw new Error("google_email_conflict");
    }

    await db
      .update(users)
      .set({
        email: normalizedEmail,
        emailVerifiedAt: params.emailVerifiedAt,
        displayName: normalizeOptionalDisplayNameForStorage(
          matchedGoogleUser.displayName ?? normalizedDisplayName,
        ),
      })
      .where(eq(users.id, matchedGoogleUser.id));

    const workspaceId = await ensureUserHasWorkspace({
      userId: matchedGoogleUser.id,
      email: normalizedEmail,
      displayName: normalizeOptionalDisplayNameForStorage(
        matchedGoogleUser.displayName ?? normalizedDisplayName,
      ),
    });

    return {
      userId: matchedGoogleUser.id,
      workspaceId,
      action: "existing" as const,
    };
  }

  const matchedByEmail = await db
    .select({
      id: users.id,
      googleSubject: users.googleSubject,
      displayName: users.displayName,
    })
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);

  const matchedEmailUser = matchedByEmail[0];

  if (matchedEmailUser) {
    if (
      matchedEmailUser.googleSubject &&
      matchedEmailUser.googleSubject !== params.googleSubject
    ) {
      throw new Error("google_subject_conflict");
    }

    await db
      .update(users)
      .set({
        googleSubject: params.googleSubject,
        emailVerifiedAt: params.emailVerifiedAt,
        displayName: normalizeOptionalDisplayNameForStorage(
          matchedEmailUser.displayName ?? normalizedDisplayName,
        ),
      })
      .where(eq(users.id, matchedEmailUser.id));

    const workspaceId = await ensureUserHasWorkspace({
      userId: matchedEmailUser.id,
      email: normalizedEmail,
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
    email: normalizedEmail,
    displayName: normalizedDisplayName,
    googleSubject: params.googleSubject,
    emailVerifiedAt: params.emailVerifiedAt,
  });
}
