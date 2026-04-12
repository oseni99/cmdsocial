import assert from "node:assert/strict";
import test from "node:test";

import {
  formatPublicationEventReasonCode,
  getPublicationDisplayTitle,
  getPublicationEventTransitionLabel,
} from "./page";

test("prefers a saved variant title when present", () => {
  assert.equal(
    getPublicationDisplayTitle({
      variantTitle: "LinkedIn launch note",
      contentItemTitle: "Fallback content title",
      variantBody: "This is the body preview that should not be used.",
    }),
    "LinkedIn launch note",
  );
});

test("falls back to content item title when the variant title is blank", () => {
  assert.equal(
    getPublicationDisplayTitle({
      variantTitle: "   ",
      contentItemTitle: "Source post title",
      variantBody: "This body preview should still be ignored.",
    }),
    "Source post title",
  );
});

test("uses a cleaned body preview when no title exists", () => {
  assert.equal(
    getPublicationDisplayTitle({
      variantTitle: null,
      contentItemTitle: null,
      variantBody: "   this is a test content\nwith extra spacing that should collapse   ",
    }),
    "this is a test content with extra spacing that should collapse",
  );
});

test("returns a truncated body preview for long untitled publications", () => {
  assert.equal(
    getPublicationDisplayTitle({
      variantTitle: null,
      contentItemTitle: "",
      variantBody:
        "This is a long publication body that should be shortened into a tidy preview when no title exists on the card.",
    }),
    "This is a long publication body that should be shortened into a tidy pr…",
  );
});

test("formats publication event reason codes into readable labels", () => {
  assert.equal(
    formatPublicationEventReasonCode("worker_reclaimed_stale_publication"),
    "Worker Reclaimed Stale Publication",
  );
});

test("formats publication event transitions with both statuses when available", () => {
  assert.equal(
    getPublicationEventTransitionLabel({
      fromStatus: "publishing",
      toStatus: "published",
    }),
    "publishing → published",
  );
});

test("formats publication event transitions without a from status for created rows", () => {
  assert.equal(
    getPublicationEventTransitionLabel({
      fromStatus: null,
      toStatus: "scheduled",
    }),
    "scheduled",
  );
});
