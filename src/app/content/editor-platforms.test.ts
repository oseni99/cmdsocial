import assert from "node:assert/strict";
import test from "node:test";

import { EDITOR_PLATFORMS, getCloneSourceOptions, getMediaCapabilitySummary } from "./[id]/page";

test("threads is exposed as a real content editor platform", () => {
  assert.deepEqual(EDITOR_PLATFORMS, ["x", "linkedin", "instagram", "facebook", "threads"]);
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
