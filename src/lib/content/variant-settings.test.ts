import assert from "node:assert/strict";
import test from "node:test";

import {
  getVariantReviewState,
  getYouTubePlaylistSelection,
  normalizeVariantSettings,
} from "./variant-settings";

test("variant settings normalize review state safely", () => {
  assert.equal(getVariantReviewState(null), "draft");
  assert.equal(getVariantReviewState({ reviewState: "draft" }), "draft");
  assert.equal(
    getVariantReviewState({ reviewState: "ready_for_review" }),
    "ready_for_review",
  );
  assert.equal(getVariantReviewState({ reviewState: "approved" }), "approved");
  assert.equal(getVariantReviewState({ reviewState: "published" }), "draft");
});

test("variant settings keep valid playlist selections while ignoring malformed values", () => {
  assert.deepEqual(
    getYouTubePlaylistSelection({
      youtubePlaylistSelection: {
        connectedAccountId: 42,
        playlistId: "PL-123",
      },
    }),
    {
      connectedAccountId: 42,
      playlistId: "PL-123",
    },
  );

  assert.deepEqual(
    normalizeVariantSettings({
      reviewState: "approved",
      youtubePlaylistSelection: {
        connectedAccountId: 0,
        playlistId: "",
      },
    }),
    {
      reviewState: "approved",
    },
  );
});
