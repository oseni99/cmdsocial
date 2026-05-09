import { verifyWebhook } from "@clerk/nextjs/webhooks";
import type { NextRequest } from "next/server";

import { handleClerkWebhookEvent } from "@/lib/auth/clerk-webhooks";

export async function POST(request: NextRequest) {
  try {
    const event = await verifyWebhook(request);
    const result = await handleClerkWebhookEvent(event);

    return Response.json({ received: true, result });
  } catch (error) {
    console.error("[clerk-webhook]", error);

    return Response.json(
      { error: "Invalid Clerk webhook." },
      { status: 400 },
    );
  }
}
