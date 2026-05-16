import assert from "node:assert/strict";
import test from "node:test";

import {
  buildAbsoluteAppUrl,
  getMailDeliveryMode,
  sendWorkspaceInvitationEmail,
} from "./mailer";

const ORIGINAL_ENV = {
  APP_URL: process.env.APP_URL,
  RESEND_API_KEY: process.env.RESEND_API_KEY,
  EMAIL_FROM: process.env.EMAIL_FROM,
};

const ORIGINAL_FETCH = globalThis.fetch;
const ORIGINAL_CONSOLE_ERROR = console.error;

test.afterEach(() => {
  process.env.APP_URL = ORIGINAL_ENV.APP_URL;
  process.env.RESEND_API_KEY = ORIGINAL_ENV.RESEND_API_KEY;
  process.env.EMAIL_FROM = ORIGINAL_ENV.EMAIL_FROM;
  globalThis.fetch = ORIGINAL_FETCH;
  console.error = ORIGINAL_CONSOLE_ERROR;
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

test("resend provider errors return failed delivery with manual invite link", async () => {
  process.env.APP_URL = "https://cmdsocial.test";
  process.env.RESEND_API_KEY = "re_test_123";
  process.env.EMAIL_FROM = "CMD Social <hello@example.com>";
  console.error = () => {};

  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        name: "validation_error",
        message: "The `from` domain is not verified.",
        statusCode: 422,
      }),
      {
        status: 422,
        headers: {
          "content-type": "application/json",
        },
      },
    );

  const delivery = await sendWorkspaceInvitationEmail({
    invitedEmail: "teammate@example.com",
    workspaceName: "Acme",
    inviterName: "Oluwatosin",
    role: "member",
    invitePath: "/invite/token-123",
    expiresAt: new Date("2026-06-01T12:00:00.000Z"),
  });

  assert.equal(delivery.mode, "resend");
  assert.equal(delivery.delivered, false);
  assert.equal(delivery.inviteUrl, "https://cmdsocial.test/invite/token-123");
});
