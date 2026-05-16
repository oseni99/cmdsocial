import { and, eq, sql } from "drizzle-orm";

import { findOrCreateClerkUser } from "@/lib/auth/accounts";
import { getDb } from "@/lib/db/client";
import { users, workspaceActivityEvents, workspaceMemberships } from "@/lib/db/schema";
import { normalizeOptionalDisplayNameForStorage } from "@/lib/forms/server-action-validation";
import { normalizeEmail } from "@/lib/auth/user-provisioning";
import { appendWorkspaceActivityEvent, appendWorkspaceActivityEvents } from "@/lib/workspaces/activity-events";

type ClerkEmailAddress = {
  email_address?: string | null;
  id?: string | null;
  verification?: {
    status?: string | null;
  } | null;
};

type ClerkUserPayload = {
  id?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  full_name?: string | null;
  email_addresses?: ClerkEmailAddress[];
  primary_email_address_id?: string | null;
};

export type ClerkWebhookEventPayload = {
  data?: ClerkUserPayload | null;
  type?: string | null;
};

function getClerkDisplayName(data: ClerkUserPayload) {
  const fullName = data.full_name?.trim();

  if (fullName) {
    return normalizeOptionalDisplayNameForStorage(fullName);
  }

  const composedName = [data.first_name, data.last_name]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join(" ");

  return normalizeOptionalDisplayNameForStorage(composedName || null);
}

function getPrimaryVerifiedEmail(data: ClerkUserPayload) {
  const emailAddresses = data.email_addresses ?? [];
  const primaryEmail = emailAddresses.find(
    (email) => email.id && email.id === data.primary_email_address_id,
  );

  if (primaryEmail?.verification?.status === "verified") {
    return primaryEmail.email_address?.trim() || null;
  }

  return (
    emailAddresses.find((email) => email.verification?.status === "verified")
      ?.email_address?.trim() || null
  );
}

export async function handleClerkUserCreated(data: ClerkUserPayload) {
  const clerkUserId = data.id?.trim();

  if (!clerkUserId) {
    return { action: "ignored" as const, reason: "missing_clerk_user_id" };
  }

  const verifiedEmail = getPrimaryVerifiedEmail(data);

  if (!verifiedEmail) {
    return { action: "ignored" as const, reason: "no_verified_email" };
  }

  const displayName = getClerkDisplayName(data);

  const result = await findOrCreateClerkUser({
    clerkUserId,
    email: verifiedEmail,
    displayName,
    emailVerifiedAt: new Date(),
  });

  const db = getDb();
  const existingSignupEvents = await db
    .select({ id: workspaceActivityEvents.id })
    .from(workspaceActivityEvents)
    .where(
      and(
        eq(workspaceActivityEvents.workspaceId, result.workspaceId),
        eq(workspaceActivityEvents.eventType, "member_added"),
        eq(workspaceActivityEvents.subjectUserId, result.userId),
        sql`(${workspaceActivityEvents.metadata}->>'source') = 'signup'`,
      ),
    )
    .limit(1);

  if (!existingSignupEvents[0]) {
    await appendWorkspaceActivityEvent({
      db,
      workspaceId: result.workspaceId,
      eventType: "member_added",
      actorUserId: null,
      subjectUserId: result.userId,
      metadata: { source: "signup" },
    });
  }

  return { action: result.action, userId: result.userId, workspaceId: result.workspaceId };
}

export async function handleClerkUserUpdated(data: ClerkUserPayload) {
  const clerkUserId = data.id?.trim();

  if (!clerkUserId) {
    return { action: "ignored" as const, reason: "missing_clerk_user_id" };
  }

  const db = getDb();
  const matchedUsers = await db
    .select({
      id: users.id,
      email: users.email,
      displayName: users.displayName,
      deactivatedAt: users.deactivatedAt,
    })
    .from(users)
    .where(eq(users.clerkUserId, clerkUserId))
    .limit(1);
  const matchedUser = matchedUsers[0];

  if (!matchedUser) {
    return { action: "ignored" as const, reason: "unknown_clerk_user" };
  }

  if (matchedUser.deactivatedAt) {
    return { action: "ignored" as const, reason: "deactivated_user" };
  }

  const displayName = getClerkDisplayName(data);
  const verifiedEmail = getPrimaryVerifiedEmail(data);

  if (verifiedEmail && normalizeEmail(verifiedEmail) !== matchedUser.email) {
    console.warn(
      `[clerk-webhook] Email drift detected for user ${matchedUser.id}: ` +
      `local="${matchedUser.email}" clerk="${verifiedEmail}". ` +
      `Local email is immutable and was not updated.`,
    );
  }

  await db
    .update(users)
    .set({
      displayName: displayName ?? matchedUser.displayName,
      ...(verifiedEmail ? { emailVerifiedAt: new Date() } : {}),
      updatedAt: new Date(),
    })
    .where(eq(users.id, matchedUser.id));

  return { action: "updated" as const, userId: matchedUser.id };
}

export async function handleClerkUserDeleted(data: ClerkUserPayload) {
  const clerkUserId = data.id?.trim();

  if (!clerkUserId) {
    return { action: "ignored" as const, reason: "missing_clerk_user_id" };
  }

  const db = getDb();
  const matchedUsers = await db
    .select({
      id: users.id,
    })
    .from(users)
    .where(eq(users.clerkUserId, clerkUserId))
    .limit(1);
  const matchedUser = matchedUsers[0];

  if (!matchedUser) {
    return { action: "ignored" as const, reason: "unknown_clerk_user" };
  }

  await db.transaction(async (tx) => {
    const membershipRows = await tx
      .select({ workspaceId: workspaceMemberships.workspaceId })
      .from(workspaceMemberships)
      .where(eq(workspaceMemberships.userId, matchedUser.id));

    await tx
      .update(users)
      .set({
        clerkUserId: null,
        deactivatedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(users.id, matchedUser.id));

    if (membershipRows.length > 0) {
      await appendWorkspaceActivityEvents(
        tx,
        membershipRows.map((row) => ({
          workspaceId: row.workspaceId,
          eventType: "member_deactivated" as const,
          actorUserId: null,
          subjectUserId: matchedUser.id,
          metadata: { reason: "account_deleted" },
        })),
      );
    }
  });

  return { action: "deactivated" as const, userId: matchedUser.id };
}

export async function handleClerkWebhookEvent(event: ClerkWebhookEventPayload) {
  const data = event.data ?? {};

  if (event.type === "user.created") {
    return handleClerkUserCreated(data);
  }

  if (event.type === "user.updated") {
    return handleClerkUserUpdated(data);
  }

  if (event.type === "user.deleted") {
    return handleClerkUserDeleted(data);
  }

  return { action: "ignored" as const, reason: "unsupported_event_type" };
}
