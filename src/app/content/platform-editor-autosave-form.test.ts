import assert from "node:assert/strict";
import test from "node:test";

import {
  buildScheduleAllOverridesStorageKey,
  normalizeScheduleAllOverrides,
  resolveScheduleAllIncludedPlatforms,
} from "./[id]/platform-editor-autosave-form";

const BASE_ROWS = [
  {
    platform: "x" as const,
    label: "X",
    defaultIncluded: true,
    badgeLabel: "Live editor",
    badgeTone: "success",
    summary: "Uses the active editor state.",
    preflightStatus: "pass" as const,
    preflightChecks: [],
  },
  {
    platform: "linkedin" as const,
    label: "LinkedIn",
    defaultIncluded: true,
    badgeLabel: "Ready",
    badgeTone: "success",
    summary: "Uses the saved custom version.",
    preflightStatus: "pass" as const,
    preflightChecks: [],
  },
];

test("unchecked platforms stay excluded after later rows are rebuilt from defaults", () => {
  const initialOverrides = normalizeScheduleAllOverrides(BASE_ROWS, {
    linkedin: false,
  });

  assert.deepEqual(resolveScheduleAllIncludedPlatforms(BASE_ROWS, initialOverrides), ["x"]);

  const rebuiltRows = [
    ...BASE_ROWS,
    {
      platform: "threads" as const,
      label: "Threads",
      defaultIncluded: true,
      badgeLabel: "Ready",
      badgeTone: "success",
      summary: "Uses the saved custom version.",
      preflightStatus: "pass" as const,
      preflightChecks: [],
    },
  ];

  assert.deepEqual(resolveScheduleAllIncludedPlatforms(rebuiltRows, initialOverrides), [
    "x",
    "threads",
  ]);
});

test("overrides that match defaults or point at removed platforms are dropped", () => {
  assert.deepEqual(
    normalizeScheduleAllOverrides(BASE_ROWS, {
      x: true,
      linkedin: false,
      threads: false,
    }),
    {
      linkedin: false,
    },
  );
});

test("schedule all overrides are stored per content item", () => {
  assert.equal(buildScheduleAllOverridesStorageKey(42), "content:42:schedule-all-overrides");
});
