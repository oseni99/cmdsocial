import assert from "node:assert/strict";
import test from "node:test";

import { getStaticSchedulingPlatformPolicyFailure } from "./scheduling-platform-policies";

test("allows non-X platforms to schedule multiple connected accounts", () => {
  const failure = getStaticSchedulingPlatformPolicyFailure({
    platform: "linkedin",
    connectedAccountIds: [1, 2],
  });

  assert.equal(failure, null);
});

test("allows one X connected account", () => {
  const failure = getStaticSchedulingPlatformPolicyFailure({
    platform: "x",
    connectedAccountIds: [1],
  });

  assert.equal(failure, null);
});

test("blocks one X version from scheduling to multiple X connected accounts", () => {
  const failure = getStaticSchedulingPlatformPolicyFailure({
    platform: "x",
    connectedAccountIds: [1, 2],
  });

  assert.deepEqual(failure, {
    code: "x_single_account_required",
    platform: "x",
  });
});
