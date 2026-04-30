import { and, desc, eq, inArray } from "drizzle-orm";
import { aliasedTable } from "drizzle-orm/alias";

import { getDb } from "@/lib/db/client";
import { requireCurrentUserWorkspaceAccess } from "@/lib/db/workspace";
import {
  users,
  workspaceActivityEvents,
  type workspaceActivityEventTypeEnum,
} from "@/lib/db/schema";

type WorkspaceActivityEventType = (typeof workspaceActivityEventTypeEnum.enumValues)[number];

type WorkspaceActivityEventsDbLike = {
  insert: ReturnType<typeof getDb>["insert"];
  select: ReturnType<typeof getDb>["select"];
};

export type WorkspaceActivityEventRecord = {
  id: number;
  workspaceId: number | null;
  eventType: WorkspaceActivityEventType;
  actorUserId: number | null;
  actorEmail: string | null;
  subjectUserId: number | null;
  subjectEmail: string | null;
  invitationId: number | null;
  metadata: Record<string, unknown>;
  createdAt: Date;
};

export async function appendWorkspaceActivityEvent(params: {
  db?: WorkspaceActivityEventsDbLike;
  workspaceId: number;
  eventType: WorkspaceActivityEventType;
  actorUserId?: number | null;
  subjectUserId?: number | null;
  invitationId?: number | null;
  metadata?: Record<string, unknown>;
}) {
  const db = params.db ?? getDb();

  await db.insert(workspaceActivityEvents).values({
    workspaceId: params.workspaceId,
    eventType: params.eventType,
    actorUserId: params.actorUserId ?? null,
    subjectUserId: params.subjectUserId ?? null,
    invitationId: params.invitationId ?? null,
    metadata: params.metadata ?? {},
  });
}

export async function appendWorkspaceActivityEvents(
  db: WorkspaceActivityEventsDbLike,
  events: Array<{
    workspaceId: number;
    eventType: WorkspaceActivityEventType;
    actorUserId?: number | null;
    subjectUserId?: number | null;
    invitationId?: number | null;
    metadata?: Record<string, unknown>;
  }>,
) {
  if (events.length === 0) {
    return;
  }

  await db.insert(workspaceActivityEvents).values(
    events.map((event) => ({
      workspaceId: event.workspaceId,
      eventType: event.eventType,
      actorUserId: event.actorUserId ?? null,
      subjectUserId: event.subjectUserId ?? null,
      invitationId: event.invitationId ?? null,
      metadata: event.metadata ?? {},
    })),
  );
}

export async function getWorkspaceActivityEvents(params?: {
  workspaceId?: number;
  eventTypes?: WorkspaceActivityEventType[];
  limit?: number;
}) {
  const workspaceId =
    params?.workspaceId ?? (await requireCurrentUserWorkspaceAccess()).id;
  const limit = params?.limit ?? 50;
  const db = getDb();
  const actorUsers = aliasedTable(users, "workspace_activity_actor_users");
  const subjectUsers = aliasedTable(users, "workspace_activity_subject_users");

  const baseWhere = params?.eventTypes?.length
    ? and(
        eq(workspaceActivityEvents.workspaceId, workspaceId),
        inArray(workspaceActivityEvents.eventType, params.eventTypes),
      )
    : eq(workspaceActivityEvents.workspaceId, workspaceId);

  const rows = await db
    .select({
      id: workspaceActivityEvents.id,
      workspaceId: workspaceActivityEvents.workspaceId,
      eventType: workspaceActivityEvents.eventType,
      actorUserId: workspaceActivityEvents.actorUserId,
      actorEmail: actorUsers.email,
      subjectUserId: workspaceActivityEvents.subjectUserId,
      subjectEmail: subjectUsers.email,
      invitationId: workspaceActivityEvents.invitationId,
      metadata: workspaceActivityEvents.metadata,
      createdAt: workspaceActivityEvents.createdAt,
    })
    .from(workspaceActivityEvents)
    .leftJoin(actorUsers, eq(actorUsers.id, workspaceActivityEvents.actorUserId))
    .leftJoin(subjectUsers, eq(subjectUsers.id, workspaceActivityEvents.subjectUserId))
    .where(baseWhere)
    .orderBy(desc(workspaceActivityEvents.createdAt), desc(workspaceActivityEvents.id))
    .limit(limit);

  return rows satisfies WorkspaceActivityEventRecord[];
}
