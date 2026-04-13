import assert from "node:assert/strict";
import test from "node:test";

import { subscribeFacebookPageToFeedWebhook } from "./service";

const originalFetch = globalThis.fetch;
const originalMetaApiVersion = process.env.META_API_VERSION;

test.afterEach(() => {
  globalThis.fetch = originalFetch;

  if (originalMetaApiVersion === undefined) {
    delete process.env.META_API_VERSION;
  } else {
    process.env.META_API_VERSION = originalMetaApiVersion;
  }
});

test("subscribes a Facebook Page to feed webhooks with the Page access token", async () => {
  process.env.META_API_VERSION = "v25.0";
  let call: {
    url: string;
    method: string;
    body: string;
  } | null = null;

  globalThis.fetch = async (input, init) => {
    call = {
      url: typeof input === "string" ? input : input.toString(),
      method: init?.method ?? "GET",
      body:
        init?.body instanceof URLSearchParams
          ? init.body.toString()
          : String(init?.body ?? ""),
    };

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
      },
    });
  };

  const result = await subscribeFacebookPageToFeedWebhook({
    pageId: "page-123",
    pageAccessToken: "page-access-token",
  });

  assert.equal(result.ok, true);
  assert.deepEqual(call, {
    url: "https://graph.facebook.com/v25.0/page-123/subscribed_apps",
    method: "POST",
    body: "access_token=page-access-token&subscribed_fields=feed",
  });
});

test("returns a non-throwing failure result when the Page access token is missing", async () => {
  const result = await subscribeFacebookPageToFeedWebhook({
    pageId: "page-123",
    pageAccessToken: null,
  });

  assert.deepEqual(result, {
    ok: false,
    reason: "missing_page_access_token",
  });
});
