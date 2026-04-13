import assert from "node:assert/strict";
import test from "node:test";

import { matchesPublicationWebhookDelivery } from "./ops";

test("matches a webhook delivery when metadata contains the exact external post id", () => {
  assert.equal(
    matchesPublicationWebhookDelivery({
      externalPostId: "1122083247647341_122102198630782729",
      platformAccountId: "1122083247647341",
      metadata: {
        entries: [
          {
            pageId: "1122083247647341",
            changes: [
              {
                postId: "1122083247647341_122102198630782729",
              },
            ],
          },
        ],
      },
    }),
    true,
  );
});

test("matches a webhook delivery when metadata contains the raw post id form", () => {
  assert.equal(
    matchesPublicationWebhookDelivery({
      externalPostId: "1122083247647341_122102198630782729",
      platformAccountId: "1122083247647341",
      metadata: {
        entries: [
          {
            pageId: "1122083247647341",
            changes: [
              {
                postId: "122102198630782729",
              },
            ],
          },
        ],
      },
    }),
    true,
  );
});

test("does not match a webhook delivery from a different page", () => {
  assert.equal(
    matchesPublicationWebhookDelivery({
      externalPostId: "1122083247647341_122102198630782729",
      platformAccountId: "1122083247647341",
      metadata: {
        entries: [
          {
            pageId: "9999999999999999",
            changes: [
              {
                postId: "1122083247647341_122102198630782729",
              },
            ],
          },
        ],
      },
    }),
    false,
  );
});
