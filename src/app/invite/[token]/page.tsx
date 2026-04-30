import Link from "next/link";

import { acceptInvitationAction } from "./actions";
import { getCurrentSession } from "@/lib/auth/session";
import { getWorkspaceInvitationByToken } from "@/lib/workspaces/invitations";
import { getWorkspaceRoleLabel } from "@/lib/workspaces/settings";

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
  const session = await getCurrentSession();
  const resolvedSearchParams = (await searchParams) ?? {};
  const feedback = getSingleParam(resolvedSearchParams, "feedback");
  const message = getSingleParam(resolvedSearchParams, "message");
  const redirectTo = `/invite/${encodeURIComponent(token)}`;

  return (
    <main>
      <div className="shell workspace-page">
        <section className="hero">
          <div className="hero__content">
            <div className="hero__copy-wrap">
              <p className="hero__eyebrow">Team invite</p>
              <h1 className="hero__title">Join the workspace you were invited to.</h1>
              <p className="hero__copy">
                Use the same email address the invite was sent to, and we&apos;ll place you
                in the right workspace as soon as you accept it.
              </p>
            </div>
          </div>
        </section>

        {message ? (
          <section
            className={`panel feedback-banner ${
              feedback === "error" ? "feedback-banner--error" : "feedback-banner--success"
            }`}
          >
            <p className="feedback-banner__title">
              {feedback === "error" ? "Something needs attention" : "Invitation updated"}
            </p>
            <p className="feedback-banner__copy">{message}</p>
          </section>
        ) : null}

        <section className="panel section split-layout">
          <article className="card form-card auth-surface">
            {!invitation ? (
              <>
                <div>
                  <p className="section__eyebrow">Unavailable</p>
                  <h2 className="section__title form-card__title">This invite is no longer available.</h2>
                </div>
                <p className="card__copy">
                  The link may be incorrect, expired, or already revoked by the workspace owner.
                </p>
              </>
            ) : (
              <>
                <div>
                  <p className="section__eyebrow">{invitation.status}</p>
                  <h2 className="section__title form-card__title">
                    Join {invitation.workspaceName}
                  </h2>
                </div>
                <p className="card__copy">
                  Invited email: <strong>{invitation.invitedEmail}</strong>
                </p>
                <p className="card__copy">
                  Role on join: <strong>{getWorkspaceRoleLabel(invitation.role)}</strong>
                </p>
                <p className="card__copy">
                  Sent by: {invitation.ownerName ?? invitation.ownerEmail}
                </p>
                {session ? (
                  <>
                    <p className="card__copy">
                      Signed in as <strong>{session.email}</strong>
                    </p>
                    <form action={acceptInvitationAction} className="form-stack">
                      <input name="token" type="hidden" value={token} />
                      <button className="button" type="submit">
                        Accept invitation
                      </button>
                    </form>
                  </>
                ) : (
                  <div className="content-card__actions">
                    <Link className="button" href={`/login?redirectTo=${encodeURIComponent(redirectTo)}`}>
                      Log in to accept
                    </Link>
                    <Link className="button--ghost" href={`/signup?redirectTo=${encodeURIComponent(redirectTo)}`}>
                      Create account first
                    </Link>
                  </div>
                )}
              </>
            )}
          </article>

          <article className="panel section auth-surface">
            <div>
              <p className="section__eyebrow">How it works</p>
              <h2 className="section__title form-card__title">What to expect before you join.</h2>
            </div>
            <p className="card__copy">
              This invite is tied to one email address. Sign in or create your account with
              that same email so CMD Social can place you in the correct workspace.
            </p>
            <p className="card__copy">
              Once you accept, CMD Social switches you straight into the invited workspace
              so you can start working with the team right away.
            </p>
          </article>
        </section>
      </div>
    </main>
  );
}
