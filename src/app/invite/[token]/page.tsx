import Link from "next/link";
import type { CSSProperties } from "react";

import { acceptInvitationAction } from "./actions";
import { FeedbackBanner } from "@/components/feedback-banner";
import { getCurrentSession } from "@/lib/auth/session";
import {
  getPendingInvitationWorkspaceLogoDataUrl,
  getWorkspaceInvitationByToken,
} from "@/lib/workspaces/invitations";
import {
  getWorkspaceAccentTheme,
  getWorkspaceInitials,
  getWorkspaceRoleLabel,
} from "@/lib/workspaces/settings";

export const dynamic = "force-dynamic";

type InvitePageProps = {
  params: Promise<{ token: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function getSingleParam(
  searchParams: Record<string, string | string[] | undefined>,
  key: string,
) {
  const value = searchParams[key];

  if (Array.isArray(value)) {
    return value[0];
  }

  return value;
}

export default async function InvitePage({ params, searchParams }: InvitePageProps) {
  const { token } = await params;
  const invitation = await getWorkspaceInvitationByToken(token);
  const inviteLogoDataUrl = invitation
    ? await getPendingInvitationWorkspaceLogoDataUrl({
        workspaceId: invitation.workspaceId,
        status: invitation.status,
        workspaceLogoMediaAssetId: invitation.workspaceLogoMediaAssetId,
      })
    : null;
  const session = await getCurrentSession();
  const resolvedSearchParams = (await searchParams) ?? {};
  const feedback = getSingleParam(resolvedSearchParams, "feedback");
  const message = getSingleParam(resolvedSearchParams, "message");
  const redirectTo = `/invite/${encodeURIComponent(token)}`;

  return (
    <main className="invite-page">
      <div className="invite-shell">
        <section className="invite-hero">
          <div className="invite-hero__glow" aria-hidden="true" />
          <p className="invite-hero__brand">CMD Social</p>
          <h1 className="invite-hero__title">Join the workspace you were invited to.</h1>
          <p className="invite-hero__copy">
            Use the same email address the invite was sent to, and we&apos;ll place you
            in the right workspace as soon as you accept it.
          </p>
        </section>

        {message ? (
          <FeedbackBanner
            title={feedback === "error" ? "Something needs attention" : "Invitation updated"}
            tone={feedback === "error" ? "error" : "success"}
          >
            {message}
          </FeedbackBanner>
        ) : null}

        <div className="invite-cards">
          <article className="invite-card">
            {!invitation ? (
              <>
                <p className="invite-card__label">Unavailable</p>
                <h2 className="invite-card__title">This invite is no longer available.</h2>
                <p className="invite-card__copy">
                  The link may be incorrect, expired, or already revoked by the workspace owner.
                </p>
                <div className="invite-card__actions">
                  <Link className="invite-button invite-button--dark" href="/">
                    Back to home
                  </Link>
                </div>
              </>
            ) : (
              <>
                {(() => {
                  const accentTheme = getWorkspaceAccentTheme(invitation.workspaceAccentToken);
                  const identityStyle = {
                    "--workspace-accent-badge-background": accentTheme.badgeBackground,
                    "--workspace-accent-badge-border": accentTheme.badgeBorder,
                    "--workspace-accent-badge-foreground": accentTheme.badgeForeground,
                  } as CSSProperties;

                  return (
                    <div className="invite-card__identity">
                      <span className="workspace-action-identity" style={identityStyle}>
                        {inviteLogoDataUrl ? (
                          <img
                            alt=""
                            aria-hidden="true"
                            className="workspace-action-identity__logo"
                            src={inviteLogoDataUrl}
                          />
                        ) : (
                          <span aria-hidden="true" className="workspace-action-identity__badge">
                            {getWorkspaceInitials(invitation.workspaceName)}
                          </span>
                        )}
                        <span className="workspace-action-identity__copy">
                          <span className="workspace-action-identity__name">{invitation.workspaceName}</span>
                        </span>
                      </span>
                    </div>
                  );
                })()}
                <p className="invite-card__label">Workspace invite</p>
                <h2 className="invite-card__title">
                  You&apos;re invited to join
                </h2>
                <dl className="invite-card__details">
                  <div className="invite-card__detail">
                    <dt>Invited email</dt>
                    <dd>{invitation.invitedEmail}</dd>
                  </div>
                  <div className="invite-card__detail">
                    <dt>Role on join</dt>
                    <dd>{getWorkspaceRoleLabel(invitation.role)}</dd>
                  </div>
                  <div className="invite-card__detail">
                    <dt>Sent by</dt>
                    <dd>{invitation.ownerName ?? invitation.ownerEmail}</dd>
                  </div>
                </dl>
                {session ? (
                  <>
                    <p className="invite-card__signed-in">
                      Signed in as <strong>{session.email}</strong>
                    </p>
                    <form action={acceptInvitationAction} className="invite-card__actions">
                      <input name="token" type="hidden" value={token} />
                      <button className="invite-button invite-button--dark" type="submit">
                        Accept invitation
                      </button>
                    </form>
                  </>
                ) : (
                  <div className="invite-card__actions">
                    <Link className="invite-button invite-button--dark" href={`/login?redirectTo=${encodeURIComponent(redirectTo)}`}>
                      Log in to accept
                    </Link>
                    <Link className="invite-button invite-button--ghost" href={`/signup?redirectTo=${encodeURIComponent(redirectTo)}`}>
                      Create account first
                    </Link>
                  </div>
                )}
              </>
            )}
          </article>

        </div>
      </div>
    </main>
  );
}
