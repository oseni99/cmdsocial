import assert from "node:assert/strict";
import test from "node:test";

import { canApproveWithReviewNote } from "./[id]/add-review-note-form";

test("approve with note waits for the ready-for-review editor snapshot to save", () => {
  assert.equal(
    canApproveWithReviewNote({
      canApprove: true,
      hasApproveAction: true,
      reviewState: "ready_for_review",
      saveState: "saved",
    }),
    true,
  );
  assert.equal(
    canApproveWithReviewNote({
      canApprove: true,
      hasApproveAction: true,
      reviewState: "ready_for_review",
      saveState: "saving",
    }),
    false,
  );
  assert.equal(
    canApproveWithReviewNote({
      canApprove: true,
      hasApproveAction: true,
      reviewState: "draft",
      saveState: "saved",
    }),
    false,
  );
});
