import assert from "node:assert/strict";
import test from "node:test";

import {
  canApproveWithReviewNote,
  shouldRefreshEditorAfterReviewNoteAction,
} from "./[id]/add-review-note-form";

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

test("request changes refreshes the editor only after the server accepts it", () => {
  assert.equal(shouldRefreshEditorAfterReviewNoteAction("request_changes", "success"), true);
  assert.equal(shouldRefreshEditorAfterReviewNoteAction("request_changes", "error"), false);
  assert.equal(shouldRefreshEditorAfterReviewNoteAction("add", "success"), false);
  assert.equal(shouldRefreshEditorAfterReviewNoteAction("approve_with_note", "success"), false);
});
