import assert from "node:assert/strict";
import test from "node:test";

import { sendWorkspaceInvitationEmail } from "./mailer";

const ORIGINAL_ENV = {
  RESEND_API_KEY: process.env.RESEND_API_KEY,
  EMAIL_FROM: process.env.EMAIL_FROM,
};

const ORIGINAL_FETCH = globalThis.fetch;

test.afterEach(() => {
  process.env.RESEND_API_KEY = ORIGINAL_ENV.RESEND_API_KEY;
  process.env.EMAIL_FROM = ORIGINAL_ENV.EMAIL_FROM;
  globalThis.fetch = ORIGINAL_FETCH;
});

test("sendWorkspaceInvitationEmail throws when the Resend API returns an error body", async () => {
  process.env.RESEND_API_KEY = "re_test_mock";
  process.env.EMAIL_FROM = "CMD Social <onboarding@resend.dev>";

  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        message: "The mailing domain is not verified.",
        name: "validation_error",
      }),
      { status: 422, headers: { "Content-Type": "application/json" } },
    );

  await assert.rejects(
    () =>
      sendWorkspaceInvitationEmail({
        invitedEmail: "invitee@example.com",
        workspaceName: "Test Workspace",
        inviterName: "Alex",
        role: "member",
        invitePath: "/invite/abc",
        expiresAt: new Date("2026-06-01T12:00:00.000Z"),
      }),
    (err: unknown) =>
      err instanceof Error && err.message.includes("mailing domain is not verified"),
  );
});
