import assert from "node:assert/strict";
import test from "node:test";

import {
  getPreparationLeadMs,
  getPreparationLeadThreshold,
  isEligibleForEarlyPreparation,
} from "./early-preparation-policy";

const NOW = new Date("2026-05-14T12:00:00.000Z");
const LEAD_MS = getPreparationLeadMs();

function withinWindow(): Date {
  return new Date(NOW.getTime() + LEAD_MS - 1000);
}

function outsideWindow(): Date {
  return new Date(NOW.getTime() + LEAD_MS + 1000);
}

test("getPreparationLeadMs returns 5 minutes in milliseconds", () => {
  assert.equal(getPreparationLeadMs(), 5 * 60 * 1000);
});

test("getPreparationLeadThreshold returns now + lead time", () => {
  const threshold = getPreparationLeadThreshold(NOW);
  assert.equal(threshold.getTime(), NOW.getTime() + LEAD_MS);
});

test("eligible: facebook + video + not prepared + within lead window", () => {
  assert.equal(
    isEligibleForEarlyPreparation({
      scheduledFor: withinWindow(),
      preparedAt: null,
      platform: "facebook",
      hasVideo: true,
      now: NOW,
    }),
    true,
  );
});

test("eligible: instagram + video + not prepared + within lead window", () => {
  assert.equal(
    isEligibleForEarlyPreparation({
      scheduledFor: withinWindow(),
      preparedAt: null,
      platform: "instagram",
      hasVideo: true,
      now: NOW,
    }),
    true,
  );
});

test("eligible: threads + video + not prepared + within lead window", () => {
  assert.equal(
    isEligibleForEarlyPreparation({
      scheduledFor: withinWindow(),
      preparedAt: null,
      platform: "threads",
      hasVideo: true,
      now: NOW,
    }),
    true,
  );
});

test("ineligible: x + video (unsupported platform)", () => {
  assert.equal(
    isEligibleForEarlyPreparation({
      scheduledFor: withinWindow(),
      preparedAt: null,
      platform: "x",
      hasVideo: true,
      now: NOW,
    }),
    false,
  );
});

test("ineligible: linkedin + video (unsupported platform)", () => {
  assert.equal(
    isEligibleForEarlyPreparation({
      scheduledFor: withinWindow(),
      preparedAt: null,
      platform: "linkedin",
      hasVideo: true,
      now: NOW,
    }),
    false,
  );
});

test("ineligible: instagram + no video (image only)", () => {
  assert.equal(
    isEligibleForEarlyPreparation({
      scheduledFor: withinWindow(),
      preparedAt: null,
      platform: "instagram",
      hasVideo: false,
      now: NOW,
    }),
    false,
  );
});

test("ineligible: instagram + video + already prepared", () => {
  assert.equal(
    isEligibleForEarlyPreparation({
      scheduledFor: withinWindow(),
      preparedAt: new Date("2026-05-14T11:50:00.000Z"),
      platform: "instagram",
      hasVideo: true,
      now: NOW,
    }),
    false,
  );
});

test("ineligible: instagram + video + outside lead window (too far in future)", () => {
  assert.equal(
    isEligibleForEarlyPreparation({
      scheduledFor: outsideWindow(),
      preparedAt: null,
      platform: "instagram",
      hasVideo: true,
      now: NOW,
    }),
    false,
  );
});

test("ineligible: instagram + video + already past scheduled time", () => {
  assert.equal(
    isEligibleForEarlyPreparation({
      scheduledFor: new Date(NOW.getTime() - 1000),
      preparedAt: null,
      platform: "instagram",
      hasVideo: true,
      now: NOW,
    }),
    false,
  );
});

test("ineligible: tiktok + video (unsupported platform)", () => {
  assert.equal(
    isEligibleForEarlyPreparation({
      scheduledFor: withinWindow(),
      preparedAt: null,
      platform: "tiktok",
      hasVideo: true,
      now: NOW,
    }),
    false,
  );
});

test("ineligible: youtube + video (unsupported platform)", () => {
  assert.equal(
    isEligibleForEarlyPreparation({
      scheduledFor: withinWindow(),
      preparedAt: null,
      platform: "youtube",
      hasVideo: true,
      now: NOW,
    }),
    false,
  );
});

test("boundary: scheduled exactly at lead threshold is eligible", () => {
  const exactThreshold = new Date(NOW.getTime() + LEAD_MS);
  assert.equal(
    isEligibleForEarlyPreparation({
      scheduledFor: exactThreshold,
      preparedAt: null,
      platform: "instagram",
      hasVideo: true,
      now: NOW,
    }),
    true,
  );
});

test("boundary: scheduled exactly at now is not eligible", () => {
  assert.equal(
    isEligibleForEarlyPreparation({
      scheduledFor: NOW,
      preparedAt: null,
      platform: "instagram",
      hasVideo: true,
      now: NOW,
    }),
    false,
  );
});
