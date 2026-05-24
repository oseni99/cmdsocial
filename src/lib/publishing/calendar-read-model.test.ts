import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  getCalendarWeekRange,
  groupCalendarPublications,
  MAX_CALENDAR_WEEK_OFFSET,
  parseCalendarWeekOffset,
  type CalendarMediaRow,
  type CalendarPublicationRow,
} from "./calendar-read-model";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeRow(overrides: Partial<CalendarPublicationRow> & { publicationId: number }): CalendarPublicationRow {
  return {
    contentItemId: 1,
    publishingHistoryGroupId: null,
    scheduledFor: new Date("2026-05-12T14:00:00.000Z"),
    scheduledTimezone: "America/Chicago",
    bodySnapshot: "Hello world",
    platform: "x",
    accountLabel: "My X Account",
    ...overrides,
  };
}

function makeMedia(overrides: Partial<CalendarMediaRow> & { publicationId: number }): CalendarMediaRow {
  return {
    mediaId: 100,
    kind: "image",
    storageKey: "uploads/photo.jpg",
    sortOrder: 0,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Week query param parsing
// ---------------------------------------------------------------------------

describe("parseCalendarWeekOffset", () => {
  test("defaults undefined, empty, and non-numeric strings to 0", () => {
    assert.equal(parseCalendarWeekOffset(undefined), 0);
    assert.equal(parseCalendarWeekOffset(""), 0);
    assert.equal(parseCalendarWeekOffset("abc"), 0);
  });

  test("floors positive decimals", () => {
    assert.equal(parseCalendarWeekOffset("3.9"), 3);
  });

  test("treats negative and non-finite values as 0", () => {
    assert.equal(parseCalendarWeekOffset("-1"), 0);
    assert.equal(parseCalendarWeekOffset("Infinity"), 0);
    assert.equal(parseCalendarWeekOffset("NaN"), 0);
  });

  test("caps at MAX_CALENDAR_WEEK_OFFSET", () => {
    assert.equal(parseCalendarWeekOffset(String(MAX_CALENDAR_WEEK_OFFSET + 1)), MAX_CALENDAR_WEEK_OFFSET);
    assert.equal(parseCalendarWeekOffset("9007199254740991"), MAX_CALENDAR_WEEK_OFFSET);
  });

  test("getCalendarWeekRange accepts max offset without throwing", () => {
    const now = new Date("2026-05-12T20:00:00.000Z");
    const w = parseCalendarWeekOffset(String(MAX_CALENDAR_WEEK_OFFSET));
    assert.doesNotThrow(() => getCalendarWeekRange("America/Chicago", w, now));
  });
});

// ---------------------------------------------------------------------------
// Week range calculation
// ---------------------------------------------------------------------------

describe("getCalendarWeekRange", () => {
  test("returns Sunday-to-Saturday range for current week in America/Chicago", () => {
    // 2026-05-12 is a Tuesday
    const now = new Date("2026-05-12T20:00:00.000Z"); // 3 PM CDT
    const { weekStart, weekEnd, exclusiveWeekEnd } = getCalendarWeekRange("America/Chicago", 0, now);

    // Sunday May 10 00:00:00 CDT = May 10 05:00:00 UTC
    assert.equal(weekStart.toISOString(), "2026-05-10T05:00:00.000Z");

    // Last instant before the following Sunday (Saturday 23:59:59.999 CDT)
    assert.equal(weekEnd.toISOString(), "2026-05-17T04:59:59.999Z");
    assert.equal(exclusiveWeekEnd.toISOString(), "2026-05-17T05:00:00.000Z");
  });

  test("returns next week when weekOffset is 1", () => {
    const now = new Date("2026-05-12T20:00:00.000Z");
    const { weekStart, weekEnd, exclusiveWeekEnd } = getCalendarWeekRange("America/Chicago", 1, now);

    // Next Sunday May 17 00:00:00 CDT = May 17 05:00:00 UTC
    assert.equal(weekStart.toISOString(), "2026-05-17T05:00:00.000Z");

    assert.equal(weekEnd.toISOString(), "2026-05-24T04:59:59.999Z");
    assert.equal(exclusiveWeekEnd.toISOString(), "2026-05-24T05:00:00.000Z");
  });

  test("handles UTC timezone", () => {
    const now = new Date("2026-05-12T20:00:00.000Z");
    const { weekStart, weekEnd, exclusiveWeekEnd } = getCalendarWeekRange("UTC", 0, now);

    // Sunday May 10 00:00:00 UTC
    assert.equal(weekStart.toISOString(), "2026-05-10T00:00:00.000Z");
    assert.equal(weekEnd.toISOString(), "2026-05-16T23:59:59.999Z");
    assert.equal(exclusiveWeekEnd.toISOString(), "2026-05-17T00:00:00.000Z");
  });

  test("handles timezone where day differs from UTC", () => {
    // 2026-05-11 01:00 UTC = 2026-05-11 10:00 Asia/Tokyo (Monday)
    // Week containing Monday May 11 in Tokyo starts Sunday May 10
    const now = new Date("2026-05-11T01:00:00.000Z");
    const { weekStart } = getCalendarWeekRange("Asia/Tokyo", 0, now);

    // Sunday May 10 00:00:00 JST = May 9 15:00:00 UTC
    assert.equal(weekStart.toISOString(), "2026-05-09T15:00:00.000Z");
  });

  test("exclusiveWeekEnd includes late Saturday sub-second times in workspace timezone", () => {
    const now = new Date("2026-05-12T20:00:00.000Z");
    const { weekStart, weekEnd, exclusiveWeekEnd } = getCalendarWeekRange("America/Chicago", 0, now);

    // Saturday May 16 23:59:59.750 CDT — still the same calendar week
    const lateSaturday = new Date("2026-05-17T04:59:59.750Z");

    assert.ok(lateSaturday.getTime() >= weekStart.getTime());
    assert.ok(lateSaturday.getTime() < exclusiveWeekEnd.getTime());
    assert.ok(lateSaturday.getTime() <= weekEnd.getTime());

    // Old inclusive upper bound at .000Z would incorrectly exclude this instant.
    assert.ok(lateSaturday.getTime() > new Date("2026-05-17T04:59:59.000Z").getTime());
  });
});

describe("calendar week column dates", () => {
  test("steps week columns by workspace wall dates (America/Santiago)", () => {
    // America/Santiago in 2025 can have local days that are not 24h in UTC; naive +86_400_000
    // misaligns column keys from publication date keys.
    const tz = "America/Santiago";
    const now = new Date("2025-09-07T15:30:00.000Z");
    const { weekStart, weekEnd } = getCalendarWeekRange(tz, 0, now);

    const result = groupCalendarPublications({
      rows: [],
      mediaRows: [],
      workspaceTimezone: tz,
      weekStart,
      weekEnd,
    });

    assert.deepEqual(
      result.days.map((day) => day.date),
      ["2025-09-06", "2025-09-07", "2025-09-08", "2025-09-09", "2025-09-10", "2025-09-11", "2025-09-12"],
    );
  });
});

// ---------------------------------------------------------------------------
// Workspace scoping and scheduled-only filtering
// ---------------------------------------------------------------------------

describe("groupCalendarPublications", () => {
  const weekStart = new Date("2026-05-10T05:00:00.000Z");
  const weekEnd = new Date("2026-05-17T04:59:59.999Z");
  const tz = "America/Chicago";

  test("returns empty days when no rows are provided", () => {
    const result = groupCalendarPublications({
      rows: [],
      mediaRows: [],
      workspaceTimezone: tz,
      weekStart,
      weekEnd,
    });

    assert.equal(result.days.length, 7);
    assert.equal(result.timezone, tz);

    for (const day of result.days) {
      assert.equal(day.plannedItems.length, 0);
    }
  });

  test("groups publications by contentItemId and exact scheduledFor time", () => {
    const scheduledFor = new Date("2026-05-12T14:00:00.000Z"); // 9 AM CDT

    const rows: CalendarPublicationRow[] = [
      makeRow({ publicationId: 1, contentItemId: 10, scheduledFor }),
      makeRow({ publicationId: 2, contentItemId: 10, scheduledFor, platform: "linkedin", accountLabel: "LinkedIn Page" }),
    ];

    const result = groupCalendarPublications({
      rows,
      mediaRows: [],
      workspaceTimezone: tz,
      weekStart,
      weekEnd,
    });

    // Find the day with items
    const dayWithItems = result.days.find((d) => d.plannedItems.length > 0);
    assert.ok(dayWithItems);
    assert.equal(dayWithItems.plannedItems.length, 1);

    const item = dayWithItems.plannedItems[0]!;
    assert.equal(item.groupKey, `10:${scheduledFor.toISOString()}`);
    assert.equal(item.publishingHistoryGroupId, null);
    assert.equal(item.destinations.length, 2);
    assert.equal(item.destinations[0]!.platform, "x");
    assert.equal(item.destinations[1]!.platform, "linkedin");
  });

  test("separates groups with same contentItem but different scheduledFor", () => {
    const time1 = new Date("2026-05-12T14:00:00.000Z");
    const time2 = new Date("2026-05-12T16:00:00.000Z");

    const rows: CalendarPublicationRow[] = [
      makeRow({ publicationId: 1, contentItemId: 10, scheduledFor: time1 }),
      makeRow({ publicationId: 2, contentItemId: 10, scheduledFor: time2 }),
    ];

    const result = groupCalendarPublications({
      rows,
      mediaRows: [],
      workspaceTimezone: tz,
      weekStart,
      weekEnd,
    });

    const dayWithItems = result.days.find((d) => d.plannedItems.length > 0);
    assert.ok(dayWithItems);
    assert.equal(dayWithItems.plannedItems.length, 2);
    assert.notEqual(
      dayWithItems.plannedItems[0]!.groupKey,
      dayWithItems.plannedItems[1]!.groupKey,
    );
  });

  test("separates groups with same scheduledFor but different contentItem", () => {
    const scheduledFor = new Date("2026-05-12T14:00:00.000Z");

    const rows: CalendarPublicationRow[] = [
      makeRow({ publicationId: 1, contentItemId: 10, scheduledFor }),
      makeRow({ publicationId: 2, contentItemId: 20, scheduledFor }),
    ];

    const result = groupCalendarPublications({
      rows,
      mediaRows: [],
      workspaceTimezone: tz,
      weekStart,
      weekEnd,
    });

    const dayWithItems = result.days.find((d) => d.plannedItems.length > 0);
    assert.ok(dayWithItems);
    assert.equal(dayWithItems.plannedItems.length, 2);
  });

  test("separates durable scheduling batches that share the same scheduledFor timestamp", () => {
    const scheduledFor = new Date("2026-05-12T14:00:00.000Z");
    const groupA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const groupB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

    const rows: CalendarPublicationRow[] = [
      makeRow({
        publicationId: 1,
        contentItemId: 10,
        scheduledFor,
        publishingHistoryGroupId: groupA,
        platform: "x",
        accountLabel: "X",
      }),
      makeRow({
        publicationId: 2,
        contentItemId: 10,
        scheduledFor,
        publishingHistoryGroupId: groupA,
        platform: "linkedin",
        accountLabel: "LI",
      }),
      makeRow({
        publicationId: 3,
        contentItemId: 10,
        scheduledFor,
        publishingHistoryGroupId: groupB,
        platform: "instagram",
        accountLabel: "IG",
      }),
    ];

    const result = groupCalendarPublications({
      rows,
      mediaRows: [],
      workspaceTimezone: tz,
      weekStart,
      weekEnd,
    });

    const dayWithItems = result.days.find((d) => d.plannedItems.length > 0);
    assert.ok(dayWithItems);
    assert.equal(dayWithItems.plannedItems.length, 2);

    const groupAItem = dayWithItems.plannedItems.find((i) => i.publishingHistoryGroupId === groupA);
    const groupBItem = dayWithItems.plannedItems.find((i) => i.publishingHistoryGroupId === groupB);
    assert.ok(groupAItem);
    assert.ok(groupBItem);
    assert.equal(groupAItem.destinations.length, 2);
    assert.equal(groupBItem.destinations.length, 1);
    assert.equal(groupAItem.groupKey, `pg:${groupA}`);
    assert.equal(groupBItem.groupKey, `pg:${groupB}`);
  });
});

// ---------------------------------------------------------------------------
// Date grouping in workspace timezone
// ---------------------------------------------------------------------------

describe("workspace-time date grouping", () => {
  test("groups publications by workspace-local date", () => {
    // 11 PM CDT on May 12 = May 13 04:00 UTC
    const lateNight = new Date("2026-05-13T04:00:00.000Z");
    // 1 AM CDT on May 13 = May 13 06:00 UTC
    const earlyMorning = new Date("2026-05-13T06:00:00.000Z");

    const weekStart = new Date("2026-05-10T05:00:00.000Z");
    const weekEnd = new Date("2026-05-17T04:59:59.999Z");

    const rows: CalendarPublicationRow[] = [
      makeRow({ publicationId: 1, contentItemId: 10, scheduledFor: lateNight }),
      makeRow({ publicationId: 2, contentItemId: 20, scheduledFor: earlyMorning }),
    ];

    const result = groupCalendarPublications({
      rows,
      mediaRows: [],
      workspaceTimezone: "America/Chicago",
      weekStart,
      weekEnd,
    });

    // lateNight is May 12 in CDT, earlyMorning is May 13 in CDT
    const may12 = result.days.find((d) => d.date === "2026-05-12");
    const may13 = result.days.find((d) => d.date === "2026-05-13");

    assert.ok(may12);
    assert.ok(may13);
    assert.equal(may12.plannedItems.length, 1);
    assert.equal(may13.plannedItems.length, 1);
  });

  test("uses workspace timezone for time labels", () => {
    // 2 PM UTC = 9 AM CDT
    const scheduledFor = new Date("2026-05-12T14:00:00.000Z");
    const weekStart = new Date("2026-05-10T05:00:00.000Z");
    const weekEnd = new Date("2026-05-17T04:59:59.999Z");

    const result = groupCalendarPublications({
      rows: [makeRow({ publicationId: 1, scheduledFor })],
      mediaRows: [],
      workspaceTimezone: "America/Chicago",
      weekStart,
      weekEnd,
    });

    const dayWithItems = result.days.find((d) => d.plannedItems.length > 0)!;
    assert.equal(dayWithItems.plannedItems[0]!.timeLabel, "9:00 AM");
  });

  test("day labels include weekday and date", () => {
    const scheduledFor = new Date("2026-05-12T14:00:00.000Z"); // Tuesday in CDT
    const weekStart = new Date("2026-05-10T05:00:00.000Z");
    const weekEnd = new Date("2026-05-17T04:59:59.999Z");

    const result = groupCalendarPublications({
      rows: [makeRow({ publicationId: 1, scheduledFor })],
      mediaRows: [],
      workspaceTimezone: "America/Chicago",
      weekStart,
      weekEnd,
    });

    const tuesday = result.days.find((d) => d.date === "2026-05-12");
    assert.ok(tuesday);
    assert.match(tuesday.dayLabel, /Tuesday/);
    assert.match(tuesday.dayLabel, /May/);
    assert.match(tuesday.dayLabel, /12/);
  });
});

// ---------------------------------------------------------------------------
// Original-time labels
// ---------------------------------------------------------------------------

describe("original-time labels", () => {
  const weekStart = new Date("2026-05-10T05:00:00.000Z");
  const weekEnd = new Date("2026-05-17T04:59:59.999Z");

  test("no original-time label when all publications match workspace timezone", () => {
    const scheduledFor = new Date("2026-05-12T14:00:00.000Z");

    const result = groupCalendarPublications({
      rows: [
        makeRow({ publicationId: 1, scheduledFor, scheduledTimezone: "America/Chicago" }),
        makeRow({ publicationId: 2, scheduledFor, scheduledTimezone: "America/Chicago", platform: "linkedin", accountLabel: "LI" }),
      ],
      mediaRows: [],
      workspaceTimezone: "America/Chicago",
      weekStart,
      weekEnd,
    });

    const item = result.days.find((d) => d.plannedItems.length > 0)!.plannedItems[0]!;
    assert.equal(item.originalTimeLabel, null);
  });

  test("shows original-time label when scheduled timezone differs from workspace", () => {
    const scheduledFor = new Date("2026-05-12T14:00:00.000Z");

    const result = groupCalendarPublications({
      rows: [
        makeRow({ publicationId: 1, scheduledFor, scheduledTimezone: "America/Los_Angeles" }),
      ],
      mediaRows: [],
      workspaceTimezone: "America/Chicago",
      weekStart,
      weekEnd,
    });

    const item = result.days.find((d) => d.plannedItems.length > 0)!.plannedItems[0]!;
    assert.ok(item.originalTimeLabel);
    // Should contain PDT (Pacific Daylight Time abbreviation)
    assert.match(item.originalTimeLabel, /PDT/);
    // Should contain the time in Pacific timezone (7:00 AM)
    assert.match(item.originalTimeLabel, /7:00 AM/);
  });

  test("shows mixed label when group has different scheduled timezones", () => {
    const scheduledFor = new Date("2026-05-12T14:00:00.000Z");

    const result = groupCalendarPublications({
      rows: [
        makeRow({ publicationId: 1, contentItemId: 10, scheduledFor, scheduledTimezone: "America/Los_Angeles" }),
        makeRow({ publicationId: 2, contentItemId: 10, scheduledFor, scheduledTimezone: "Europe/London", platform: "linkedin", accountLabel: "LI" }),
      ],
      mediaRows: [],
      workspaceTimezone: "America/Chicago",
      weekStart,
      weekEnd,
    });

    const item = result.days.find((d) => d.plannedItems.length > 0)!.plannedItems[0]!;
    assert.equal(item.originalTimeLabel, "Mixed original times");
  });
});

// ---------------------------------------------------------------------------
// Destination data
// ---------------------------------------------------------------------------

describe("destination data", () => {
  const weekStart = new Date("2026-05-10T05:00:00.000Z");
  const weekEnd = new Date("2026-05-17T04:59:59.999Z");

  test("exposes compact destinations with platform and account label", () => {
    const scheduledFor = new Date("2026-05-12T14:00:00.000Z");

    const result = groupCalendarPublications({
      rows: [
        makeRow({ publicationId: 1, contentItemId: 10, scheduledFor, platform: "x", accountLabel: "@handle" }),
        makeRow({ publicationId: 2, contentItemId: 10, scheduledFor, platform: "linkedin", accountLabel: "My Company" }),
        makeRow({ publicationId: 3, contentItemId: 10, scheduledFor, platform: "instagram", accountLabel: "@insta" }),
      ],
      mediaRows: [],
      workspaceTimezone: "America/Chicago",
      weekStart,
      weekEnd,
    });

    const item = result.days.find((d) => d.plannedItems.length > 0)!.plannedItems[0]!;
    assert.equal(item.destinations.length, 3);

    assert.deepEqual(item.destinations[0], {
      publicationId: 1,
      platform: "x",
      accountLabel: "@handle",
    });
    assert.deepEqual(item.destinations[1], {
      publicationId: 2,
      platform: "linkedin",
      accountLabel: "My Company",
    });
    assert.deepEqual(item.destinations[2], {
      publicationId: 3,
      platform: "instagram",
      accountLabel: "@insta",
    });
  });
});

// ---------------------------------------------------------------------------
// Representative media selection
// ---------------------------------------------------------------------------

describe("representative media selection", () => {
  const weekStart = new Date("2026-05-10T05:00:00.000Z");
  const weekEnd = new Date("2026-05-17T04:59:59.999Z");
  const scheduledFor = new Date("2026-05-12T14:00:00.000Z");

  test("selects first publication's first media as representative", () => {
    const rows: CalendarPublicationRow[] = [
      makeRow({ publicationId: 1, contentItemId: 10, scheduledFor }),
      makeRow({ publicationId: 2, contentItemId: 10, scheduledFor, platform: "linkedin", accountLabel: "LI" }),
    ];

    const mediaRows: CalendarMediaRow[] = [
      makeMedia({ publicationId: 1, mediaId: 100, sortOrder: 0, storageKey: "uploads/first.jpg" }),
      makeMedia({ publicationId: 1, mediaId: 101, sortOrder: 1, storageKey: "uploads/second.jpg" }),
      makeMedia({ publicationId: 2, mediaId: 200, sortOrder: 0, storageKey: "uploads/other.jpg" }),
    ];

    const result = groupCalendarPublications({
      rows,
      mediaRows,
      workspaceTimezone: "America/Chicago",
      weekStart,
      weekEnd,
    });

    const item = result.days.find((d) => d.plannedItems.length > 0)!.plannedItems[0]!;
    assert.deepEqual(item.representativeMedia, {
      id: 100,
      kind: "image",
      storageKey: "uploads/first.jpg",
    });
  });

  test("falls back to second publication when first has no media", () => {
    const rows: CalendarPublicationRow[] = [
      makeRow({ publicationId: 1, contentItemId: 10, scheduledFor }),
      makeRow({ publicationId: 2, contentItemId: 10, scheduledFor, platform: "linkedin", accountLabel: "LI" }),
    ];

    const mediaRows: CalendarMediaRow[] = [
      makeMedia({ publicationId: 2, mediaId: 200, sortOrder: 0, storageKey: "uploads/fallback.jpg" }),
    ];

    const result = groupCalendarPublications({
      rows,
      mediaRows,
      workspaceTimezone: "America/Chicago",
      weekStart,
      weekEnd,
    });

    const item = result.days.find((d) => d.plannedItems.length > 0)!.plannedItems[0]!;
    assert.deepEqual(item.representativeMedia, {
      id: 200,
      kind: "image",
      storageKey: "uploads/fallback.jpg",
    });
  });

  test("returns null when no publications have media", () => {
    const rows: CalendarPublicationRow[] = [
      makeRow({ publicationId: 1, contentItemId: 10, scheduledFor }),
    ];

    const result = groupCalendarPublications({
      rows,
      mediaRows: [],
      workspaceTimezone: "America/Chicago",
      weekStart,
      weekEnd,
    });

    const item = result.days.find((d) => d.plannedItems.length > 0)!.plannedItems[0]!;
    assert.equal(item.representativeMedia, null);
  });

  test("uses sortOrder=0 media item as representative", () => {
    const rows: CalendarPublicationRow[] = [
      makeRow({ publicationId: 1, contentItemId: 10, scheduledFor }),
    ];

    const mediaRows: CalendarMediaRow[] = [
      makeMedia({ publicationId: 1, mediaId: 102, sortOrder: 1, kind: "video", storageKey: "uploads/video.mp4" }),
      makeMedia({ publicationId: 1, mediaId: 101, sortOrder: 0, kind: "image", storageKey: "uploads/thumb.jpg" }),
    ];

    const result = groupCalendarPublications({
      rows,
      mediaRows,
      workspaceTimezone: "America/Chicago",
      weekStart,
      weekEnd,
    });

    const item = result.days.find((d) => d.plannedItems.length > 0)!.plannedItems[0]!;
    // sortOrder=0 should be picked (the grouping function sorts by sortOrder)
    assert.deepEqual(item.representativeMedia, {
      id: 101,
      kind: "image",
      storageKey: "uploads/thumb.jpg",
    });
  });
});

// ---------------------------------------------------------------------------
// Body preview
// ---------------------------------------------------------------------------

describe("body preview", () => {
  const weekStart = new Date("2026-05-10T05:00:00.000Z");
  const weekEnd = new Date("2026-05-17T04:59:59.999Z");

  test("uses first publication bodySnapshot as preview", () => {
    const scheduledFor = new Date("2026-05-12T14:00:00.000Z");

    const result = groupCalendarPublications({
      rows: [
        makeRow({ publicationId: 1, contentItemId: 10, scheduledFor, bodySnapshot: "First body" }),
        makeRow({ publicationId: 2, contentItemId: 10, scheduledFor, bodySnapshot: "Second body", platform: "linkedin", accountLabel: "LI" }),
      ],
      mediaRows: [],
      workspaceTimezone: "America/Chicago",
      weekStart,
      weekEnd,
    });

    const item = result.days.find((d) => d.plannedItems.length > 0)!.plannedItems[0]!;
    assert.equal(item.bodyPreview, "First body");
  });
});
