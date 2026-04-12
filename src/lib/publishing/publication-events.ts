import { getDb } from "@/lib/db/client";
import { publicationEvents } from "@/lib/db/schema";

type PublicationStatus =
  | "scheduled"
  | "publishing"
  | "published"
  | "failed"
  | "reconnect_needed"
  | "canceled";

type PublicationEventActorType = "user" | "worker" | "system";
type PublicationEventsDbLike = {
  insert: ReturnType<typeof getDb>["insert"];
};

export async function appendPublicationEvent(params: {
  db?: PublicationEventsDbLike;
  publicationId: number;
  fromStatus: PublicationStatus | null;
  toStatus: PublicationStatus;
  reasonCode: string;
  reasonMessage?: string | null;
  actorType?: PublicationEventActorType;
  actorId?: string | null;
  metadata?: Record<string, unknown>;
}) {
  const db = params.db ?? getDb();

  await db.insert(publicationEvents).values({
    publicationId: params.publicationId,
    fromStatus: params.fromStatus,
    toStatus: params.toStatus,
    reasonCode: params.reasonCode,
    reasonMessage: params.reasonMessage ?? null,
    actorType: params.actorType ?? "system",
    actorId: params.actorId ?? null,
    metadata: params.metadata ?? {},
  });
}

export async function appendPublicationEvents(
  db: PublicationEventsDbLike,
  events: Array<{
    publicationId: number;
    fromStatus: PublicationStatus | null;
    toStatus: PublicationStatus;
    reasonCode: string;
    reasonMessage?: string | null;
    actorType?: PublicationEventActorType;
    actorId?: string | null;
    metadata?: Record<string, unknown>;
  }>,
) {
  if (events.length === 0) {
    return;
  }

  await db.insert(publicationEvents).values(
    events.map((event) => ({
      publicationId: event.publicationId,
      fromStatus: event.fromStatus,
      toStatus: event.toStatus,
      reasonCode: event.reasonCode,
      reasonMessage: event.reasonMessage ?? null,
      actorType: event.actorType ?? "system",
      actorId: event.actorId ?? null,
      metadata: event.metadata ?? {},
    })),
  );
}
