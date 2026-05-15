import { isRedirectError } from "next/dist/client/components/redirect-error";
import { and, asc, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";

import { AuthRequiredError } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { getDatabaseSetupHint } from "@/lib/db/config";
import {
  connectedAccounts,
  contentItems,
  providerAuthorizations,
  publicationEvents,
  publications,
  publishAttempts,
  variants,
} from "@/lib/db/schema";
import { getQueuePublications } from "@/lib/publishing/queue";
import {
  requireCurrentUserWorkspaceAccess,
  type WorkspaceAccess,
} from "@/lib/db/workspace";

export type QueueWorkspaceState =
  | {
      status: "ready";
      workspace: WorkspaceAccess;
      summary: {
        dueNow: number;
        scheduled: number;
        published: number;
        failed: number;
      };
      scheduler: {
        readyVariants: Array<{
          id: number;
          platform: "linkedin" | "x" | "instagram" | "facebook" | "threads" | "tiktok" | "youtube";
          title: string;
        }>;
        connectedAccounts: Array<{
          id: number;
          platform: "x" | "linkedin" | "instagram" | "facebook" | "threads" | "tiktok" | "youtube";
          accountLabel: string;
          status: "active" | "reconnect_needed" | "disconnected" | "error";
        }>;
      };
      items: Awaited<ReturnType<typeof getQueuePublications>>;
    }
  | {
      status: "empty";
      message: string;
    }
  | {
      status: "error";
      message: string;
    };

export async function getQueueWorkspaceState(): Promise<QueueWorkspaceState> {
  try {
    const workspace = await requireCurrentUserWorkspaceAccess();
    const db = getDb();

    const summaryRows = await db
      .select({
        dueNow: sql<number>`
          cast(
            coalesce(
              sum(
                case
                  when ${publications.status} = 'scheduled'
                    and coalesce(${publications.nextRetryAt}, ${publications.scheduledFor}) <= now()
                  then 1
                  else 0
                end
              ),
              0
            ) as int
          )
        `.mapWith(Number),
        scheduled: sql<number>`
          cast(
            coalesce(
              sum(case when ${publications.status} = 'scheduled' then 1 else 0 end),
              0
            ) as int
          )
        `.mapWith(Number),
        published: sql<number>`
          cast(
            coalesce(
              sum(case when ${publications.status} = 'published' then 1 else 0 end),
              0
            ) as int
          )
        `.mapWith(Number),
        failed: sql<number>`
          cast(
            coalesce(
              sum(case when ${publications.status} in ('failed', 'reconnect_needed') then 1 else 0 end),
              0
            ) as int
          )
        `.mapWith(Number),
      })
      .from(publications)
      .innerJoin(connectedAccounts, eq(connectedAccounts.id, publications.connectedAccountId))
      .where(eq(connectedAccounts.workspaceId, workspace.id));

    const readyVariants = await db
      .select({
        id: variants.id,
        platform: variants.platform,
        title: sql<string>`coalesce(${variants.title}, ${contentItems.title}, 'Untitled variant')`,
      })
      .from(variants)
      .innerJoin(contentItems, eq(contentItems.id, variants.contentItemId))
      .where(
        and(
          eq(contentItems.workspaceId, workspace.id),
          eq(variants.status, "ready"),
        ),
      )
      .orderBy(asc(variants.platform), asc(variants.id));

    const connectedAccountRows = await db
      .select({
        id: connectedAccounts.id,
        platform: connectedAccounts.platform,
        accountLabel: connectedAccounts.userLabel,
        status: connectedAccounts.status,
      })
      .from(connectedAccounts)
      .where(eq(connectedAccounts.workspaceId, workspace.id))
      .orderBy(asc(connectedAccounts.platform), asc(connectedAccounts.userLabel));

    const items = await getQueuePublications(workspace.id);

    return {
      status: "ready",
      workspace,
      summary: summaryRows[0] ?? {
        dueNow: 0,
        scheduled: 0,
        published: 0,
        failed: 0,
      },
      scheduler: {
        readyVariants: readyVariants
          .filter((variant) => variant.title)
          .map((variant) => ({
            id: variant.id,
            platform: variant.platform,
            title: variant.title,
          })),
        connectedAccounts: connectedAccountRows.map((account) => ({
          id: account.id,
          platform: account.platform,
          accountLabel: account.accountLabel,
          status: account.status,
        })),
      },
      items,
    };
  } catch (error) {
    if (isRedirectError(error)) {
      throw error;
    }

    if (error instanceof AuthRequiredError) {
      throw error;
    }

    return {
      status: "error",
      message: `Database unavailable. ${getDatabaseSetupHint()}`,
    };
  }
}

export type PublishingHistoryTab =
  | "all"
  | "scheduled"
  | "sending"
  | "published"
  | "failed"
  | "paused";

export type PublishingHistorySort = "recent" | "oldest";

export type PublishingHistoryParams = {
  workspaceId: number;
  status?: PublishingHistoryTab;
  q?: string;
  sort?: PublishingHistorySort;
  limit?: number;
  offset?: number;
};

/** Matches `buildPublishingHistoryRows` grouping in `src/app/publishing/page.tsx`. */
const publicationHistoryBucket = sql`floor((extract(epoch from ${publications.scheduledFor}) * 1000) / 300000)::bigint`;

export type PublishingHistoryFilterParams = Pick<
  PublishingHistoryParams,
  "workspaceId" | "status" | "q"
>;

export const PUBLISHING_HISTORY_PAGE_SIZE = 50;

function getStatusDbFilter(tab: PublishingHistoryTab): SQL | null {
  switch (tab) {
    case "scheduled":
      return eq(publications.status, "scheduled");
    case "sending":
      return eq(publications.status, "publishing");
    case "published":
      return eq(publications.status, "published");
    case "failed":
      return inArray(publications.status, ["failed", "reconnect_needed"]);
    case "paused":
      return eq(publications.status, "canceled");
    case "all":
    default:
      return null;
  }
}

function getSearchFilter(q: string): SQL | null {
  const trimmed = q.trim();

  if (!trimmed) {
    return null;
  }

  const pattern = `%${trimmed}%`;

  return or(
    ilike(publications.titleSnapshot, pattern),
    ilike(publications.bodySnapshot, pattern),
    sql`${variants.platform}::text ilike ${pattern}`,
    ilike(connectedAccounts.userLabel, pattern),
    ilike(contentItems.title, pattern),
  )!;
}

export type PublishingHistoryTabCounts = Record<PublishingHistoryTab, number>;

export async function getPublishingHistoryTabCounts(
  workspaceId: number,
): Promise<PublishingHistoryTabCounts> {
  const db = getDb();

  const rows = await db
    .select({
      scheduled: sql<number>`cast(coalesce(sum(case when ${publications.status} = 'scheduled' then 1 else 0 end), 0) as int)`.mapWith(Number),
      sending: sql<number>`cast(coalesce(sum(case when ${publications.status} = 'publishing' then 1 else 0 end), 0) as int)`.mapWith(Number),
      published: sql<number>`cast(coalesce(sum(case when ${publications.status} = 'published' then 1 else 0 end), 0) as int)`.mapWith(Number),
      failed: sql<number>`cast(coalesce(sum(case when ${publications.status} in ('failed', 'reconnect_needed') then 1 else 0 end), 0) as int)`.mapWith(Number),
      paused: sql<number>`cast(coalesce(sum(case when ${publications.status} = 'canceled' then 1 else 0 end), 0) as int)`.mapWith(Number),
      total: sql<number>`cast(count(*) as int)`.mapWith(Number),
    })
    .from(publications)
    .innerJoin(connectedAccounts, eq(connectedAccounts.id, publications.connectedAccountId))
    .where(eq(connectedAccounts.workspaceId, workspaceId));

  const row = rows[0] ?? { scheduled: 0, sending: 0, published: 0, failed: 0, paused: 0, total: 0 };

  return {
    all: row.total,
    scheduled: row.scheduled,
    sending: row.sending,
    published: row.published,
    failed: row.failed,
    paused: row.paused,
  };
}

function publishingHistoryBaseConditions(params: PublishingHistoryFilterParams): SQL[] {
  const conditions: SQL[] = [
    eq(connectedAccounts.workspaceId, params.workspaceId),
  ];

  const statusFilter = getStatusDbFilter(params.status ?? "all");

  if (statusFilter) {
    conditions.push(statusFilter);
  }

  if (params.q) {
    const searchFilter = getSearchFilter(params.q);

    if (searchFilter) {
      conditions.push(searchFilter);
    }
  }

  return conditions;
}

export async function getPublishingHistoryGroupCount(
  params: PublishingHistoryFilterParams,
): Promise<number> {
  const db = getDb();
  const conditions = publishingHistoryBaseConditions(params);

  const grouped = db
    .select({
      contentItemId: contentItems.id,
      historyBucket: publicationHistoryBucket,
    })
    .from(publications)
    .innerJoin(variants, eq(variants.id, publications.variantId))
    .innerJoin(contentItems, eq(contentItems.id, variants.contentItemId))
    .innerJoin(connectedAccounts, eq(connectedAccounts.id, publications.connectedAccountId))
    .innerJoin(
      providerAuthorizations,
      eq(providerAuthorizations.id, connectedAccounts.providerAuthorizationId),
    )
    .where(and(...conditions))
    .groupBy(contentItems.id, publicationHistoryBucket);

  const rows = await db
    .select({
      count: sql<number>`cast(count(*) as int)`.mapWith(Number),
    })
    .from(grouped.as("publishing_history_group"));

  return rows[0]?.count ?? 0;
}

export async function getPublishingHistoryRows(
  params: PublishingHistoryParams,
) {
  const db = getDb();
  const limit = params.limit ?? 100;
  const offset = params.offset ?? 0;

  const conditions = publishingHistoryBaseConditions(params);

  const orderBy = params.sort === "oldest"
    ? asc(publications.scheduledFor)
    : desc(publications.scheduledFor);

  const groupOrder =
    params.sort === "oldest"
      ? asc(sql`max(${publications.scheduledFor})`)
      : desc(sql`max(${publications.scheduledFor})`);

  const pageGroups = await db
    .select({
      contentItemId: contentItems.id,
      historyBucket: publicationHistoryBucket,
    })
    .from(publications)
    .innerJoin(variants, eq(variants.id, publications.variantId))
    .innerJoin(contentItems, eq(contentItems.id, variants.contentItemId))
    .innerJoin(connectedAccounts, eq(connectedAccounts.id, publications.connectedAccountId))
    .innerJoin(
      providerAuthorizations,
      eq(providerAuthorizations.id, connectedAccounts.providerAuthorizationId),
    )
    .where(and(...conditions))
    .groupBy(contentItems.id, publicationHistoryBucket)
    .orderBy(groupOrder, asc(contentItems.id), asc(publicationHistoryBucket))
    .limit(limit)
    .offset(offset);

  if (pageGroups.length === 0) {
    return [];
  }

  const groupPredicate = or(
    ...pageGroups.map((group) =>
      and(
        eq(contentItems.id, group.contentItemId),
        sql`${publicationHistoryBucket} = ${group.historyBucket}`,
      ),
    ),
  );

  const publicationRows = await db
    .select({
      id: publications.id,
      status: publications.status,
      scheduledFor: publications.scheduledFor,
      scheduledTimezone: publications.scheduledTimezone,
      nextRetryAt: publications.nextRetryAt,
      lastAttemptedAt: publications.lastAttemptedAt,
      publishedAt: publications.publishedAt,
      retryCount: publications.retryCount,
      externalPostId: publications.externalPostId,
      lastErrorCode: publications.lastErrorCode,
      lastErrorMessage: publications.lastErrorMessage,
      variantTitle: publications.titleSnapshot,
      variantBody: publications.bodySnapshot,
      variantPlatform: variants.platform,
      contentItemId: contentItems.id,
      contentItemTitle: contentItems.title,
      connectedAccountId: connectedAccounts.id,
      connectionLabel: connectedAccounts.userLabel,
      connectionStatus: connectedAccounts.status,
      authorizationStatus: providerAuthorizations.status,
    })
    .from(publications)
    .innerJoin(variants, eq(variants.id, publications.variantId))
    .innerJoin(contentItems, eq(contentItems.id, variants.contentItemId))
    .innerJoin(connectedAccounts, eq(connectedAccounts.id, publications.connectedAccountId))
    .innerJoin(
      providerAuthorizations,
      eq(providerAuthorizations.id, connectedAccounts.providerAuthorizationId),
    )
    .where(and(...conditions, groupPredicate))
    .orderBy(orderBy, asc(contentItems.id), asc(publications.id));

  const publicationIds = publicationRows.map((row) => row.id);

  const attemptRows = publicationIds.length
    ? await db
        .select({
          publicationId: publishAttempts.publicationId,
          attemptNumber: publishAttempts.attemptNumber,
          result: publishAttempts.result,
          workerId: publishAttempts.workerId,
          errorCode: publishAttempts.errorCode,
          errorMessage: publishAttempts.errorMessage,
          platformResponse: publishAttempts.platformResponse,
          startedAt: publishAttempts.startedAt,
          finishedAt: publishAttempts.finishedAt,
        })
        .from(publishAttempts)
        .where(inArray(publishAttempts.publicationId, publicationIds))
        .orderBy(desc(publishAttempts.startedAt))
    : [];

  const latestAttempts = new Map<number, (typeof attemptRows)[number]>();
  const attemptCounts = new Map<number, number>();

  for (const attempt of attemptRows) {
    attemptCounts.set(
      attempt.publicationId,
      (attemptCounts.get(attempt.publicationId) ?? 0) + 1,
    );

    if (!latestAttempts.has(attempt.publicationId)) {
      latestAttempts.set(attempt.publicationId, attempt);
    }
  }

  const publicationEventRows = publicationIds.length
    ? await db
        .select({
          publicationId: publicationEvents.publicationId,
          fromStatus: publicationEvents.fromStatus,
          toStatus: publicationEvents.toStatus,
          reasonCode: publicationEvents.reasonCode,
          reasonMessage: publicationEvents.reasonMessage,
          actorType: publicationEvents.actorType,
          actorId: publicationEvents.actorId,
          metadata: publicationEvents.metadata,
          createdAt: publicationEvents.createdAt,
        })
        .from(publicationEvents)
        .where(inArray(publicationEvents.publicationId, publicationIds))
        .orderBy(desc(publicationEvents.createdAt), desc(publicationEvents.id))
    : [];

  const recentEvents = new Map<number, Array<(typeof publicationEventRows)[number]>>();

  for (const event of publicationEventRows) {
    const events = recentEvents.get(event.publicationId) ?? [];

    if (events.length < 8) {
      events.push(event);
      recentEvents.set(event.publicationId, events);
    }
  }

  return publicationRows.map((row) => ({
    ...row,
    latestAttempt: latestAttempts.get(row.id) ?? null,
    attemptCount: attemptCounts.get(row.id) ?? 0,
    recentEvents: recentEvents.get(row.id) ?? [],
  }));
}
