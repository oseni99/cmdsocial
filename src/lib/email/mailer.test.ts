import assert from "node:assert/strict";
import test from "node:test";

import { buildAbsoluteAppUrl, getMailDeliveryMode } from "./mailer";

const ORIGINAL_ENV = {
  APP_URL: process.env.APP_URL,
  SMTP_HOST: process.env.SMTP_HOST,
  SMTP_PORT: process.env.SMTP_PORT,
  SMTP_FROM: process.env.SMTP_FROM,
};

test.afterEach(() => {
  process.env.APP_URL = ORIGINAL_ENV.APP_URL;
  process.env.SMTP_HOST = ORIGINAL_ENV.SMTP_HOST;
  process.env.SMTP_PORT = ORIGINAL_ENV.SMTP_PORT;
  process.env.SMTP_FROM = ORIGINAL_ENV.SMTP_FROM;
});

test("mailer falls back to log mode when smtp env is missing", () => {
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_PORT;
  delete process.env.SMTP_FROM;

  assert.equal(getMailDeliveryMode(), "log");
});

test("mailer uses smtp mode when required env is present", () => {
  process.env.SMTP_HOST = "smtp.example.com";
  process.env.SMTP_PORT = "587";
  process.env.SMTP_FROM = "CMD Social <hello@example.com>";

  assert.equal(getMailDeliveryMode(), "smtp");
});

test("buildAbsoluteAppUrl uses APP_URL when provided", () => {
  process.env.APP_URL = "https://cmdsocial.test";

  assert.equal(
    buildAbsoluteAppUrl("/invite/token-123"),
    "https://cmdsocial.test/invite/token-123",
  );
});
