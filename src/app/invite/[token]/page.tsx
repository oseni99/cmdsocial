import Link from "next/link";

import { acceptInvitationAction } from "./actions";
import { getCurrentSession } from "@/lib/auth/session";
import { getWorkspaceInvitationByToken } from "@/lib/workspaces/invitations";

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
              <p className="hero__eyebrow">Workspace invite</p>
              <h1 className="hero__title">Accept your workspace invitation.</h1>
              <p className="hero__copy">
                This invite will only work for the email address it was created for.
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
          <article className="card form-card">
            {!invitation ? (
              <>
                <div>
                  <p className="section__eyebrow">Unavailable</p>
                  <h2 className="section__title form-card__title">This invite could not be found</h2>
                </div>
                <p className="card__copy">
                  The link may be wrong, expired, or already revoked.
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
                  Role on accept: <strong>{invitation.role}</strong>
                </p>
                <p className="card__copy">
                  Workspace owner: {invitation.ownerName ?? invitation.ownerEmail}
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

          <article className="panel section">
            <div>
              <p className="section__eyebrow">How it works</p>
              <h2 className="section__title form-card__title">Invite rules right now</h2>
            </div>
            <p className="card__copy">
              Owners can now send these invites by email when SMTP delivery is configured. Even then, the same email-match rule still applies: the invited person accepts it after signing in with the same email the invite was created for.
            </p>
            <p className="card__copy">
              Once accepted, CMD Social switches your active workspace so you land inside the invited team right away.
            </p>
          </article>
        </section>
      </div>
    </main>
  );
}
