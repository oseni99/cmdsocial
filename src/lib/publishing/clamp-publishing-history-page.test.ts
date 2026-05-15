import assert from "node:assert/strict";
import test from "node:test";

import {
  clampPublishingHistoryPage,
  PUBLISHING_HISTORY_PAGE_SIZE,
} from "./queries";

test("clampPublishingHistoryPage snaps out-of-range page to last page", () => {
  assert.deepEqual(
    clampPublishingHistoryPage({
      requestedPage: 5,
      tabTotalCount: 75,
      pageSize: 50,
    }),
    { page: 2, totalPages: 2 },
  );
});

test("clampPublishingHistoryPage maps stale high page to page 1 for a small tab", () => {
  assert.deepEqual(
    clampPublishingHistoryPage({
      requestedPage: 10,
      tabTotalCount: 3,
      pageSize: PUBLISHING_HISTORY_PAGE_SIZE,
    }),
    { page: 1, totalPages: 1 },
  );
});

test("clampPublishingHistoryPage treats empty tab as one page", () => {
  assert.deepEqual(
    clampPublishingHistoryPage({
      requestedPage: 3,
      tabTotalCount: 0,
      pageSize: 50,
    }),
    { page: 1, totalPages: 1 },
  );
});
