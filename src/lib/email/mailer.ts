import { Resend } from "resend";
import { render } from "react-email";
import { getWorkspaceRoleLabel, type WorkspaceRole } from "@/lib/workspaces/settings";
import { WorkspaceInviteEmail } from "./components/workspace-invite-email";

const DEFAULT_APP_URL = "http://127.0.0.1:3000";

type MailDeliveryMode = "resend" | "log";

type WorkspaceInviteEmailParams = {
  invitedEmail: string;
  workspaceName: string;
  inviterName: string;
  role: WorkspaceRole;
  invitePath: string;
  expiresAt: Date;
};

function getConfiguredAppUrl() {
  return process.env.APP_URL?.trim() || DEFAULT_APP_URL;
}

export function getMailDeliveryMode(): MailDeliveryMode {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();

  if (apiKey && from) {
    return "resend";
  }

  return "log";
}

export function buildAbsoluteAppUrl(path: string) {
  return new URL(path, getConfiguredAppUrl()).toString();
}

function formatExpiryLabel(expiresAt: Date) {
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(expiresAt);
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

  const resend = new Resend(process.env.RESEND_API_KEY!.trim());
  const from = process.env.EMAIL_FROM!.trim();

  const roleLabel = getWorkspaceRoleLabel(params.role);
  const expiryLabel = formatExpiryLabel(params.expiresAt);

  const emailComponent = WorkspaceInviteEmail({
    inviterName: params.inviterName,
    workspaceName: params.workspaceName,
    roleLabel,
    inviteUrl,
    expiryLabel,
  });

  const text = await render(emailComponent, { plainText: true });

  const sendResult = await resend.emails.send({
    from,
    to: params.invitedEmail,
    subject: `${params.inviterName} invited you to join ${params.workspaceName} on CMD Social`,
    react: emailComponent,
    text,
  });

  if (sendResult.error) {
    console.error("[workspace-invite-email-send-failed]", {
      invitedEmail: params.invitedEmail,
      workspaceName: params.workspaceName,
      error: sendResult.error,
    });

    return {
      mode,
      inviteUrl,
      delivered: false,
    } as const;
  }

  return {
    mode,
    inviteUrl,
    delivered: true,
  } as const;
}
