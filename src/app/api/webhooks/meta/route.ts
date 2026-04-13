import { NextRequest, NextResponse } from "next/server";

import {
  reconcileFacebookPageWebhookPayload,
  validateMetaWebhookVerifyToken,
  verifyMetaWebhookSignature,
} from "@/lib/publishing/facebook-webhooks";
import {
  finalizeProviderWebhookEvent,
  recordProviderWebhookEvent,
} from "@/lib/publishing/provider-webhook-events";

export async function GET(request: NextRequest) {
  const mode = request.nextUrl.searchParams.get("hub.mode");
  const token = request.nextUrl.searchParams.get("hub.verify_token");
  const challenge = request.nextUrl.searchParams.get("hub.challenge");

  if (
    mode === "subscribe" &&
    challenge &&
    validateMetaWebhookVerifyToken(token)
  ) {
    return new NextResponse(challenge, { status: 200 });
  }

  return NextResponse.json(
    { error: "Meta webhook verification failed." },
    { status: 403 },
  );
}

export async function POST(request: NextRequest) {
  const body = await request.text();
  const signatureHeader = request.headers.get("x-hub-signature-256");

  let payload: unknown = null;
  try {
    payload = JSON.parse(body);
  } catch {
    payload = null;
  }
  const payloadObject =
    payload && typeof payload === "object" && !Array.isArray(payload)
      ? String((payload as { object?: unknown }).object ?? "unknown")
      : "unknown";

  const recordedWebhook = await recordProviderWebhookEvent({
    provider: "meta",
    providerObject: payloadObject,
    requestSignature: signatureHeader,
    body,
    payload:
      payload && typeof payload === "object" && !Array.isArray(payload)
        ? (payload as Record<string, unknown>)
        : null,
  });

  if (!verifyMetaWebhookSignature({ body, signatureHeader })) {
    await finalizeProviderWebhookEvent({
      webhookEventId: recordedWebhook.id,
      status: "failed",
      errorCode: "invalid_meta_signature",
      errorMessage: "Meta webhook signature verification failed.",
    });

    return NextResponse.json(
      { error: "Invalid Meta webhook signature." },
      { status: 401 },
    );
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    await finalizeProviderWebhookEvent({
      webhookEventId: recordedWebhook.id,
      status: "failed",
      errorCode: "invalid_webhook_payload",
      errorMessage:
        "The Meta webhook body could not be parsed as a JSON object.",
    });

    return NextResponse.json(
      { error: "Invalid webhook payload." },
      { status: 400 },
    );
  }

  try {
    const result = await reconcileFacebookPageWebhookPayload(
      payload as Parameters<typeof reconcileFacebookPageWebhookPayload>[0],
    );

    const payloadEntries =
      payloadObject === "page" &&
      Array.isArray((payload as { entry?: unknown[] }).entry)
        ? (
            payload as {
              entry: Array<{
                id?: unknown;
                changes?: Array<{
                  field?: unknown;
                  value?: Record<string, unknown>;
                }>;
              }>;
            }
          ).entry.map((entry) => ({
            pageId: typeof entry.id === "string" ? entry.id : null,
            changes: (entry.changes ?? []).map((change) => ({
              field: typeof change.field === "string" ? change.field : null,
              postId:
                typeof change.value?.post_id === "string"
                  ? change.value.post_id
                  : typeof change.value?.post === "object" &&
                      change.value.post &&
                      !Array.isArray(change.value.post) &&
                      typeof (change.value.post as { id?: unknown }).id ===
                        "string"
                    ? (change.value.post as { id: string }).id
                    : null,
              item:
                typeof change.value?.item === "string"
                  ? change.value.item
                  : null,
              verb:
                typeof change.value?.verb === "string"
                  ? change.value.verb
                  : null,
              isPublished:
                change.value?.is_published === true ||
                (typeof change.value?.post === "object" &&
                  change.value.post &&
                  !Array.isArray(change.value.post) &&
                  (change.value.post as { is_published?: unknown })
                    .is_published === true),
            })),
          }))
        : null;

    console.info("[meta-webhook]", {
      object: payloadObject,
      handled: result.handled,
      matched: result.matched,
      updated: result.updated,
      confirmed: result.confirmed,
      entries: payloadEntries,
    });

    await finalizeProviderWebhookEvent({
      webhookEventId: recordedWebhook.id,
      status: result.handled ? "handled" : "ignored",
      matchedCount: result.matched,
      updatedCount: result.updated,
      confirmedCount: result.confirmed,
      metadata: {
        entries: payloadEntries ?? [],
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
      errorCode: "meta_webhook_processing_failed",
      errorMessage:
        error instanceof Error
          ? error.message
          : "Unknown webhook processing error.",
    });

    throw error;
  }
}
