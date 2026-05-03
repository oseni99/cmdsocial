import assert from "node:assert/strict";
import test from "node:test";

import {
  buildAvailableConnectedAccountIdsByPlatform,
  buildScheduleAllPreflightChecks,
  EDITOR_PLATFORMS,
  getMediaCapabilitySummary,
  getScheduleAllEligiblePublicationCount,
} from "./[id]/page";
import { getSchedulingAccountGuidance } from "./[id]/platform-editor-autosave-form";

test("threads, tiktok, and youtube are exposed as real content editor platforms", () => {
  assert.deepEqual(EDITOR_PLATFORMS, ["x", "linkedin", "instagram", "facebook", "threads", "tiktok", "youtube"]);
});

test("threads media copy reflects live video and mixed-carousel support", () => {
  assert.equal(
    getMediaCapabilitySummary("threads", 1, ["video"]),
    "Threads can publish one video per post in this build.",
  );

  assert.equal(
    getMediaCapabilitySummary("threads", 2, ["video", "image"]),
    "Threads currently supports up to 20 selected images, videos, or mixed carousel items per version.",
  );
});

test("tiktok media copy reflects the video-or-photo direct-post constraint", () => {
  assert.equal(
    getMediaCapabilitySummary("tiktok", 0, []),
    "TikTok direct posting requires either one selected MP4, MOV, or WEBM video, or 1 to 35 selected JPEG/WEBP photos per version.",
  );

  assert.equal(
    getMediaCapabilitySummary("tiktok", 1, ["video"]),
    "TikTok direct posting currently supports either one MP4, MOV, or WEBM video, or 1 to 35 JPEG/WEBP photos per version.",
  );

  assert.equal(
    getMediaCapabilitySummary("tiktok", 3, ["image", "image", "image"]),
    "TikTok direct posting currently supports either one selected MP4, MOV, or WEBM video, or 1 to 35 selected JPEG/WEBP photos per version.",
  );
});

test("youtube media copy reflects the narrow single-video upload slice", () => {
  assert.equal(
    getMediaCapabilitySummary("youtube", 1, ["video"]),
    "YouTube currently supports exactly one selected video per version in this build.",
  );

  assert.equal(
    getMediaCapabilitySummary("youtube", 2, ["image", "video"]),
    "YouTube currently supports exactly one selected video per version in this build.",
  );
});

test("x media copy reflects mixed media and X-only oversized image compression", () => {
  assert.equal(
    getMediaCapabilitySummary("x", 0, []),
    "X can publish up to 4 total attached image/video items in one post. Oversized images may be auto-compressed for X only.",
  );

  assert.equal(
    getMediaCapabilitySummary("x", 3, ["image", "video", "video"]),
    "X currently supports up to 4 total attached image/video items per version. Oversized images may be auto-compressed for X only.",
  );
});

test("linkedin media copy warns that mixed image-and-video posts are unsupported", () => {
  assert.equal(
    getMediaCapabilitySummary("linkedin", 2, ["video", "image"]),
    "LinkedIn does not support mixed image-and-video posts in this build. Use either one MP4 video or up to 20 selected images.",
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
  assert.match(accountCheck?.detail ?? "", /Choose at least one connected X account/);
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
  const scopeCheck = checks.find((check) => check.label === "Publish scope");

  assert.equal(safeguardCheck?.passed, false);
  assert.match(safeguardCheck?.detail ?? "", /X can only schedule one account per version/);
  assert.equal(scopeCheck?.passed, false);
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
  const scopeCheck = checks.find((check) => check.label === "Publish scope");

  assert.equal(approvalCheck?.passed, false);
  assert.match(approvalCheck?.detail ?? "", /requires an approved version/);
  assert.equal(scopeCheck?.passed, false);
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
  const scopeCheck = checks.find((check) => check.label === "Publish scope");

  assert.equal(queueCheck?.passed, false);
  assert.match(queueCheck?.detail ?? "", /already queued through Acme X/);
  assert.equal(scopeCheck?.passed, false);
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
