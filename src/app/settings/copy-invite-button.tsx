"use client";

import { useState, useTransition } from "react";

type PendingInviteActionsProps = {
  invitationId: number;
};

type InlineStatusTone = "success" | "error";

export function PendingInviteActions({ invitationId }: PendingInviteActionsProps) {
  const [isPending, startTransition] = useTransition();
  const [status, setStatus] = useState<{
    tone: InlineStatusTone;
    message: string;
  } | null>(null);

  async function runAction(params: {
    path: string;
    successMessage: string;
    pendingMessage: string;
    expectInviteLink?: boolean;
  }) {
    setStatus(null);

    try {
      const response = await fetch(params.path, {
        method: "POST",
      });
      const payload = (await response.json().catch(() => null)) as
        | { inviteLink?: string; message?: string; error?: string }
        | null;

      if (!response.ok) {
        throw new Error(payload?.error ?? "That invite action could not be completed.");
      }

      if (params.expectInviteLink) {
        if (!payload?.inviteLink) {
          throw new Error("We could not generate a fresh invite link.");
        }

        await navigator.clipboard.writeText(payload.inviteLink);
      } else if (payload?.inviteLink) {
        try {
          await navigator.clipboard.writeText(payload.inviteLink);
        } catch {
          // Clipboard can fail after async work; the message still explains next steps.
        }
      }

      setStatus({
        tone: "success",
        message: payload?.message ?? params.successMessage,
      });
    } catch (error) {
      setStatus({
        tone: "error",
        message:
          error instanceof Error && error.message
            ? error.message
            : params.pendingMessage,
      });
    }
  }

  return (
    <div className="settings-invite-actions">
      <button
        className="settings-text-btn"
        disabled={isPending}
        onClick={() => {
          startTransition(async () => {
            await runAction({
              path: `/api/workspace/invitations/${invitationId}/copy`,
              successMessage: "Fresh invite link copied.",
              pendingMessage: "We could not copy that invite link right now.",
              expectInviteLink: true,
            });
          });
        }}
        type="button"
      >
        {isPending ? "Working..." : "Copy link"}
      </button>
      <button
        className="settings-text-btn"
        disabled={isPending}
        onClick={() => {
          startTransition(async () => {
            await runAction({
              path: `/api/workspace/invitations/${invitationId}/resend`,
              successMessage: "Invitation resent.",
              pendingMessage: "We could not resend that invitation right now.",
            });
          });
        }}
        type="button"
      >
        {isPending ? "Working..." : "Resend"}
      </button>
      {status ? (
        <p className={`settings-invite-actions__feedback settings-invite-actions__feedback--${status.tone}`}>
          {status.message}
        </p>
      ) : null}
    </div>
  );
}
