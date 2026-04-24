import Link from "next/link";
import { redirect } from "next/navigation";

import { requestMagicLink, signup } from "@/app/auth/actions";
import { getGoogleSignInStartUrl } from "@/lib/auth/google-oauth";
import { getCurrentSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

const signupSignals = [
  "Create the account and first workspace in one step",
  "Invite teammates later without sharing one login",
  "Start with Google or email and get into the product quickly",
];

type SignupPageProps = {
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

export default async function SignupPage({ searchParams }: SignupPageProps) {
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
              <p className="hero__eyebrow">Create account</p>
              <h1 className="hero__title">Create your account and start with one clean workspace.</h1>
              <p className="hero__copy">
                Start with Google or email, and we&apos;ll create your first workspace automatically
                so you can start planning content without extra setup work.
              </p>
              <div className="dashboard-signals" aria-label="Signup reassurance">
                {signupSignals.map((signal) => (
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
              {feedback === "error" ? "Something needs attention" : "Ready"}
            </p>
            <p className="feedback-banner__copy">{message}</p>
          </section>
        ) : null}

        <section className="panel section auth-flow auth-flow--single">
          <article className="card form-card auth-surface auth-surface--focused auth-surface--trust">
            <div>
              <p className="section__eyebrow">Best way to start</p>
              <h2 className="section__title form-card__title">Start with the option that gets you in fastest.</h2>
            </div>
            <p className="card__copy">
              Most people should start with Google. If you prefer email, we can send
              a secure sign-in link and create your account from there instead.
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
              <input name="source" type="hidden" value="signup" />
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
              <form action={signup} className="form-stack">
                <input name="redirectTo" type="hidden" value={redirectTo} />
                <label className="field">
                  <span className="field__label">Display name</span>
                  <input className="field__input" name="displayName" placeholder="Oluwatosin" />
                </label>
                <label className="field">
                  <span className="field__label">Email</span>
                  <input className="field__input" name="email" type="email" required />
                </label>
                <label className="field">
                  <span className="field__label">Password</span>
                  <input
                    className="field__input"
                    name="password"
                    type="password"
                    minLength={8}
                    required
                  />
                </label>
                <button className="button--ghost" type="submit">
                  Create with email and password
                </button>
              </form>
            </details>

            <div className="auth-footnote">
              <p className="table__copy">
                Already have an account?{" "}
                <Link href={`/login?redirectTo=${encodeURIComponent(redirectTo)}`}>Sign in</Link>
              </p>
              <p className="table__subcopy">
                Your first workspace is created automatically, and you can rename it once you are in.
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
