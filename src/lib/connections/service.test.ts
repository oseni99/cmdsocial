import assert from "node:assert/strict";
import test from "node:test";

import {
  buildConnectedAccountLabelCandidate,
  normalizeConnectedAccountStorageText,
  normalizeProviderAuthorizationStorageId,
  normalizeProviderAuthorizationStorageText,
} from "@/lib/connections/service";

test("connected account storage text is trimmed, nullable, and clamped to 255 characters", () => {
  assert.equal(normalizeConnectedAccountStorageText(""), null);
  assert.equal(normalizeConnectedAccountStorageText("   "), null);
  assert.equal(normalizeConnectedAccountStorageText("  @creator  "), "@creator");
  assert.equal(normalizeConnectedAccountStorageText("a".repeat(255)), "a".repeat(255));
  assert.equal(normalizeConnectedAccountStorageText("a".repeat(260)), "a".repeat(255));
});

test("connected account label candidates preserve room for duplicate suffixes", () => {
  assert.equal(buildConnectedAccountLabelCandidate("  Creator Label  "), "Creator Label");
  assert.equal(
    buildConnectedAccountLabelCandidate("a".repeat(255), 2),
    `${"a".repeat(253)}_2`,
  );
  assert.equal(
    buildConnectedAccountLabelCandidate("a".repeat(255), 999),
    `${"a".repeat(251)}_999`,
  );
});

test("provider authorization storage text is trimmed, nullable, and clamped to 255 characters", () => {
  assert.equal(normalizeProviderAuthorizationStorageText(""), null);
  assert.equal(normalizeProviderAuthorizationStorageText("   "), null);
  assert.equal(normalizeProviderAuthorizationStorageText("  Creator Name  "), "Creator Name");
  assert.equal(normalizeProviderAuthorizationStorageText("a".repeat(255)), "a".repeat(255));
  assert.equal(normalizeProviderAuthorizationStorageText("a".repeat(260)), "a".repeat(255));
});

test("provider authorization ids are clamped into a safe persisted value", () => {
  assert.equal(normalizeProviderAuthorizationStorageId("  provider-user-123  "), "provider-user-123");
  assert.equal(normalizeProviderAuthorizationStorageId("a".repeat(260)), "a".repeat(255));
});
