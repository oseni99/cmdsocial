import { NextRequest, NextResponse } from "next/server";

import {
  finalizeProviderWebhookEvent,
  recordProviderWebhookEvent,
} from "@/lib/publishing/provider-webhook-events";
import {
  reconcileTikTokWebhookPayload,
  verifyTikTokWebhookSignature,
} from "@/lib/publishing/tiktok-webhooks";

export async function GET() {
  return NextResponse.json({ ok: true });
}

export async function POST(request: NextRequest) {
  const body = await request.text();
  const signatureHeader = request.headers.get("TikTok-Signature");

  let payload: unknown = null;
  try {
    payload = JSON.parse(body);
  } catch {
    payload = null;
  }

  const eventName =
    payload && typeof payload === "object" && !Array.isArray(payload)
      ? String((payload as { event?: unknown }).event ?? "unknown")
      : "unknown";

  const recordedWebhook = await recordProviderWebhookEvent({
    provider: "tiktok",
    providerObject: eventName,
    requestSignature: signatureHeader,
    body,
    payload:
      payload && typeof payload === "object" && !Array.isArray(payload)
        ? (payload as Record<string, unknown>)
        : null,
  });

  if (!verifyTikTokWebhookSignature({ body, signatureHeader })) {
    await finalizeProviderWebhookEvent({
      webhookEventId: recordedWebhook.id,
      status: "failed",
      errorCode: "invalid_tiktok_signature",
      errorMessage: "TikTok webhook signature verification failed.",
    });

    return NextResponse.json(
      { error: "Invalid TikTok webhook signature." },
      { status: 401 },
    );
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    await finalizeProviderWebhookEvent({
      webhookEventId: recordedWebhook.id,
      status: "failed",
      errorCode: "invalid_webhook_payload",
      errorMessage:
        "The TikTok webhook body could not be parsed as a JSON object.",
    });

    return NextResponse.json(
      { error: "Invalid webhook payload." },
      { status: 400 },
    );
  }

  try {
    const result = await reconcileTikTokWebhookPayload(
      payload as Parameters<typeof reconcileTikTokWebhookPayload>[0],
    );

    const parsedContent =
      typeof (payload as { content?: unknown }).content === "string"
        ? (() => {
            try {
              const content = JSON.parse(
                (payload as { content: string }).content,
              ) as Record<string, unknown>;
              return {
                publishId:
                  typeof content.publish_id === "string"
                    ? content.publish_id
                    : null,
                reason:
                  typeof content.reason === "string" ? content.reason : null,
                publishType:
                  typeof content.publish_type === "string"
                    ? content.publish_type
                    : null,
              };
            } catch {
              return null;
            }
          })()
        : null;

    console.info("[tiktok-webhook]", {
      event: eventName,
      handled: result.handled,
      matched: result.matched,
      updated: result.updated,
      confirmed: result.confirmed,
      userOpenId:
        typeof (payload as { user_openid?: unknown }).user_openid === "string"
          ? (payload as { user_openid: string }).user_openid
          : null,
      content: parsedContent,
    });

    await finalizeProviderWebhookEvent({
      webhookEventId: recordedWebhook.id,
      status: result.handled ? "handled" : "ignored",
      matchedCount: result.matched,
      updatedCount: result.updated,
      confirmedCount: result.confirmed,
      metadata: {
        event: eventName,
        userOpenId:
          typeof (payload as { user_openid?: unknown }).user_openid === "string"
            ? (payload as { user_openid: string }).user_openid
            : null,
        content: parsedContent,
      },
    });

    return NextResponse.json({
      ok: true,
      ...result,
    });
  } catch (error) {
    await finalizeProviderWebhookEvent({
      webhookEventId: recordedWebhook.id,
      status: "failed",
      errorCode: "tiktok_webhook_processing_failed",
      errorMessage:
        error instanceof Error
          ? error.message
          : "Unknown webhook processing error.",
    });

    throw error;
  }
}
