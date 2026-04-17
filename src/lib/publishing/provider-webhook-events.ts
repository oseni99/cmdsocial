import { createHash } from "node:crypto";

import { eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { providerWebhookEvents } from "@/lib/db/schema";

type ProviderWebhookStatus = "received" | "handled" | "ignored" | "failed";

function buildDeliveryKey(params: {
  provider: "meta" | "tiktok";
  requestSignature: string | null;
  body: string;
}) {
  return createHash("sha256")
    .update(`${params.provider}:${params.requestSignature ?? "no-signature"}:${params.body}`)
    .digest("hex");
}

export async function recordProviderWebhookEvent(params: {
  provider: "meta" | "tiktok";
  providerObject?: string | null;
  requestSignature?: string | null;
  body: string;
  payload?: Record<string, unknown> | null;
  metadata?: Record<string, unknown>;
}) {
  const db = getDb();
  const deliveryKey = buildDeliveryKey({
    provider: params.provider,
    requestSignature: params.requestSignature ?? null,
    body: params.body,
  });

  const rows = await db
    .insert(providerWebhookEvents)
    .values({
      provider: params.provider,
      providerObject: params.providerObject ?? null,
      deliveryKey,
      requestSignature: params.requestSignature ?? null,
      status: "received",
      payload: params.payload ?? {},
      metadata: {
        rawBodyLength: params.body.length,
        ...(params.metadata ?? {}),
      },
    })
    .returning({ id: providerWebhookEvents.id });

  return {
    id: rows[0].id,
    deliveryKey,
  };
}

export async function finalizeProviderWebhookEvent(params: {
  webhookEventId: number;
  status: ProviderWebhookStatus;
  matchedCount?: number;
  updatedCount?: number;
  confirmedCount?: number;
  errorCode?: string | null;
  errorMessage?: string | null;
  metadata?: Record<string, unknown>;
}) {
  const db = getDb();

  await db
    .update(providerWebhookEvents)
    .set({
      status: params.status,
      matchedCount: params.matchedCount ?? 0,
      updatedCount: params.updatedCount ?? 0,
      confirmedCount: params.confirmedCount ?? 0,
      errorCode: params.errorCode ?? null,
      errorMessage: params.errorMessage ?? null,
      metadata: params.metadata ?? {},
      processedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(providerWebhookEvents.id, params.webhookEventId));
}
