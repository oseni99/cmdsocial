import assert from "node:assert/strict";
import test from "node:test";

import {
  buildAvailableConnectedAccountIdsByPlatform,
  buildPlatformEditorInstanceKey,
  buildScheduleAllPreflightChecks,
  EDITOR_PLATFORMS,
  getMediaCapabilitySummary,
  getScheduleAllEligiblePublicationCount,
} from "./[id]/page";
import { getSchedulingAccountGuidance } from "./[id]/platform-editor-autosave-form";

test("platform editor identity changes when server approval state changes", () => {
  assert.notEqual(
    buildPlatformEditorInstanceKey(42, "x", "ready_for_review"),
    buildPlatformEditorInstanceKey(42, "x", "approved"),
  );
});

test("threads, tiktok, and youtube are exposed as real content editor platforms", () => {
  assert.deepEqual(EDITOR_PLATFORMS, ["x", "linkedin", "instagram", "facebook", "threads", "tiktok", "youtube"]);
});

test("threads media copy reflects live video and mixed-carousel support", () => {
  assert.equal(
    getMediaCapabilitySummary("threads", 1, ["video"]),
    "1 video attached.",
  );

  assert.equal(
    getMediaCapabilitySummary("threads", 2, ["video", "image"]),
    "Up to 20 carousel items.",
  );
});

test("tiktok media copy reflects the video-or-photo direct-post constraint", () => {
  assert.equal(
    getMediaCapabilitySummary("tiktok", 0, []),
    "1 video or up to 35 photos.",
  );

  assert.equal(
    getMediaCapabilitySummary("tiktok", 1, ["video"]),
    "1 video or up to 35 photos.",
  );

  assert.equal(
    getMediaCapabilitySummary("tiktok", 3, ["image", "image", "image"]),
    "1 video or up to 35 photos.",
  );
});

test("youtube media copy reflects the narrow single-video upload slice", () => {
  assert.equal(
    getMediaCapabilitySummary("youtube", 1, ["video"]),
    "1 video required.",
  );

  assert.equal(
    getMediaCapabilitySummary("youtube", 2, ["image", "video"]),
    "1 video required.",
  );
});

test("x media copy reflects mixed media and X-only oversized image compression", () => {
  assert.equal(
    getMediaCapabilitySummary("x", 0, []),
    "Up to 4 images/videos.",
  );

  assert.equal(
    getMediaCapabilitySummary("x", 3, ["image", "video", "video"]),
    "Up to 4 images/videos.",
  );
});

test("linkedin media copy warns that mixed image-and-video posts are unsupported", () => {
  assert.equal(
    getMediaCapabilitySummary("linkedin", 2, ["video", "image"]),
    "1 video or up to 20 images.",
  );
});

test("preflight checks pass when rules and accounts are ready", () => {
  const checks = buildScheduleAllPreflightChecks({
    platform: "instagram",
    platformLabel: "Instagram",
    validationIssues: [],
    effectiveAccountCount: 1,
    eligiblePublicationCount: 1,
    mediaCapabilitySummary:
      "Instagram currently supports up to 10 selected images, videos, or mixed carousel items per version.",
    approvalSatisfied: true,
    requireReviewApproval: false,
    liveQueueConflictLabels: [],
  });

  assert.equal(checks.every((check) => check.passed), true);
  assert.match(checks[0]?.detail ?? "", /Pass\./);
});

test("schedule-all availability only includes active connected accounts", () => {
  const availableIdsByPlatform = buildAvailableConnectedAccountIdsByPlatform([
    { id: 1, platform: "x", status: "active" },
    { id: 2, platform: "x", status: "reconnect_needed" },
    { id: 3, platform: "linkedin", status: "error" },
    { id: 4, platform: "instagram", status: "disconnected" },
    { id: 5, platform: "youtube", status: "active" },
    { id: 6, platform: "mastodon", status: "active" },
  ]);

  assert.deepEqual(availableIdsByPlatform.get("x"), [1]);
  assert.equal(availableIdsByPlatform.has("linkedin"), false);
  assert.equal(availableIdsByPlatform.has("instagram"), false);
  assert.deepEqual(availableIdsByPlatform.get("youtube"), [5]);
});

test("preflight checks fail when platform has validation issues", () => {
  const checks = buildScheduleAllPreflightChecks({
    platform: "linkedin",
    platformLabel: "LinkedIn",
    validationIssues: ["LinkedIn does not support mixed image-and-video posts in this build."],
    effectiveAccountCount: 2,
    eligiblePublicationCount: 0,
    mediaCapabilitySummary:
      "LinkedIn currently supports up to 20 selected images per version, or one MP4 video.",
    approvalSatisfied: true,
    requireReviewApproval: false,
    liveQueueConflictLabels: [],
  });

  const rulesCheck = checks.find((check) => check.label === "Content and media rules");
  assert.equal(rulesCheck?.passed, false);
  assert.match(rulesCheck?.detail ?? "", /LinkedIn does not support mixed/);
});

test("preflight checks fail when no account is selected or auto-resolved", () => {
  const checks = buildScheduleAllPreflightChecks({
    platform: "x",
    platformLabel: "X",
    validationIssues: [],
    effectiveAccountCount: 0,
    eligiblePublicationCount: 0,
    mediaCapabilitySummary:
      "X currently supports up to 4 total attached image/video items per version. Oversized images may be auto-compressed for X only.",
    approvalSatisfied: true,
    requireReviewApproval: false,
    liveQueueConflictLabels: [],
  });

  const accountCheck = checks.find((check) => check.label === "Account readiness");
  assert.equal(accountCheck?.passed, false);
  assert.match(accountCheck?.detail ?? "", /No X account connected/);
});

test("preflight checks fail early when X tries to schedule one version to multiple accounts", () => {
  const eligiblePublicationCount = getScheduleAllEligiblePublicationCount({
    platform: "x",
    ready: true,
    approvalSatisfied: true,
    rememberedAccountCount: 2,
    liveQueueConflictLabels: [],
  });
  const checks = buildScheduleAllPreflightChecks({
    platform: "x",
    platformLabel: "X",
    validationIssues: [],
    effectiveAccountCount: 2,
    eligiblePublicationCount,
    mediaCapabilitySummary:
      "X currently supports up to 4 total attached image/video items per version. Oversized images may be auto-compressed for X only.",
    approvalSatisfied: true,
    requireReviewApproval: false,
    liveQueueConflictLabels: [],
  });

  const safeguardCheck = checks.find((check) => check.label === "Platform safeguards");

  assert.equal(safeguardCheck?.passed, false);
  assert.match(safeguardCheck?.detail ?? "", /X allows only one account per version/);
  assert.equal(eligiblePublicationCount, 0);
});

test("schedule-all eligible publication count keeps non-X multi-account rows eligible", () => {
  assert.equal(
    getScheduleAllEligiblePublicationCount({
      platform: "linkedin",
      ready: true,
      approvalSatisfied: true,
      rememberedAccountCount: 2,
      liveQueueConflictLabels: [],
    }),
    2,
  );
});

test("preflight checks fail early when approval-required workspaces still need signoff", () => {
  const checks = buildScheduleAllPreflightChecks({
    platform: "facebook",
    platformLabel: "Facebook",
    validationIssues: [],
    effectiveAccountCount: 1,
    eligiblePublicationCount: 0,
    mediaCapabilitySummary:
      "Facebook versions in this build can use multiple selected images or one video. Mixed image-and-video selections are not available.",
    approvalSatisfied: false,
    requireReviewApproval: true,
    liveQueueConflictLabels: [],
  });

  const approvalCheck = checks.find((check) => check.label === "Approval policy");

  assert.equal(approvalCheck?.passed, false);
  assert.match(approvalCheck?.detail ?? "", /Needs admin approval first/);
});

test("preflight checks fail early when X is already queued on another account", () => {
  const checks = buildScheduleAllPreflightChecks({
    platform: "x",
    platformLabel: "X",
    validationIssues: [],
    effectiveAccountCount: 1,
    eligiblePublicationCount: 0,
    mediaCapabilitySummary:
      "X currently supports up to 4 total attached image/video items per version. Oversized images may be auto-compressed for X only.",
    approvalSatisfied: true,
    requireReviewApproval: false,
    liveQueueConflictLabels: ["Acme X"],
  });

  const queueCheck = checks.find((check) => check.label === "Live queue conflicts");

  assert.equal(queueCheck?.passed, false);
  assert.match(queueCheck?.detail ?? "", /Already queued via Acme X/);
});

test("scheduling guidance warns when multiple X accounts are selected", () => {
  assert.match(
    getSchedulingAccountGuidance({
      activePlatform: "x",
      selectedConnectedAccountCount: 2,
    }) ?? "",
    /Only one X account can be scheduled/,
  );
});

test("scheduling guidance stays quiet for single-account X and other platforms", () => {
  assert.equal(
    getSchedulingAccountGuidance({
      activePlatform: "x",
      selectedConnectedAccountCount: 1,
    }),
    null,
  );

  assert.equal(
    getSchedulingAccountGuidance({
      activePlatform: "linkedin",
      selectedConnectedAccountCount: 3,
    }),
    null,
  );
});
