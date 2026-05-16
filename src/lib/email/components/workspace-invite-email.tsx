import { Button, Heading, Text } from "react-email";
import { EmailLayout } from "./email-layout";

export type WorkspaceInviteEmailProps = {
  inviterName: string;
  workspaceName: string;
  roleLabel: string;
  inviteUrl: string;
  expiryLabel: string;
};

export function WorkspaceInviteEmail({
  inviterName,
  workspaceName,
  roleLabel,
  inviteUrl,
  expiryLabel,
}: WorkspaceInviteEmailProps) {
  return (
    <EmailLayout preview={`${inviterName} invited you to join ${workspaceName} on CMD Social`}>
      <Heading as="h2" style={heading}>
        You were invited to join {workspaceName}
      </Heading>
      <Text style={paragraph}>
        <strong>{inviterName}</strong> invited you to join the{" "}
        <strong>{workspaceName}</strong> workspace on CMD Social as a{" "}
        <strong>{roleLabel}</strong>.
      </Text>
      <Button href={inviteUrl} style={button}>
        Accept invitation
      </Button>
      <Text style={paragraph}>
        This invitation expires on <strong>{expiryLabel}</strong>.
      </Text>
      <Text style={paragraph}>
        If you do not have a CMD Social account yet, sign up with the same
        email address that received this invite and then accept it.
      </Text>
      <Text style={fallbackLink}>
        If the button above does not work, copy and paste this link into your
        browser:{" "}
        {inviteUrl}
      </Text>
    </EmailLayout>
  );
}

const heading: React.CSSProperties = {
  fontSize: "20px",
  fontWeight: 600,
  color: "#0f172a",
  margin: "0 0 16px",
};

const paragraph: React.CSSProperties = {
  fontSize: "15px",
  lineHeight: "1.6",
  color: "#0f172a",
  margin: "0 0 16px",
};

const button: React.CSSProperties = {
  display: "inline-block",
  backgroundColor: "#0f766e",
  color: "#ffffff",
  fontSize: "15px",
  fontWeight: 600,
  padding: "10px 20px",
  borderRadius: "999px",
  textDecoration: "none",
  textAlign: "center" as const,
  margin: "8px 0 24px",
};

const fallbackLink: React.CSSProperties = {
  fontSize: "13px",
  lineHeight: "1.5",
  color: "#71717a",
  margin: "0",
  wordBreak: "break-all",
};
