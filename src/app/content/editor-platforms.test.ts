import assert from "node:assert/strict";
import test from "node:test";

import {
  buildScheduleAllPreflightChecks,
  EDITOR_PLATFORMS,
  getCloneSourceOptions,
  getMediaCapabilitySummary,
} from "./[id]/page";

test("threads, tiktok, and youtube are exposed as real content editor platforms", () => {
  assert.deepEqual(EDITOR_PLATFORMS, ["x", "linkedin", "instagram", "facebook", "threads", "tiktok", "youtube"]);
});

test("clone sources only include other saved platform versions", () => {
  assert.deepEqual(
    getCloneSourceOptions({
      activePlatform: "threads",
      savedPlatforms: ["x", "threads", "facebook"],
    }),
    [
      { platform: "x", label: "X" },
      { platform: "facebook", label: "Facebook" },
    ],
  );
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
    platformLabel: "Instagram",
    validationIssues: [],
    effectiveAccountCount: 1,
    eligiblePublicationCount: 1,
    mediaCapabilitySummary:
      "Instagram currently supports up to 10 selected images, videos, or mixed carousel items per version.",
  });

  assert.equal(checks.every((check) => check.passed), true);
  assert.match(checks[0]?.detail ?? "", /Pass\./);
});

test("preflight checks fail when platform has validation issues", () => {
  const checks = buildScheduleAllPreflightChecks({
    platformLabel: "LinkedIn",
    validationIssues: ["LinkedIn does not support mixed image-and-video posts in this build."],
    effectiveAccountCount: 2,
    eligiblePublicationCount: 0,
    mediaCapabilitySummary:
      "LinkedIn currently supports up to 20 selected images per version, or one MP4 video.",
  });

  const rulesCheck = checks.find((check) => check.label === "Content and media rules");
  assert.equal(rulesCheck?.passed, false);
  assert.match(rulesCheck?.detail ?? "", /LinkedIn does not support mixed/);
});

test("preflight checks fail when no account is selected or auto-resolved", () => {
  const checks = buildScheduleAllPreflightChecks({
    platformLabel: "X",
    validationIssues: [],
    effectiveAccountCount: 0,
    eligiblePublicationCount: 0,
    mediaCapabilitySummary:
      "X currently supports up to 4 total attached image/video items per version. Oversized images may be auto-compressed for X only.",
  });

  const accountCheck = checks.find((check) => check.label === "Account readiness");
  assert.equal(accountCheck?.passed, false);
  assert.match(accountCheck?.detail ?? "", /Choose at least one connected X account/);
});
