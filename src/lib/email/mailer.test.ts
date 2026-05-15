import assert from "node:assert/strict";
import test from "node:test";

import { buildAbsoluteAppUrl, getMailDeliveryMode } from "./mailer";

const ORIGINAL_ENV = {
  APP_URL: process.env.APP_URL,
  RESEND_API_KEY: process.env.RESEND_API_KEY,
  EMAIL_FROM: process.env.EMAIL_FROM,
};

test.afterEach(() => {
  process.env.APP_URL = ORIGINAL_ENV.APP_URL;
  process.env.RESEND_API_KEY = ORIGINAL_ENV.RESEND_API_KEY;
  process.env.EMAIL_FROM = ORIGINAL_ENV.EMAIL_FROM;
});

test("mailer falls back to log mode when resend env is missing", () => {
  delete process.env.RESEND_API_KEY;
  delete process.env.EMAIL_FROM;

  assert.equal(getMailDeliveryMode(), "log");
});

test("mailer uses resend mode when required env is present", () => {
  process.env.RESEND_API_KEY = "re_test_123";
  process.env.EMAIL_FROM = "CMD Social <hello@example.com>";

  assert.equal(getMailDeliveryMode(), "resend");
});

test("buildAbsoluteAppUrl uses APP_URL when provided", () => {
  process.env.APP_URL = "https://cmdsocial.test";

  assert.equal(
    buildAbsoluteAppUrl("/invite/token-123"),
    "https://cmdsocial.test/invite/token-123",
  );
});
