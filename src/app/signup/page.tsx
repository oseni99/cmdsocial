import Link from "next/link";
import { redirect } from "next/navigation";

import { requestMagicLink, signup } from "@/app/auth/actions";
import { getGoogleSignInStartUrl } from "@/lib/auth/google-oauth";
import { getCurrentSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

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
              <h1 className="hero__title">Create your account.</h1>
              <p className="hero__copy">
                Start with Google or email, and we&apos;ll set up your first workspace automatically.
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
              {feedback === "error" ? "Something needs attention" : "Ready"}
            </p>
            <p className="feedback-banner__copy">{message}</p>
          </section>
        ) : null}

        <section className="panel section split-layout">
          <article className="card form-card">
            <div>
              <p className="section__eyebrow">Recommended</p>
              <h2 className="section__title form-card__title">Start with Google</h2>
            </div>
            <p className="card__copy">
              Fastest path into CMD Social. We&apos;ll create your account, verify the email through Google, and start your default workspace automatically.
            </p>
            <div className="content-card__actions">
              <Link className="button" href={googleSignInHref}>
                Continue with Google
              </Link>
            </div>
            <div className="empty-state" style={{ marginTop: "1.5rem" }}>
              <p className="table__copy">
                Prefer not to use Google? We can email you a secure sign-in link and create your workspace from there.
              </p>
            </div>
            <form action={requestMagicLink} className="form-stack" style={{ marginTop: "1rem" }}>
              <input name="redirectTo" type="hidden" value={redirectTo} />
              <input name="source" type="hidden" value="signup" />
              <label className="field">
                <span className="field__label">Email me a sign-in link</span>
                <input className="field__input" name="email" type="email" required />
              </label>
              <button className="button--ghost" type="submit">
                Send magic link instead
              </button>
            </form>
            <form action={signup} className="form-stack" style={{ marginTop: "1rem" }}>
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
                Use email and password
              </button>
            </form>
          </article>

          <article className="panel section">
            <div>
              <p className="section__eyebrow">Already have access?</p>
              <h2 className="section__title form-card__title">Sign in instead</h2>
            </div>
            <p className="card__copy">
              If you already use Google or a sign-in link with this email, you can jump straight back into your workspace.
            </p>
            <div className="content-card__actions">
              <Link className="button" href={googleSignInHref}>
                Sign in with Google
              </Link>
              <Link className="button" href={`/login?redirectTo=${encodeURIComponent(redirectTo)}`}>
                Go to login
              </Link>
              <Link className="button--ghost" href="/">
                Back to overview
              </Link>
            </div>
          </article>
        </section>
      </div>
    </main>
  );
}
