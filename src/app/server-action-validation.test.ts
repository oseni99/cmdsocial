import assert from "node:assert/strict";
import test from "node:test";

import {
  isValidConnectedAccountLabel,
  isValidOptionalContentTitle,
  isValidOptionalDisplayName,
  isValidWorkspaceTeammateEmail,
  normalizeOptionalDisplayNameForStorage,
  parseAuthFormSource,
  parseArchiveState,
  parseContentListStatus,
  parseContentStage,
  parseIdeaListStatus,
  parsePositiveInteger,
  parseReorderDirection,
  parseTikTokPhotoMusicMode,
  parseVariantStatus,
  parseVariantMediaMode,
  parseWorkspaceMemberRole,
  parseYouTubePrivacyStatus,
} from "@/lib/forms/server-action-validation";

test("workspace teammate email validation rejects malformed addresses server-side", () => {
  assert.equal(isValidWorkspaceTeammateEmail(""), false);
  assert.equal(isValidWorkspaceTeammateEmail("missing-at-symbol"), false);
  assert.equal(isValidWorkspaceTeammateEmail(" teammate@example.com "), true);
});

test("connected account label validation rejects empty and overlong labels", () => {
  assert.equal(isValidConnectedAccountLabel(""), false);
  assert.equal(isValidConnectedAccountLabel("   "), false);
  assert.equal(isValidConnectedAccountLabel("creator-main"), true);
  assert.equal(isValidConnectedAccountLabel("a".repeat(255)), true);
  assert.equal(isValidConnectedAccountLabel("a".repeat(256)), false);
});

test("optional content titles stay nullable but still respect the 255-character limit", () => {
  assert.equal(isValidOptionalContentTitle(""), true);
  assert.equal(isValidOptionalContentTitle("  "), true);
  assert.equal(isValidOptionalContentTitle("Launch idea"), true);
  assert.equal(isValidOptionalContentTitle("a".repeat(255)), true);
  assert.equal(isValidOptionalContentTitle("a".repeat(256)), false);
});

test("optional display names stay nullable but still respect the 255-character limit", () => {
  assert.equal(isValidOptionalDisplayName(""), true);
  assert.equal(isValidOptionalDisplayName("  "), true);
  assert.equal(isValidOptionalDisplayName("Oluwatosin Oseni"), true);
  assert.equal(isValidOptionalDisplayName("a".repeat(255)), true);
  assert.equal(isValidOptionalDisplayName("a".repeat(256)), false);
});

test("optional display names are normalized into a database-safe stored value", () => {
  assert.equal(normalizeOptionalDisplayNameForStorage(""), null);
  assert.equal(normalizeOptionalDisplayNameForStorage("   "), null);
  assert.equal(normalizeOptionalDisplayNameForStorage("  Oluwatosin Oseni  "), "Oluwatosin Oseni");
  assert.equal(normalizeOptionalDisplayNameForStorage("a".repeat(255)), "a".repeat(255));
  assert.equal(normalizeOptionalDisplayNameForStorage("a".repeat(260)), "a".repeat(255));
});

test("content stages are parsed through one shared server-side allowlist", () => {
  assert.equal(parseContentStage("idea"), "idea");
  assert.equal(parseContentStage("draft"), "draft");
  assert.equal(parseContentStage("ready"), "ready");
  assert.equal(parseContentStage("published"), null);
  assert.equal(parseContentStage(""), null);
});

test("variant statuses are parsed through one shared server-side allowlist", () => {
  assert.equal(parseVariantStatus("draft"), "draft");
  assert.equal(parseVariantStatus("ready"), "ready");
  assert.equal(parseVariantStatus("invalid"), "invalid");
  assert.equal(parseVariantStatus("scheduled"), null);
  assert.equal(parseVariantStatus(""), null);
});

test("auth form sources are parsed through one shared server-side helper", () => {
  assert.equal(parseAuthFormSource("login"), "login");
  assert.equal(parseAuthFormSource("signup"), "signup");
  assert.equal(parseAuthFormSource("magic-link"), "login");
  assert.equal(parseAuthFormSource(""), "login");
});

test("workspace member roles are parsed through one shared server-side helper", () => {
  assert.equal(parseWorkspaceMemberRole("member"), "member");
  assert.equal(parseWorkspaceMemberRole("owner"), "owner");
  assert.equal(parseWorkspaceMemberRole("viewer"), "viewer");
  assert.equal(parseWorkspaceMemberRole("admin"), "member");
  assert.equal(parseWorkspaceMemberRole(""), "member");
});

test("TikTok photo music mode is parsed through one shared server-side helper", () => {
  assert.equal(parseTikTokPhotoMusicMode("recommended"), "recommended");
  assert.equal(parseTikTokPhotoMusicMode("none"), "none");
  assert.equal(parseTikTokPhotoMusicMode("auto"), "recommended");
  assert.equal(parseTikTokPhotoMusicMode(""), "recommended");
});

test("YouTube privacy status is parsed through one shared server-side helper", () => {
  assert.equal(parseYouTubePrivacyStatus("public"), "public");
  assert.equal(parseYouTubePrivacyStatus("unlisted"), "unlisted");
  assert.equal(parseYouTubePrivacyStatus("private"), "private");
  assert.equal(parseYouTubePrivacyStatus("friends"), "private");
  assert.equal(parseYouTubePrivacyStatus(""), "private");
});

test("variant media modes are parsed through one shared server-side allowlist", () => {
  assert.equal(parseVariantMediaMode("inherit"), "inherit");
  assert.equal(parseVariantMediaMode("none"), "none");
  assert.equal(parseVariantMediaMode("custom"), "custom");
  assert.equal(parseVariantMediaMode("global"), null);
  assert.equal(parseVariantMediaMode(""), null);
});

test("reorder directions are parsed through one shared server-side allowlist", () => {
  assert.equal(parseReorderDirection("up"), "up");
  assert.equal(parseReorderDirection("down"), "down");
  assert.equal(parseReorderDirection("left"), null);
  assert.equal(parseReorderDirection(""), null);
});

test("archive states are parsed through one shared server-side allowlist", () => {
  assert.equal(parseArchiveState("archive"), "archive");
  assert.equal(parseArchiveState("restore"), "restore");
  assert.equal(parseArchiveState("delete"), null);
  assert.equal(parseArchiveState(""), null);
});

test("content list statuses are parsed through one shared server-side allowlist", () => {
  assert.equal(parseContentListStatus("draft"), "draft");
  assert.equal(parseContentListStatus("ready"), "ready");
  assert.equal(parseContentListStatus("archived"), "archived");
  assert.equal(parseContentListStatus("idea"), null);
  assert.equal(parseContentListStatus(""), null);
});

test("idea list statuses are parsed through one shared server-side allowlist", () => {
  assert.equal(parseIdeaListStatus("active"), "active");
  assert.equal(parseIdeaListStatus("archived"), "archived");
  assert.equal(parseIdeaListStatus("draft"), null);
  assert.equal(parseIdeaListStatus(""), null);
});

test("positive integers are parsed through one shared server-side helper", () => {
  assert.equal(parsePositiveInteger("42"), 42);
  assert.equal(parsePositiveInteger(" 7 "), 7);
  assert.equal(parsePositiveInteger("0"), null);
  assert.equal(parsePositiveInteger("-1"), null);
  assert.equal(parsePositiveInteger("4.2"), null);
  assert.equal(parsePositiveInteger("not-a-number"), null);
  assert.equal(parsePositiveInteger(""), null);
});
