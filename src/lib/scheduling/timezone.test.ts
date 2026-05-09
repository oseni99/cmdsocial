import assert from "node:assert/strict";
import test from "node:test";

import { convertWorkspaceWallClockToUtc, getScheduledTimeLabels } from "./timezone";

test("converts America/Chicago workspace wall-clock time to UTC", () => {
  const result = convertWorkspaceWallClockToUtc({
    publishDate: "2026-05-12",
    publishTime: "09:00",
    timezone: "America/Chicago",
  });

  assert.equal(result.ok, true);
  assert.equal(result.ok ? result.scheduledFor.toISOString() : "", "2026-05-12T14:00:00.000Z");
});

test("converts Europe/London workspace wall-clock time during summer time to UTC", () => {
  const result = convertWorkspaceWallClockToUtc({
    publishDate: "2026-07-01",
    publishTime: "09:00",
    timezone: "Europe/London",
  });

  assert.equal(result.ok, true);
  assert.equal(result.ok ? result.scheduledFor.toISOString() : "", "2026-07-01T08:00:00.000Z");
});

test("rejects nonexistent spring-forward wall-clock times", () => {
  const result = convertWorkspaceWallClockToUtc({
    publishDate: "2026-03-08",
    publishTime: "02:30",
    timezone: "America/Chicago",
  });

  assert.deepEqual(result, { ok: false, error: "nonexistent_time" });
});

test("accepts ambiguous fall-back wall-clock times with a deterministic instant", () => {
  const result = convertWorkspaceWallClockToUtc({
    publishDate: "2026-11-01",
    publishTime: "01:30",
    timezone: "America/Chicago",
  });

  assert.equal(result.ok, true);
  assert.match(result.ok ? result.scheduledFor.toISOString() : "", /^2026-11-01T0[67]:30:00\.000Z$/);
});

test("rejects invalid schedule inputs", () => {
  assert.deepEqual(
    convertWorkspaceWallClockToUtc({
      publishDate: "",
      publishTime: "09:00",
      timezone: "America/Chicago",
    }),
    { ok: false, error: "missing_schedule" },
  );
  assert.deepEqual(
    convertWorkspaceWallClockToUtc({
      publishDate: "2026-02-31",
      publishTime: "09:00",
      timezone: "America/Chicago",
    }),
    { ok: false, error: "invalid_date" },
  );
  assert.deepEqual(
    convertWorkspaceWallClockToUtc({
      publishDate: "2026-02-28",
      publishTime: "25:00",
      timezone: "America/Chicago",
    }),
    { ok: false, error: "invalid_time" },
  );
  assert.deepEqual(
    convertWorkspaceWallClockToUtc({
      publishDate: "2026-02-28",
      publishTime: "09:00",
      timezone: "Nope/Zone",
    }),
    { ok: false, error: "invalid_timezone" },
  );
});

test("formats scheduled time labels with workspace time first", () => {
  assert.deepEqual(
    getScheduledTimeLabels({
      date: new Date("2026-05-12T14:00:00.000Z"),
      scheduledTimezone: "America/Chicago",
      localTimezone: "America/Los_Angeles",
    }),
    {
      primary: "May 12, 9:00 AM CDT",
      secondary: "Local: May 12, 7:00 AM PDT",
    },
  );
});

test("formats scheduled time labels without duplicate local context", () => {
  assert.deepEqual(
    getScheduledTimeLabels({
      date: new Date("2026-05-12T14:00:00.000Z"),
      scheduledTimezone: "America/Chicago",
      localTimezone: "America/Chicago",
    }),
    {
      primary: "May 12, 9:00 AM CDT",
      secondary: "Workspace time",
    },
  );
});
