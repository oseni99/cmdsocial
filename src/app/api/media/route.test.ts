import assert from "node:assert/strict";
import test from "node:test";

import { AUTHENTICATED_MEDIA_CACHE_CONTROL } from "./[id]/route";

test("authenticated media previews use private browser caching", () => {
  assert.equal(AUTHENTICATED_MEDIA_CACHE_CONTROL, "private, max-age=86400");
  assert.doesNotMatch(AUTHENTICATED_MEDIA_CACHE_CONTROL, /\bimmutable\b/);
  assert.doesNotMatch(AUTHENTICATED_MEDIA_CACHE_CONTROL, /\bno-store\b/);
});
