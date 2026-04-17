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

type TikTokWebhookPayload = {
  client_key?: string;
  event?: string;
  create_time?: number;
  user_openid?: string;
  content?: string;
};

type TikTokWebhookContent = {
  publish_id?: string;
  publish_type?: string;
  reason?: string;
};

const TIKTOK_WEBHOOK_MAX_SKEW_SECONDS = 5 * 60;

function getTikTokWebhookSigningSecret() {
  return process.env.TIKTOK_CLIENT_SECRET?.trim() || null;
}

function readTrimmedString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function parseTikTokSignatureHeader(signatureHeader: string | null) {
  if (!signatureHeader) {
    return null;
  }

  const parts = signatureHeader.split(",");
  let timestamp: string | null = null;
  let signature: string | null = null;

  for (const part of parts) {
    const [key, value] = part.split("=", 2);
    if (key === "t") {
      timestamp = value?.trim() || null;
    }
    if (key === "s") {
      signature = value?.trim() || null;
    }
  }

  if (!timestamp || !signature) {
    return null;
  }

  return { timestamp, signature };
}

export function verifyTikTokWebhookSignature(params: {
  body: string;
  signatureHeader: string | null;
  nowMs?: number;
}) {
  const signingSecret = getTikTokWebhookSigningSecret();
  const parsedHeader = parseTikTokSignatureHeader(params.signatureHeader);

  if (!signingSecret || !parsedHeader) {
    return false;
  }

  const timestampSeconds = Number(parsedHeader.timestamp);
  if (!Number.isFinite(timestampSeconds)) {
    return false;
  }

  const signedPayload = `${parsedHeader.timestamp}.${params.body}`;
  const expectedSignature = createHmac("sha256", signingSecret)
    .update(signedPayload)
    .digest("hex");

  const expectedBuffer = Buffer.from(expectedSignature, "hex");
  const providedBuffer = Buffer.from(parsedHeader.signature, "hex");

  if (
    expectedBuffer.length === 0 ||
    providedBuffer.length === 0 ||
    expectedBuffer.length !== providedBuffer.length
  ) {
    return false;
  }

  if (!timingSafeEqual(expectedBuffer, providedBuffer)) {
    return false;
  }

  const nowSeconds = Math.floor((params.nowMs ?? Date.now()) / 1000);
  return Math.abs(nowSeconds - timestampSeconds) <= TIKTOK_WEBHOOK_MAX_SKEW_SECONDS;
}

function parseTikTokWebhookContent(content: unknown): TikTokWebhookContent | null {
  if (typeof content !== "string" || !content.trim()) {
    return null;
  }

  try {
    const parsed = JSON.parse(content) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    return parsed as TikTokWebhookContent;
  } catch {
    return null;
  }
}

function readTikTokPublishIdFromAttempt(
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
      : platformResponse;

  const init =
    providerResponse.init &&
    typeof providerResponse.init === "object" &&
    !Array.isArray(providerResponse.init)
      ? (providerResponse.init as Record<string, unknown>)
      : null;
  const upload =
    providerResponse.upload &&
    typeof providerResponse.upload === "object" &&
    !Array.isArray(providerResponse.upload)
      ? (providerResponse.upload as Record<string, unknown>)
      : null;
  const initData =
    init?.data && typeof init.data === "object" && !Array.isArray(init.data)
      ? (init.data as Record<string, unknown>)
      : null;
  const uploadData =
    upload?.data && typeof upload.data === "object" && !Array.isArray(upload.data)
      ? (upload.data as Record<string, unknown>)
      : null;

  return readTrimmedString(uploadData?.publish_id) || readTrimmedString(initData?.publish_id);
}

function getTikTokWebhookReasonMessage(event: string, reason: string | null) {
  if (event === "post.publish.complete") {
    return "TikTok content-posting webhook confirmed that the publication completed.";
  }

  if (event === "post.publish.inbox_delivered") {
    return "TikTok delivered the publication to the creator inbox instead of completing a direct post.";
  }

  if (reason) {
    return `TikTok reported that the publication failed: ${reason}.`;
  }

  return "TikTok reported that the publication failed.";
}

async function reconcileTikTokContentPostingEvent(params: {
  event: string;
  userOpenId: string;
  publishId: string;
  createTime: Date;
  reason: string | null;
}) {
  const db = getDb();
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
        eq(connectedAccounts.platform, "tiktok"),
        eq(connectedAccounts.platformAccountId, params.userOpenId),
        inArray(publishAttempts.result, ["running", "success", "failed", "retry_scheduled"]),
      ),
    );

  const matchingRows = attemptRows.filter((row) => {
    return readTikTokPublishIdFromAttempt(row.platformResponse) === params.publishId;
  });

  let updated = 0;
  let confirmed = 0;

  for (const row of matchingRows) {
    const reasonCode =
      params.event === "post.publish.complete"
        ? "tiktok_webhook_publish_confirmed"
        : params.event === "post.publish.inbox_delivered"
          ? "tiktok_webhook_inbox_delivered"
          : "tiktok_webhook_publish_failed";
    const shouldRecordEvent =
      params.event === "post.publish.complete" || row.publicationStatus !== "published";

    const existingEvent = await db
      .select({ id: publicationEvents.id })
      .from(publicationEvents)
      .where(
        and(
          eq(publicationEvents.publicationId, row.publicationId),
          eq(publicationEvents.reasonCode, reasonCode),
        ),
      )
      .limit(1);

    if (params.event === "post.publish.complete") {
      if (row.publicationStatus !== "published") {
        await db
          .update(publications)
          .set({
            status: "published",
            externalPostId: row.externalPostId ?? params.publishId,
            publishedAt: row.publishedAt ?? params.createTime,
            nextRetryAt: null,
            processingStartedAt: null,
            processingWorkerId: null,
            lastErrorCode: null,
            lastErrorMessage: null,
            updatedAt: params.createTime,
          })
          .where(eq(publications.id, row.publicationId));
        updated += 1;
      }
    } else if (row.publicationStatus !== "published") {
      await db
        .update(publications)
        .set({
          status: "failed",
          nextRetryAt: null,
          processingStartedAt: null,
          processingWorkerId: null,
          lastErrorCode:
            params.event === "post.publish.inbox_delivered"
              ? "tiktok_sent_to_inbox"
              : params.reason ?? "tiktok_webhook_publish_failed",
          lastErrorMessage: getTikTokWebhookReasonMessage(params.event, params.reason),
          updatedAt: params.createTime,
        })
        .where(eq(publications.id, row.publicationId));
      updated += 1;
    }

    if (shouldRecordEvent && !existingEvent[0]) {
      await appendPublicationEvent({
        publicationId: row.publicationId,
        fromStatus: row.publicationStatus as PublicationStatus,
        toStatus:
          params.event === "post.publish.complete" ? "published" : "failed",
        reasonCode,
        reasonMessage: getTikTokWebhookReasonMessage(params.event, params.reason),
        actorType: "system",
        metadata: {
          publishId: params.publishId,
          userOpenId: params.userOpenId,
          event: params.event,
          reason: params.reason,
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

export async function reconcileTikTokWebhookPayload(payload: TikTokWebhookPayload) {
  const event = readTrimmedString(payload.event);
  const userOpenId = readTrimmedString(payload.user_openid);
  const content = parseTikTokWebhookContent(payload.content);
  const publishId = readTrimmedString(content?.publish_id);

  if (!event || !userOpenId || !publishId) {
    return {
      handled: false,
      matched: 0,
      updated: 0,
      confirmed: 0,
    };
  }

  if (
    event !== "post.publish.complete" &&
    event !== "post.publish.failed" &&
    event !== "post.publish.inbox_delivered"
  ) {
    return {
      handled: false,
      matched: 0,
      updated: 0,
      confirmed: 0,
    };
  }

  const result = await reconcileTikTokContentPostingEvent({
    event,
    userOpenId,
    publishId,
    createTime:
      typeof payload.create_time === "number" && Number.isFinite(payload.create_time)
        ? new Date(payload.create_time * 1000)
        : new Date(),
    reason: readTrimmedString(content?.reason),
  });

  return {
    handled: true,
    ...result,
  };
}
