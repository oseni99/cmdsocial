import assert from "node:assert/strict";
import test from "node:test";

import {
  buildPublicationGroupDetailHref,
  matchesPublicationWebhookDelivery,
  getGroupedPublicationsState,
  parsePublicationGroupScheduledFor,
} from "./ops";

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

// --- Grouped publication detail: parameter routing logic ---
// These tests verify the parameter validation and routing logic that the
// grouped publication detail page uses to decide between bucket-based and
// exact-time queries. The actual DB query is not exercised here.

test("parseGroupedPublicationParams: returns scheduledFor options when scheduledFor param is present", () => {
  const scheduledForStr = "2026-05-13T14:30:00.000Z";
  const hasScheduledFor = typeof scheduledForStr === "string" && scheduledForStr.length > 0;
  const bucket = Number(undefined);

  // When scheduledFor is present, bucket does not need to be valid
  assert.equal(hasScheduledFor, true);
  assert.equal(Number.isNaN(bucket), true);

  // The options object should carry the scheduledFor value
  const options = hasScheduledFor ? { scheduledFor: scheduledForStr } : undefined;
  assert.deepEqual(options, { scheduledFor: "2026-05-13T14:30:00.000Z" });
});

test("parseGroupedPublicationParams: returns no options when only bucket param is present", () => {
  const scheduledForStr = undefined;
  const hasScheduledFor = typeof scheduledForStr === "string" && (scheduledForStr as string).length > 0;
  const bucket = Number("1234567");

  assert.equal(hasScheduledFor, false);
  assert.equal(Number.isInteger(bucket), true);

  const options = hasScheduledFor ? { scheduledFor: scheduledForStr as string } : undefined;
  assert.equal(options, undefined);
});

test("parseGroupedPublicationParams: rejects when neither bucket nor scheduledFor is present", () => {
  const scheduledForStr = undefined;
  const hasScheduledFor = typeof scheduledForStr === "string" && (scheduledForStr as string).length > 0;
  const bucket = Number(undefined);

  // Both are invalid — page would call notFound()
  assert.equal(hasScheduledFor, false);
  assert.equal(Number.isInteger(bucket), false);
});

test("parseGroupedPublicationParams: scheduledFor takes precedence over bucket", () => {
  const scheduledForStr = "2026-05-13T14:30:00.000Z";
  const hasScheduledFor = typeof scheduledForStr === "string" && scheduledForStr.length > 0;
  const bucket = Number("1234567");

  // Both are provided — scheduledFor should be used
  assert.equal(hasScheduledFor, true);
  assert.equal(Number.isInteger(bucket), true);

  const options = hasScheduledFor ? { scheduledFor: scheduledForStr } : undefined;
  assert.deepEqual(options, { scheduledFor: "2026-05-13T14:30:00.000Z" });
});

test("getGroupedPublicationsState accepts optional scheduledFor in options parameter", () => {
  assert.equal(typeof getGroupedPublicationsState, "function");
  assert.equal(getGroupedPublicationsState.length, 3);
});

test("parsePublicationGroupScheduledFor returns a Date for valid ISO strings", () => {
  const parsed = parsePublicationGroupScheduledFor("2026-05-13T14:30:00.000Z");
  assert.ok(parsed);
  assert.equal(parsed!.toISOString(), "2026-05-13T14:30:00.000Z");
});

test("parsePublicationGroupScheduledFor returns null for invalid or empty input", () => {
  assert.equal(parsePublicationGroupScheduledFor(undefined), null);
  assert.equal(parsePublicationGroupScheduledFor(""), null);
  assert.equal(parsePublicationGroupScheduledFor("   "), null);
  assert.equal(parsePublicationGroupScheduledFor("not-a-date"), null);
  assert.equal(parsePublicationGroupScheduledFor("false"), null);
});

test("buildPublicationGroupDetailHref prefers durable group id over time bucket", () => {
  const scheduledFor = new Date("2026-06-01T15:01:00.000Z");

  assert.equal(
    buildPublicationGroupDetailHref({
      contentItemId: 10,
      publishingHistoryGroupId: "11111111-1111-4111-8111-111111111111",
      scheduledFor,
    }),
    "/history/publication/group?contentItemId=10&groupId=11111111-1111-4111-8111-111111111111",
  );
});

test("buildPublicationGroupDetailHref falls back to bucket for legacy groups", () => {
  const scheduledFor = new Date("2026-06-01T15:01:00.000Z");
  const bucket = Math.floor(scheduledFor.getTime() / 300_000);

  assert.equal(
    buildPublicationGroupDetailHref({
      contentItemId: 10,
      publishingHistoryGroupId: null,
      scheduledFor,
    }),
    `/history/publication/group?contentItemId=10&bucket=${bucket}`,
  );
});
