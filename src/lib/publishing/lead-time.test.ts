import assert from "node:assert/strict";
import test from "node:test";

import { getInitialPublicationAttemptAt } from "./lead-time";

test("does not start image-only publications before the requested publish time", () => {
  const scheduledFor = new Date("2026-04-09T19:00:00.000Z");

  assert.equal(
    getInitialPublicationAttemptAt({
      scheduledFor,
      mediaKinds: ["image", "image"],
    }),
    null,
  );
});

test("does not start video publications before the requested publish time", () => {
  const scheduledFor = new Date("2026-04-09T19:00:00.000Z");

  assert.equal(
    getInitialPublicationAttemptAt({
      scheduledFor,
      mediaKinds: ["video", "image"],
    }),
    null,
  );
});
