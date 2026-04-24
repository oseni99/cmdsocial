import Link from "next/link";
import { redirect } from "next/navigation";

import { login, requestMagicLink } from "@/app/auth/actions";
import { getGoogleSignInStartUrl } from "@/lib/auth/google-oauth";
import { getCurrentSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

const loginSignals = [
  "Google sign-in is the fastest path back in",
  "Email sign-in links work without a password reset flow",
  "Your workspace opens with the same posts, accounts, and publishing history",
];

type LoginPageProps = {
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

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const session = await getCurrentSession();

  if (session) {
    redirect("/content");
  }

  const resolvedSearchParams = (await searchParams) ?? {};
  const feedback = getSingleParam(resolvedSearchParams, "feedback");
  const message = getSingleParam(resolvedSearchParams, "message");
  const redirectTo = getSingleParam(resolvedSearchParams, "redirectTo") ?? "/content";
  const googleSignInHref = getGoogleSignInStartUrl(redirectTo);

  return (
    <main>
      <div className="shell workspace-page">
        <section className="hero">
          <div className="hero__content">
            <div className="hero__copy-wrap">
              <p className="hero__eyebrow">Sign in</p>
              <h1 className="hero__title">Get back into your workspace without any friction.</h1>
              <p className="hero__copy">
                Use Google, a secure sign-in link, or your password to get back to the
                posts, connected accounts, and publishing work your team already has in motion.
              </p>
              <div className="dashboard-signals" aria-label="Sign-in reassurance">
                {loginSignals.map((signal) => (
                  <span className="content-summary-pill" key={signal}>
                    {signal}
                  </span>
                ))}
              </div>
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
              {feedback === "error" ? "Connection needs attention" : "Ready"}
            </p>
            <p className="feedback-banner__copy">{message}</p>
          </section>
        ) : null}

        <section className="panel section auth-flow auth-flow--single">
          <article className="card form-card auth-surface auth-surface--focused auth-surface--trust">
            <div>
              <p className="section__eyebrow">Best way to sign in</p>
              <h2 className="section__title form-card__title">Choose the fastest path back in.</h2>
            </div>
            <p className="card__copy">
              Most people should continue with Google. If you prefer email, we can send
              a secure sign-in link instead so you do not have to manage a reset flow.
            </p>
            <div className="auth-primary-actions">
              <Link className="button" href={googleSignInHref}>
                Continue with Google
              </Link>
            </div>

            <div className="empty-state auth-note auth-note--soft" style={{ marginTop: "1.5rem" }}>
              <p className="table__copy">
                Prefer email? Enter it below and we&apos;ll send a secure sign-in link to this inbox.
              </p>
            </div>
            <form action={requestMagicLink} className="form-stack" style={{ marginTop: "1rem" }}>
              <input name="redirectTo" type="hidden" value={redirectTo} />
              <input name="source" type="hidden" value="login" />
              <label className="field">
                <span className="field__label">Email address</span>
                <input
                  className="field__input"
                  name="email"
                  placeholder="you@example.com"
                  type="email"
                  required
                />
              </label>
              <button className="button--ghost" type="submit">
                Email me a sign-in link
              </button>
            </form>

            <details className="editor-panel compact-form auth-secondary-panel">
              <summary className="editor-panel__summary">Use email and password instead</summary>
              <form action={login} className="form-stack">
                <input name="redirectTo" type="hidden" value={redirectTo} />
                <label className="field">
                  <span className="field__label">Email</span>
                  <input className="field__input" name="email" type="email" required />
                </label>
                <label className="field">
                  <span className="field__label">Password</span>
                  <input className="field__input" name="password" type="password" required />
                </label>
                <button className="button--ghost" type="submit">
                  Sign in with password
                </button>
              </form>
            </details>

            <div className="auth-footnote">
              <p className="table__copy">
                New here?{" "}
                <Link href={`/signup?redirectTo=${encodeURIComponent(redirectTo)}`}>Create an account</Link>
              </p>
              <p className="table__subcopy">
                Accessing an invite? Sign in first and we&apos;ll bring you back to the right workspace.
              </p>
              <p className="table__subcopy">
                <Link href="/">Back to home</Link>
              </p>
            </div>
          </article>
        </section>
      </div>
    </main>
  );
}
