import assert from "node:assert/strict";
import test from "node:test";

import { getRedirectError } from "next/dist/client/components/redirect";

import { getActionErrorMessage, rethrowRedirectError } from "./action-redirects";

test("rethrowRedirectError rethrows Next redirect errors", () => {
  const redirectError = getRedirectError("/content/1?feedback=success", "push");

  assert.throws(
    () => rethrowRedirectError(redirectError),
    (error) => error === redirectError,
  );
});

test("rethrowRedirectError ignores non-redirect errors", () => {
  assert.doesNotThrow(() => rethrowRedirectError(new Error("ordinary failure")));
});

test("getActionErrorMessage rethrows redirect errors instead of swallowing them", () => {
  const redirectError = getRedirectError("/content/1?feedback=success", "push");

  assert.throws(
    () => getActionErrorMessage(redirectError, "fallback"),
    (error) => error === redirectError,
  );
});

test("getActionErrorMessage prefers the original error message", () => {
  assert.equal(
    getActionErrorMessage(new Error("specific failure"), "fallback"),
    "specific failure",
  );
});

test("getActionErrorMessage falls back when the error is not an Error", () => {
  assert.equal(getActionErrorMessage("not-an-error", "fallback"), "fallback");
});
