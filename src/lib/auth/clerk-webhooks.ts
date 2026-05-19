import { and, eq, sql } from "drizzle-orm";

import { findOrCreateClerkUser } from "@/lib/auth/accounts";
import { getDb } from "@/lib/db/client";
import { users, workspaceActivityEvents, workspaceMemberships } from "@/lib/db/schema";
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
  email_addresses?: ClerkEmailAddress[];
  primary_email_address_id?: string | null;
};

export type ClerkWebhookEventPayload = {
  data?: ClerkUserPayload | null;
  type?: string | null;
};

function normalizeClerkName(value: string | null | undefined) {
  const trimmedValue = value?.trim() ?? "";

  if (!trimmedValue) {
    return null;
  }

  return trimmedValue.slice(0, 255);
}

function getClerkNameFields(data: ClerkUserPayload) {
  return {
    firstName: normalizeClerkName(data.first_name),
    lastName: normalizeClerkName(data.last_name),
  };
}

/** Only include columns for name keys actually present on the webhook payload (avoids wiping DB names on partial events). */
function getClerkNameFieldUpdates(data: ClerkUserPayload) {
  const updates: Partial<{ firstName: string | null; lastName: string | null }> = {};

  if (Object.hasOwn(data, "first_name")) {
    updates.firstName = normalizeClerkName(data.first_name);
  }

  if (Object.hasOwn(data, "last_name")) {
    updates.lastName = normalizeClerkName(data.last_name);
  }

  return updates;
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

  const result = await findOrCreateClerkUser({
    clerkUserId,
    email: verifiedEmail,
    ...getClerkNameFields(data),
    displayName: null,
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
      ...getClerkNameFieldUpdates(data),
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
