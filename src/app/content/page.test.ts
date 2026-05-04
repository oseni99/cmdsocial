import assert from "node:assert/strict";
import test from "node:test";

import { getReviewSummaryTone } from "./page";

test("review summary tone highlights posts waiting on review", () => {
  assert.equal(
    getReviewSummaryTone({
      approvedCount: 0,
      readyForReviewCount: 1,
    }),
    "content-library-review-pill content-library-review-pill--needs-review",
  );
});

test("review summary tone marks approved posts with success styling", () => {
  assert.equal(
    getReviewSummaryTone({
      approvedCount: 1,
      readyForReviewCount: 0,
    }),
    "content-library-review-pill content-library-review-pill--approved",
  );
});

test("review summary tone keeps posts without approval activity muted", () => {
  assert.equal(
    getReviewSummaryTone({
      approvedCount: 0,
      readyForReviewCount: 0,
    }),
    "content-library-review-pill content-library-review-pill--draft",
  );
});
