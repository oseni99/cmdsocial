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

function GoogleMark() {
  return (
    <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
      <path
        d="M18.38 10.22C18.38 9.55 18.32 8.9 18.2 8.28H10V11.65H14.69C14.49 12.74 13.88 13.67 12.97 14.29V16.48H15.79C17.44 14.96 18.38 12.72 18.38 10.22Z"
        fill="#4285F4"
      />
      <path
        d="M10 18.75C12.35 18.75 14.32 17.97 15.79 16.48L12.97 14.29C12.19 14.81 11.19 15.12 10 15.12C7.73 15.12 5.82 13.59 5.13 11.53H2.21V13.79C3.67 16.69 6.67 18.75 10 18.75Z"
        fill="#34A853"
      />
      <path
        d="M5.13 11.53C4.95 11.01 4.84 10.45 4.84 9.87C4.84 9.29 4.95 8.73 5.13 8.21V5.95H2.21C1.61 7.14 1.25 8.48 1.25 9.87C1.25 11.26 1.61 12.6 2.21 13.79L5.13 11.53Z"
        fill="#FBBC04"
      />
      <path
        d="M10 4.62C11.3 4.62 12.46 5.07 13.37 5.94L15.85 3.46C14.31 2.02 12.35 1.25 10 1.25C6.67 1.25 3.67 3.31 2.21 6.21L5.13 8.47C5.82 6.41 7.73 4.62 10 4.62Z"
        fill="#EA4335"
      />
    </svg>
  );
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
    <main className="auth-page">
      <div className="auth-page__shell">
        <div className="auth-card">
          <div className="auth-card__header">
            <p className="auth-card__brand">CMD Social</p>
            <h1 className="auth-card__title">Create your account.</h1>
            <p className="auth-card__subtitle">Start with one clean workspace.</p>
          </div>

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

          <div className="auth-primary-actions">
            <Link className="auth-button auth-button--primary" href={googleSignInHref}>
              <span className="auth-button__icon" aria-hidden="true">
                <GoogleMark />
              </span>
              <span>Continue with Google</span>
            </Link>
          </div>

          <div className="auth-divider" aria-hidden="true">
            <span className="auth-divider__line" />
            <span className="auth-divider__text">or</span>
            <span className="auth-divider__line" />
          </div>

          <form action={requestMagicLink} className="auth-form">
            <input name="redirectTo" type="hidden" value={redirectTo} />
            <input name="source" type="hidden" value="signup" />
            <label className="auth-field">
              <span className="sr-only">Email address</span>
              <input
                className="auth-input"
                name="email"
                placeholder="you@example.com"
                type="email"
                required
              />
            </label>
            <button className="auth-button auth-button--secondary" type="submit">
              Email me a sign-in link
            </button>
          </form>

          <details className="auth-password-panel">
            <summary className="auth-password-panel__summary">Use email and password instead</summary>
            <form action={signup} className="auth-form auth-form--password">
              <input name="redirectTo" type="hidden" value={redirectTo} />
              <label className="auth-field">
                <span className="sr-only">Display name</span>
                <input className="auth-input" name="displayName" placeholder="Display name" />
              </label>
              <label className="auth-field">
                <span className="sr-only">Email</span>
                <input className="auth-input" name="email" placeholder="Email" type="email" required />
              </label>
              <label className="auth-field">
                <span className="sr-only">Password</span>
                <input
                  className="auth-input"
                  name="password"
                  placeholder="Password"
                  type="password"
                  minLength={8}
                  required
                />
              </label>
              <button className="auth-button auth-button--secondary" type="submit">
                Create with email and password
              </button>
            </form>
          </details>
        </div>

        <div className="auth-page__footer">
          <p className="auth-page__footer-copy">
            Already have an account?{" "}
            <Link href={`/login?redirectTo=${encodeURIComponent(redirectTo)}`}>Sign in</Link>
          </p>
          <p className="auth-page__footer-copy">
            Your first workspace is created automatically, and you can rename it once you are in.
          </p>
          <p className="auth-page__footer-copy">
            <Link href="/">Back to home</Link>
          </p>
        </div>
      </div>
    </main>
  );
}
