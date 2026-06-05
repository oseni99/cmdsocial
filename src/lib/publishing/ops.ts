import { and, asc, between, desc, eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { requireCurrentUserWorkspaceAccess } from "@/lib/db/workspace";
import {
  connectedAccounts,
  contentItems,
  providerAuthorizations,
  providerWebhookEvents,
  publicationEvents,
  publicationMedia,
  publications,
  publishAttempts,
  variants,
} from "@/lib/db/schema";

function buildExternalPostIdCandidates(externalPostId: string | null) {
  if (!externalPostId) {
    return [];
  }

  const trimmed = externalPostId.trim();
  if (!trimmed) {
    return [];
  }

  const candidates = new Set<string>([trimmed]);
  const underscoreIndex = trimmed.indexOf("_");

  if (underscoreIndex > 0 && underscoreIndex < trimmed.length - 1) {
    candidates.add(trimmed.slice(underscoreIndex + 1));
  }

  return Array.from(candidates);
}

type MetaWebhookEntry = {
  pageId: string | null;
  changes: Array<{
    field: string | null;
    postId: string | null;
    item: string | null;
    verb: string | null;
    isPublished: boolean;
  }>;
};

function extractMetaWebhookEntries(metadata: Record<string, unknown> | null | undefined) {
  const rawEntries = metadata?.entries;

  if (!Array.isArray(rawEntries)) {
    return [];
  }

  return rawEntries
    .map((entry): MetaWebhookEntry | null => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        return null;
      }

      const rawChanges = Array.isArray((entry as { changes?: unknown[] }).changes)
        ? ((entry as { changes: unknown[] }).changes)
        : [];

      return {
        pageId: typeof (entry as { pageId?: unknown }).pageId === "string"
          ? (entry as { pageId: string }).pageId
          : null,
        changes: rawChanges
          .map((change) => {
            if (!change || typeof change !== "object" || Array.isArray(change)) {
              return null;
            }

            return {
              field: typeof (change as { field?: unknown }).field === "string"
                ? (change as { field: string }).field
                : null,
              postId: typeof (change as { postId?: unknown }).postId === "string"
                ? (change as { postId: string }).postId
                : null,
              item: typeof (change as { item?: unknown }).item === "string"
                ? (change as { item: string }).item
                : null,
              verb: typeof (change as { verb?: unknown }).verb === "string"
                ? (change as { verb: string }).verb
                : null,
              isPublished: (change as { isPublished?: unknown }).isPublished === true,
            };
          })
          .filter((change): change is NonNullable<typeof change> => change !== null),
      };
    })
    .filter((entry): entry is MetaWebhookEntry => entry !== null);
}

export function matchesPublicationWebhookDelivery(params: {
  externalPostId: string | null;
  platformAccountId: string | null;
  metadata: Record<string, unknown> | null | undefined;
}) {
  const postIdCandidates = buildExternalPostIdCandidates(params.externalPostId);

  if (postIdCandidates.length === 0) {
    return false;
  }

  return extractMetaWebhookEntries(params.metadata).some((entry) => {
    if (params.platformAccountId && entry.pageId && entry.pageId !== params.platformAccountId) {
      return false;
    }

    return entry.changes.some((change) => {
      return !!change.postId && postIdCandidates.includes(change.postId);
    });
  });
}

export async function getPublicationInspectorState(publicationId: number) {
  const workspace = await requireCurrentUserWorkspaceAccess();
  const db = getDb();

  const publicationRows = await db
    .select({
      id: publications.id,
      status: publications.status,
      scheduledFor: publications.scheduledFor,
      nextRetryAt: publications.nextRetryAt,
      lastAttemptedAt: publications.lastAttemptedAt,
      processingStartedAt: publications.processingStartedAt,
      processingWorkerId: publications.processingWorkerId,
      publishedAt: publications.publishedAt,
      retryCount: publications.retryCount,
      externalPostId: publications.externalPostId,
      lastErrorCode: publications.lastErrorCode,
      lastErrorMessage: publications.lastErrorMessage,
      titleSnapshot: publications.titleSnapshot,
      bodySnapshot: publications.bodySnapshot,
      publicationPreparation: publications.publicationPreparation,
      preparedAt: publications.preparedAt,
      createdAt: publications.createdAt,
      updatedAt: publications.updatedAt,
      variantId: variants.id,
      variantPlatform: variants.platform,
      variantStatus: variants.status,
      contentItemId: contentItems.id,
      contentItemTitle: contentItems.title,
      contentItemBody: contentItems.body,
      connectedAccountId: connectedAccounts.id,
      accountLabel: connectedAccounts.userLabel,
      accountStatus: connectedAccounts.status,
      platformAccountId: connectedAccounts.platformAccountId,
      platformHandle: connectedAccounts.platformHandle,
      platformDisplayName: connectedAccounts.platformDisplayName,
      providerAuthorizationId: providerAuthorizations.id,
      authorizationStatus: providerAuthorizations.status,
      authorizationProvider: providerAuthorizations.provider,
      workspaceId: contentItems.workspaceId,
    })
    .from(publications)
    .innerJoin(variants, eq(variants.id, publications.variantId))
    .innerJoin(contentItems, eq(contentItems.id, variants.contentItemId))
    .innerJoin(connectedAccounts, eq(connectedAccounts.id, publications.connectedAccountId))
    .innerJoin(
      providerAuthorizations,
      eq(providerAuthorizations.id, connectedAccounts.providerAuthorizationId),
    )
    .where(
      and(
        eq(publications.id, publicationId),
        eq(contentItems.workspaceId, workspace.id),
      ),
    )
    .limit(1);

  const publication = publicationRows[0] ?? null;

  if (!publication) {
    return {
      status: "not_found" as const,
      workspace,
    };
  }

  const attempts = await db
    .select({
      id: publishAttempts.id,
      attemptNumber: publishAttempts.attemptNumber,
      result: publishAttempts.result,
      workerId: publishAttempts.workerId,
      errorCode: publishAttempts.errorCode,
      errorMessage: publishAttempts.errorMessage,
      platformResponse: publishAttempts.platformResponse,
      startedAt: publishAttempts.startedAt,
      finishedAt: publishAttempts.finishedAt,
      createdAt: publishAttempts.createdAt,
    })
    .from(publishAttempts)
    .where(eq(publishAttempts.publicationId, publication.id))
    .orderBy(desc(publishAttempts.attemptNumber), desc(publishAttempts.startedAt));

  const events = await db
    .select({
      id: publicationEvents.id,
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
    .where(eq(publicationEvents.publicationId, publication.id))
    .orderBy(desc(publicationEvents.createdAt), desc(publicationEvents.id));

  const media = await db
    .select({
      id: publicationMedia.id,
      kind: publicationMedia.kind,
      mimeType: publicationMedia.mimeType,
      originalFilename: publicationMedia.originalFilename,
      sortOrder: publicationMedia.sortOrder,
    })
    .from(publicationMedia)
    .where(eq(publicationMedia.publicationId, publication.id))
    .orderBy(asc(publicationMedia.sortOrder), asc(publicationMedia.id));

  const webhookRows = publication.authorizationProvider === "meta"
    ? await db
        .select({
          id: providerWebhookEvents.id,
          provider: providerWebhookEvents.provider,
          providerObject: providerWebhookEvents.providerObject,
          deliveryKey: providerWebhookEvents.deliveryKey,
          status: providerWebhookEvents.status,
          matchedCount: providerWebhookEvents.matchedCount,
          updatedCount: providerWebhookEvents.updatedCount,
          confirmedCount: providerWebhookEvents.confirmedCount,
          errorCode: providerWebhookEvents.errorCode,
          errorMessage: providerWebhookEvents.errorMessage,
          metadata: providerWebhookEvents.metadata,
          receivedAt: providerWebhookEvents.receivedAt,
          processedAt: providerWebhookEvents.processedAt,
        })
        .from(providerWebhookEvents)
        .where(eq(providerWebhookEvents.provider, publication.authorizationProvider))
        .orderBy(desc(providerWebhookEvents.receivedAt), desc(providerWebhookEvents.id))
        .limit(50)
    : [];

  const relatedWebhookDeliveries = webhookRows.filter((webhook) =>
    matchesPublicationWebhookDelivery({
      externalPostId: publication.externalPostId,
      platformAccountId: publication.platformAccountId,
      metadata: webhook.metadata,
    }),
  );

  return {
    status: "ready" as const,
    workspace,
    publication,
    media,
    attempts,
    events,
    webhookDeliveries: relatedWebhookDeliveries,
  };
}

export function parsePublicationGroupScheduledFor(raw: string | undefined): Date | null {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) {
    return null;
  }

  const parsed = new Date(trimmed);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

export async function getGroupedPublicationsStateByPublishingHistoryGroupId(
  publishingHistoryGroupId: string,
) {
  const workspace = await requireCurrentUserWorkspaceAccess();
  const db = getDb();
  const trimmedGroupId = publishingHistoryGroupId.trim();

  if (!trimmedGroupId) {
    return { status: "not_found" as const, workspace };
  }

  const rows = await db
    .select({
      id: publications.id,
      status: publications.status,
      scheduledFor: publications.scheduledFor,
      publishedAt: publications.publishedAt,
      externalPostId: publications.externalPostId,
      lastErrorMessage: publications.lastErrorMessage,
      titleSnapshot: publications.titleSnapshot,
      bodySnapshot: publications.bodySnapshot,
      variantPlatform: variants.platform,
      contentItemId: contentItems.id,
      contentItemTitle: contentItems.title,
      accountLabel: connectedAccounts.userLabel,
      platformHandle: connectedAccounts.platformHandle,
      platformDisplayName: connectedAccounts.platformDisplayName,
    })
    .from(publications)
    .innerJoin(variants, eq(variants.id, publications.variantId))
    .innerJoin(contentItems, eq(contentItems.id, variants.contentItemId))
    .innerJoin(connectedAccounts, eq(connectedAccounts.id, publications.connectedAccountId))
    .where(
      and(
        eq(publications.publishingHistoryGroupId, trimmedGroupId),
        eq(contentItems.workspaceId, workspace.id),
      ),
    )
    .orderBy(asc(publications.id));

  if (rows.length === 0) {
    return { status: "not_found" as const, workspace };
  }

  const mediaByPublication = new Map<number, Array<{ id: number; kind: string; originalFilename: string | null }>>();
  for (const row of rows) {
    const mediaRows = await db
      .select({
        id: publicationMedia.id,
        kind: publicationMedia.kind,
        originalFilename: publicationMedia.originalFilename,
      })
      .from(publicationMedia)
      .where(eq(publicationMedia.publicationId, row.id));
    mediaByPublication.set(row.id, mediaRows);
  }

  return {
    status: "ready" as const,
    workspace,
    publications: rows,
    mediaByPublication,
  };
}

export async function getGroupedPublicationsState(
  contentItemId: number,
  bucket: number,
  options?: { scheduledFor?: string },
) {
  const workspace = await requireCurrentUserWorkspaceAccess();
  const db = getDb();

  const wantsExactScheduledFor =
    typeof options?.scheduledFor === "string" && options.scheduledFor.trim().length > 0;

  let scheduledForFilter: ReturnType<typeof eq> | ReturnType<typeof between>;

  if (wantsExactScheduledFor) {
    const scheduledAt = parsePublicationGroupScheduledFor(options?.scheduledFor);
    if (!scheduledAt) {
      return { status: "not_found" as const, workspace };
    }
    scheduledForFilter = eq(publications.scheduledFor, scheduledAt);
  } else {
    const bucketStart = new Date(bucket * 300_000);
    const bucketEnd = new Date((bucket + 1) * 300_000);
    if (!Number.isFinite(bucketStart.getTime()) || !Number.isFinite(bucketEnd.getTime())) {
      return { status: "not_found" as const, workspace };
    }
    scheduledForFilter = between(publications.scheduledFor, bucketStart, bucketEnd);
  }

  const rows = await db
    .select({
      id: publications.id,
      status: publications.status,
      scheduledFor: publications.scheduledFor,
      publishedAt: publications.publishedAt,
      externalPostId: publications.externalPostId,
      lastErrorMessage: publications.lastErrorMessage,
      titleSnapshot: publications.titleSnapshot,
      bodySnapshot: publications.bodySnapshot,
      variantPlatform: variants.platform,
      contentItemId: contentItems.id,
      contentItemTitle: contentItems.title,
      accountLabel: connectedAccounts.userLabel,
      platformHandle: connectedAccounts.platformHandle,
      platformDisplayName: connectedAccounts.platformDisplayName,
    })
    .from(publications)
    .innerJoin(variants, eq(variants.id, publications.variantId))
    .innerJoin(contentItems, eq(contentItems.id, variants.contentItemId))
    .innerJoin(connectedAccounts, eq(connectedAccounts.id, publications.connectedAccountId))
    .where(
      and(
        eq(contentItems.id, contentItemId),
        eq(contentItems.workspaceId, workspace.id),
        scheduledForFilter,
      ),
    )
    .orderBy(asc(publications.id));

  if (rows.length === 0) {
    return { status: "not_found" as const, workspace };
  }

  const mediaByPublication = new Map<number, Array<{ id: number; kind: string; originalFilename: string | null }>>();
  for (const row of rows) {
    const mediaRows = await db
      .select({
        id: publicationMedia.id,
        kind: publicationMedia.kind,
        originalFilename: publicationMedia.originalFilename,
      })
      .from(publicationMedia)
      .where(eq(publicationMedia.publicationId, row.id));
    mediaByPublication.set(row.id, mediaRows);
  }

  return {
    status: "ready" as const,
    workspace,
    publications: rows,
    mediaByPublication,
  };
}
