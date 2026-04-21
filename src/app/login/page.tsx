import Link from "next/link";
import { redirect } from "next/navigation";

import { login, requestMagicLink } from "@/app/auth/actions";
import { getGoogleSignInStartUrl } from "@/lib/auth/google-oauth";
import { getCurrentSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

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
  const isDevelopment = process.env.NODE_ENV !== "production";
  const googleSignInHref = getGoogleSignInStartUrl(redirectTo);

  return (
    <main>
      <div className="shell workspace-page">
        <section className="hero">
          <div className="hero__content">
            <div className="hero__copy-wrap">
              <p className="hero__eyebrow">Sign in</p>
              <h1 className="hero__title">Step back into your workspace.</h1>
              <p className="hero__copy">
                Sign in to open your content, connected accounts, and publishing history.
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
              {feedback === "error" ? "Connection needs attention" : "Ready"}
            </p>
            <p className="feedback-banner__copy">{message}</p>
          </section>
        ) : null}

        <section className="panel section split-layout">
          <article className="card form-card">
            <div>
              <p className="section__eyebrow">Recommended</p>
              <h2 className="section__title form-card__title">Continue with Google</h2>
            </div>
            <p className="card__copy">
              Fastest way back into your workspace, with identity handled by Google.
            </p>
            <div className="content-card__actions">
              <Link className="button" href={googleSignInHref}>
                Continue with Google
              </Link>
            </div>
            <div className="empty-state" style={{ marginTop: "1.5rem" }}>
              <p className="table__copy">
                Want something simpler without a password? We can email you a secure sign-in link too.
              </p>
            </div>
            <form action={requestMagicLink} className="form-stack" style={{ marginTop: "1rem" }}>
              <input name="redirectTo" type="hidden" value={redirectTo} />
              <input name="source" type="hidden" value="login" />
              <label className="field">
                <span className="field__label">Email me a sign-in link</span>
                <input className="field__input" name="email" type="email" required />
              </label>
              <button className="button--ghost" type="submit">
                Send sign-in link
              </button>
            </form>
            <form action={login} className="form-stack" style={{ marginTop: "1rem" }}>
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
                Use password instead
              </button>
            </form>
          </article>

          <article className="panel section">
            <div>
              <p className="section__eyebrow">New here?</p>
              <h2 className="section__title form-card__title">Create your account</h2>
            </div>
            <p className="card__copy">
              Start with Google or email, and we&apos;ll set up your first workspace automatically.
            </p>
            <div className="content-card__actions">
              <Link className="button" href={googleSignInHref}>
                Start with Google
              </Link>
              <Link className="button--ghost" href={`/signup?redirectTo=${encodeURIComponent(redirectTo)}`}>
                Use email and password
              </Link>
              <Link className="button--ghost" href="/">
                Back to overview
              </Link>
            </div>
            <div className="empty-state" style={{ marginTop: "1.5rem" }}>
              <p className="table__copy">
                Email magic links now give you a no-password fallback when you do not want Google.
              </p>
            </div>
            {isDevelopment ? (
              <div className="empty-state" style={{ marginTop: "1.5rem" }}>
                <p className="table__copy">
                  Local demo account: <strong>demo@cmdsocial.app</strong> / <strong>demo12345</strong>
                </p>
              </div>
            ) : null}
          </article>
        </section>
      </div>
    </main>
  );
}
