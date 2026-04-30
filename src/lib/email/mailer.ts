import nodemailer from "nodemailer";
import { getWorkspaceRoleLabel, type WorkspaceRole } from "@/lib/workspaces/settings";

const DEFAULT_APP_URL = "http://127.0.0.1:3000";

type MailDeliveryMode = "smtp" | "log";

type WorkspaceInviteEmailParams = {
  invitedEmail: string;
  workspaceName: string;
  inviterName: string;
  role: WorkspaceRole;
  invitePath: string;
  expiresAt: Date;
};

type AuthMagicLinkEmailParams = {
  email: string;
  signInPath: string;
  expiresAt: Date;
};

function getConfiguredAppUrl() {
  return process.env.APP_URL?.trim() || DEFAULT_APP_URL;
}

export function getMailDeliveryMode() {
  const host = process.env.SMTP_HOST?.trim();
  const port = process.env.SMTP_PORT?.trim();
  const from = process.env.SMTP_FROM?.trim();

  if (host && port && from) {
    return "smtp" satisfies MailDeliveryMode;
  }

  return "log" satisfies MailDeliveryMode;
}

export function buildAbsoluteAppUrl(path: string) {
  return new URL(path, getConfiguredAppUrl()).toString();
}

function getInviteExpiryLabel(expiresAt: Date) {
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(expiresAt);
}

function buildAuthMagicLinkEmailText(params: AuthMagicLinkEmailParams & {
  signInUrl: string;
}) {
  return [
    "Use this secure sign-in link to open CMD Social.",
    "",
    `Sign in: ${params.signInUrl}`,
    "",
    `This link expires on ${getInviteExpiryLabel(params.expiresAt)}.`,
    "",
    "If you did not request this link, you can ignore this email.",
  ].join("\n");
}

function buildAuthMagicLinkEmailHtml(params: AuthMagicLinkEmailParams & {
  signInUrl: string;
}) {
  const expiry = getInviteExpiryLabel(params.expiresAt);

  return `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #0f172a;">
      <h2 style="margin-bottom: 12px;">Your CMD Social sign-in link</h2>
      <p>Use the button below to sign in to CMD Social.</p>
      <p>
        <a href="${params.signInUrl}" style="display: inline-block; background: #0f766e; color: white; padding: 10px 16px; border-radius: 999px; text-decoration: none;">
          Sign in to CMD Social
        </a>
      </p>
      <p>This link expires on <strong>${expiry}</strong>.</p>
      <p style="color: #475569;">If the button above does not work, copy and paste this link into your browser:<br />${params.signInUrl}</p>
      <p>If you did not request this link, you can ignore this email.</p>
    </div>
  `;
}

function buildWorkspaceInviteEmailText(params: WorkspaceInviteEmailParams & {
  inviteUrl: string;
}) {
  return [
    `${params.inviterName} invited you to join the ${params.workspaceName} workspace on CMD Social as a ${getWorkspaceRoleLabel(params.role)}.`,
    "",
    `Accept your invite: ${params.inviteUrl}`,
    "",
    `This invitation expires on ${getInviteExpiryLabel(params.expiresAt)}.`,
    "",
    "If you do not have a CMD Social account yet, sign up with the same email address that received this invite and then accept it.",
  ].join("\n");
}

function buildWorkspaceInviteEmailHtml(params: WorkspaceInviteEmailParams & {
  inviteUrl: string;
}) {
  const expiry = getInviteExpiryLabel(params.expiresAt);
  const roleLabel = getWorkspaceRoleLabel(params.role);

  return `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #0f172a;">
      <h2 style="margin-bottom: 12px;">You were invited to join ${params.workspaceName}</h2>
      <p><strong>${params.inviterName}</strong> invited you to join the <strong>${params.workspaceName}</strong> workspace on CMD Social as a <strong>${roleLabel}</strong>.</p>
      <p>
        <a href="${params.inviteUrl}" style="display: inline-block; background: #0f766e; color: white; padding: 10px 16px; border-radius: 999px; text-decoration: none;">
          Accept invitation
        </a>
      </p>
      <p>This invitation expires on <strong>${expiry}</strong>.</p>
      <p>If you do not have a CMD Social account yet, sign up with the same email address that received this invite and then accept it.</p>
      <p style="color: #475569;">If the button above does not work, copy and paste this link into your browser:<br />${params.inviteUrl}</p>
    </div>
  `;
}

export async function sendWorkspaceInvitationEmail(params: WorkspaceInviteEmailParams) {
  const inviteUrl = buildAbsoluteAppUrl(params.invitePath);
  const mode = getMailDeliveryMode();

  if (mode === "log") {
    console.info("[workspace-invite-email]", {
      invitedEmail: params.invitedEmail,
      workspaceName: params.workspaceName,
      inviterName: params.inviterName,
      role: params.role,
      inviteUrl,
      expiresAt: params.expiresAt.toISOString(),
    });

    return {
      mode,
      inviteUrl,
      delivered: false,
    } as const;
  }

  const host = process.env.SMTP_HOST!.trim();
  const port = Number(process.env.SMTP_PORT!.trim());
  const secure = process.env.SMTP_SECURE?.trim() === "true";
  const from = process.env.SMTP_FROM!.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: user ? { user, pass: pass ?? "" } : undefined,
  });

  await transporter.sendMail({
    from,
    to: params.invitedEmail,
    subject: `${params.inviterName} invited you to join ${params.workspaceName} on CMD Social`,
    text: buildWorkspaceInviteEmailText({
      ...params,
      inviteUrl,
    }),
    html: buildWorkspaceInviteEmailHtml({
      ...params,
      inviteUrl,
    }),
  });

  return {
    mode,
    inviteUrl,
    delivered: true,
  } as const;
}

export async function sendAuthMagicLinkEmail(params: AuthMagicLinkEmailParams) {
  const signInUrl = buildAbsoluteAppUrl(params.signInPath);
  const mode = getMailDeliveryMode();

  if (mode === "log") {
    console.info("[auth-magic-link-email]", {
      email: params.email,
      signInUrl,
      expiresAt: params.expiresAt.toISOString(),
    });

    return {
      mode,
      signInUrl,
      delivered: false,
    } as const;
  }

  const host = process.env.SMTP_HOST!.trim();
  const port = Number(process.env.SMTP_PORT!.trim());
  const secure = process.env.SMTP_SECURE?.trim() === "true";
  const from = process.env.SMTP_FROM!.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: user ? { user, pass: pass ?? "" } : undefined,
  });

  await transporter.sendMail({
    from,
    to: params.email,
    subject: "Your CMD Social sign-in link",
    text: buildAuthMagicLinkEmailText({
      ...params,
      signInUrl,
    }),
    html: buildAuthMagicLinkEmailHtml({
      ...params,
      signInUrl,
    }),
  });

  return {
    mode,
    signInUrl,
    delivered: true,
  } as const;
}
