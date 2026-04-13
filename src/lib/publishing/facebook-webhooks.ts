import { createHmac, timingSafeEqual } from "node:crypto";

import { and, eq, inArray } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import {
  connectedAccounts,
  publicationEvents,
  publications,
  publishAttempts,
} from "@/lib/db/schema";
import { appendPublicationEvent } from "@/lib/publishing/publication-events";

type PublicationStatus =
  | "scheduled"
  | "publishing"
  | "published"
  | "failed"
  | "reconnect_needed"
  | "canceled";

type FacebookFeedWebhookPayload = {
  object?: string;
  entry?: Array<{
    id?: string;
    time?: number;
    changes?: Array<{
      field?: string;
      value?: Record<string, unknown>;
    }>;
  }>;
};

function getMetaWebhookVerifyToken() {
  return process.env.META_WEBHOOK_VERIFY_TOKEN?.trim() || null;
}

function getMetaWebhookSigningSecret() {
  return process.env.META_APP_SECRET?.trim() || null;
}

export function validateMetaWebhookVerifyToken(token: string | null) {
  const expectedToken = getMetaWebhookVerifyToken();
  return !!expectedToken && !!token && token === expectedToken;
}

export function verifyMetaWebhookSignature(params: {
  body: string;
  signatureHeader: string | null;
}) {
  const signingSecret = getMetaWebhookSigningSecret();

  if (!signingSecret || !params.signatureHeader) {
    return false;
  }

  const [algorithm, providedSignature] = params.signatureHeader.split("=", 2);
  if (algorithm !== "sha256" || !providedSignature) {
    return false;
  }

  const expectedSignature = createHmac("sha256", signingSecret)
    .update(params.body)
    .digest("hex");

  const expectedBuffer = Buffer.from(expectedSignature, "hex");
  const providedBuffer = Buffer.from(providedSignature, "hex");

  if (
    expectedBuffer.length === 0 ||
    providedBuffer.length === 0 ||
    expectedBuffer.length !== providedBuffer.length
  ) {
    return false;
  }

  return timingSafeEqual(expectedBuffer, providedBuffer);
}

function readTrimmedString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function readFacebookFeedPostId(value: Record<string, unknown>) {
  return (
    readTrimmedString(value.post_id) ||
    readTrimmedString(
      (value.post as Record<string, unknown> | undefined)?.id,
    ) ||
    readTrimmedString(
      (value.post as Record<string, unknown> | undefined)?.post_id,
    )
  );
}

function buildFacebookPostIdCandidates(pageId: string, postId: string) {
  const trimmedPageId = pageId.trim();
  const trimmedPostId = postId.trim();

  if (!trimmedPageId || !trimmedPostId) {
    return [];
  }

  const candidates = new Set<string>();
  candidates.add(trimmedPostId);

  if (trimmedPostId.startsWith(`${trimmedPageId}_`)) {
    const [, rawPostId] = trimmedPostId.split("_", 2);
    if (rawPostId?.trim()) {
      candidates.add(rawPostId.trim());
    }
  } else {
    candidates.add(`${trimmedPageId}_${trimmedPostId}`);
  }

  return Array.from(candidates);
}

function readFacebookPublishAttemptPostId(
  platformResponse: Record<string, unknown> | null | undefined,
) {
  if (!platformResponse) {
    return null;
  }

  const providerResponse =
    platformResponse.providerResponse &&
    typeof platformResponse.providerResponse === "object" &&
    !Array.isArray(platformResponse.providerResponse)
      ? (platformResponse.providerResponse as Record<string, unknown>)
      : null;
  const publishReel =
    providerResponse?.publishReel &&
    typeof providerResponse.publishReel === "object" &&
    !Array.isArray(providerResponse.publishReel)
      ? (providerResponse.publishReel as Record<string, unknown>)
      : null;

  return readTrimmedString(publishReel?.post_id);
}

function isFacebookFeedPublishConfirmation(value: Record<string, unknown>) {
  if (value.verb === "remove") {
    return false;
  }

  const postRecord =
    value.post && typeof value.post === "object" && !Array.isArray(value.post)
      ? (value.post as Record<string, unknown>)
      : null;

  return (
    value.field === "feed" ||
    value.item === "post" ||
    value.item === "photo" ||
    value.item === "video" ||
    postRecord?.is_published === true ||
    value.is_published === true
  );
}

async function reconcileFacebookPageFeedChange(params: {
  pageId: string;
  eventTime: Date;
  changeValue: Record<string, unknown>;
}) {
  const facebookPostId = readFacebookFeedPostId(params.changeValue);
  const postRecord =
    params.changeValue.post &&
    typeof params.changeValue.post === "object" &&
    !Array.isArray(params.changeValue.post)
      ? (params.changeValue.post as Record<string, unknown>)
      : null;
  const isPublished =
    postRecord?.is_published === true ||
    params.changeValue.is_published === true ||
    params.changeValue.published === 1 ||
    params.changeValue.published === true;

  if (
    !facebookPostId ||
    !isPublished ||
    !isFacebookFeedPublishConfirmation(params.changeValue)
  ) {
    return { matched: 0, updated: 0, confirmed: 0 };
  }

  const db = getDb();
  const facebookPostIdCandidates = buildFacebookPostIdCandidates(
    params.pageId,
    facebookPostId,
  );
  let matchingRows = await db
    .select({
      publicationId: publications.id,
      publicationStatus: publications.status,
      publishedAt: publications.publishedAt,
      externalPostId: publications.externalPostId,
    })
    .from(publications)
    .innerJoin(
      connectedAccounts,
      eq(connectedAccounts.id, publications.connectedAccountId),
    )
    .where(
      and(
        eq(connectedAccounts.platform, "facebook"),
        eq(connectedAccounts.platformAccountId, params.pageId),
        inArray(publications.externalPostId, facebookPostIdCandidates),
      ),
    );

  if (matchingRows.length === 0) {
    const attemptRows = await db
      .select({
        publicationId: publications.id,
        publicationStatus: publications.status,
        publishedAt: publications.publishedAt,
        externalPostId: publications.externalPostId,
        platformResponse: publishAttempts.platformResponse,
      })
      .from(publications)
      .innerJoin(
        connectedAccounts,
        eq(connectedAccounts.id, publications.connectedAccountId),
      )
      .innerJoin(
        publishAttempts,
        eq(publishAttempts.publicationId, publications.id),
      )
      .where(
        and(
          eq(connectedAccounts.platform, "facebook"),
          eq(connectedAccounts.platformAccountId, params.pageId),
          eq(publishAttempts.result, "success"),
        ),
      );

    const dedupedMatches = new Map<number, (typeof matchingRows)[number]>();

    for (const row of attemptRows) {
      const publishAttemptPostId = readFacebookPublishAttemptPostId(row.platformResponse);
      if (
        !publishAttemptPostId ||
        !facebookPostIdCandidates.includes(publishAttemptPostId)
      ) {
        continue;
      }

      dedupedMatches.set(row.publicationId, {
        publicationId: row.publicationId,
        publicationStatus: row.publicationStatus,
        publishedAt: row.publishedAt,
        externalPostId: row.externalPostId,
      });
    }

    matchingRows = Array.from(dedupedMatches.values());
  }

  let updated = 0;
  let confirmed = 0;

  for (const row of matchingRows) {
    const existingConfirmation = await db
      .select({ id: publicationEvents.id })
      .from(publicationEvents)
      .where(
        and(
          eq(publicationEvents.publicationId, row.publicationId),
          eq(publicationEvents.reasonCode, "facebook_feed_publish_confirmed"),
        ),
      )
      .limit(1);

    if (row.publicationStatus !== "published") {
      await db
        .update(publications)
        .set({
          status: "published",
          externalPostId: facebookPostId,
          publishedAt: row.publishedAt ?? params.eventTime,
          nextRetryAt: null,
          processingStartedAt: null,
          processingWorkerId: null,
          lastErrorCode: null,
          lastErrorMessage: null,
          updatedAt: params.eventTime,
        })
        .where(eq(publications.id, row.publicationId));
      updated += 1;
    } else if (row.externalPostId !== facebookPostId) {
      await db
        .update(publications)
        .set({
          externalPostId: facebookPostId,
          updatedAt: params.eventTime,
        })
        .where(eq(publications.id, row.publicationId));
    }

    if (!existingConfirmation[0]) {
      await appendPublicationEvent({
        publicationId: row.publicationId,
        fromStatus: (row.publicationStatus as PublicationStatus) ?? "published",
        toStatus: "published",
        reasonCode: "facebook_feed_publish_confirmed",
        reasonMessage:
          "Facebook Page feed webhook confirmed that the scheduled post is published.",
        actorType: "system",
        metadata: {
          facebookPostId,
          pageId: params.pageId,
          isPublished: true,
        },
      });
      confirmed += 1;
    }
  }

  return {
    matched: matchingRows.length,
    updated,
    confirmed,
  };
}

export async function reconcileFacebookPageWebhookPayload(
  payload: FacebookFeedWebhookPayload,
) {
  if (payload.object !== "page") {
    return {
      handled: false,
      matched: 0,
      updated: 0,
      confirmed: 0,
    };
  }

  let matched = 0;
  let updated = 0;
  let confirmed = 0;

  for (const entry of payload.entry ?? []) {
    const pageId = readTrimmedString(entry.id);
    const eventTime =
      typeof entry.time === "number" && Number.isFinite(entry.time)
        ? new Date(entry.time)
        : new Date();

    if (!pageId) {
      continue;
    }

    for (const change of entry.changes ?? []) {
      if (change.field !== "feed" || !change.value) {
        continue;
      }

      const result = await reconcileFacebookPageFeedChange({
        pageId,
        eventTime,
        changeValue: change.value,
      });

      matched += result.matched;
      updated += result.updated;
      confirmed += result.confirmed;
    }
  }

  return {
    handled: true,
    matched,
    updated,
    confirmed,
  };
}
