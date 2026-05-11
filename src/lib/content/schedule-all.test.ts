import assert from "node:assert/strict";
import test from "node:test";

import {
  buildScheduleAllPlatformPlan,
  getAutoCreatedPlatformVersionStatus,
} from "./schedule-all";

test("auto-generates an unsaved platform version from base content when one account is unambiguous", () => {
  const plan = buildScheduleAllPlatformPlan({
    platform: "linkedin",
    isActive: false,
    contentBody: "Ship the same post everywhere.",
    contentAttachmentCount: 2,
    contentAttachmentKinds: ["image", "image"],
    availableConnectedAccountIds: [42],
  });

  assert.equal(plan.hasVariant, false);
  assert.equal(plan.usesBaseContentFallback, true);
  assert.equal(plan.ready, true);
  assert.deepEqual(plan.validationIssues, []);
  assert.deepEqual(plan.effectiveConnectedAccountIds, [42]);
  assert.equal(plan.accountResolution, "single_available");
  assert.equal(plan.shouldAutoCreateVariant, true);
  assert.equal(plan.bodyToUse, "Ship the same post everywhere.");
});

test("keeps an existing custom variant authoritative even when base content would be valid", () => {
  const plan = buildScheduleAllPlatformPlan({
    platform: "instagram",
    isActive: false,
    contentBody: "Base content is valid, but the saved custom version should win.",
    contentAttachmentCount: 1,
    contentAttachmentKinds: ["image"],
    availableConnectedAccountIds: [7],
    existingVariant: {
      body: "Saved custom version with no media selected.",
      status: "invalid",
      validationIssues: [
        "Instagram publishing currently requires at least one selected image per version.",
      ],
      preferredConnectedAccountIds: [],
    },
  });

  assert.equal(plan.hasVariant, true);
  assert.equal(plan.usesBaseContentFallback, false);
  assert.equal(plan.ready, false);
  assert.deepEqual(plan.effectiveConnectedAccountIds, [7]);
  assert.equal(plan.accountResolution, "single_available");
  assert.equal(plan.shouldAutoCreateVariant, false);
  assert.equal(plan.bodyToUse, "Saved custom version with no media selected.");
});

test("allows schedule-all base-content fallback when Facebook base content includes one supported video", () => {
  const plan = buildScheduleAllPlatformPlan({
    platform: "facebook",
    isActive: false,
    contentBody: "Base content with a stored video.",
    contentAttachmentCount: 1,
    contentAttachmentKinds: ["video"],
    contentAttachments: [
      {
        kind: "video",
        mimeType: "video/mp4",
        width: 1080,
        height: 1920,
        durationSeconds: 12,
      },
    ],
    availableConnectedAccountIds: [5],
  });

  assert.equal(plan.ready, true);
  assert.deepEqual(plan.validationIssues, []);
  assert.equal(plan.shouldAutoCreateVariant, true);
});

test("blocks schedule-all base-content fallback when an Instagram mixed carousel lacks metadata", () => {
  const plan = buildScheduleAllPlatformPlan({
    platform: "instagram",
    isActive: false,
    contentBody: "Base content with an image and video.",
    contentAttachmentCount: 2,
    contentAttachmentKinds: ["video", "image"],
    contentAttachments: [
      {
        kind: "video",
        mimeType: "video/mp4",
        width: null,
        height: null,
        durationSeconds: null,
      },
      {
        kind: "image",
        mimeType: "image/jpeg",
        width: 1080,
        height: 1350,
        durationSeconds: null,
      },
    ],
    availableConnectedAccountIds: [5],
  });

  assert.equal(plan.ready, false);
  assert.deepEqual(plan.validationIssues, [
    "Instagram carousels that include video need complete image and video metadata before scheduling. Re-upload the selected media and try again.",
  ]);
  assert.equal(plan.shouldAutoCreateVariant, false);
});

test("auto-created platform versions are ready only when validation passes", () => {
  assert.equal(getAutoCreatedPlatformVersionStatus([]), "ready");
  assert.equal(
    getAutoCreatedPlatformVersionStatus(["TikTok direct posting requires selected media."]),
    "invalid",
  );
});
