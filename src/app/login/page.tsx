import Link from "next/link";
import { SignIn } from "@clerk/nextjs";
import { redirect } from "next/navigation";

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

function getRedirectTarget(searchParams: Record<string, string | string[] | undefined>) {
  const redirectTarget =
    getSingleParam(searchParams, "redirectTo") ??
    getSingleParam(searchParams, "redirect_url");

  if (!redirectTarget) {
    return "/content";
  }

  const trimmedTarget = redirectTarget.trim();

  if (trimmedTarget.startsWith("/") && !trimmedTarget.startsWith("//")) {
    return trimmedTarget;
  }

  try {
    const parsedTarget = new URL(trimmedTarget);
    return `${parsedTarget.pathname}${parsedTarget.search}${parsedTarget.hash}` || "/content";
  } catch {
    return "/content";
  }
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const session = await getCurrentSession();

  if (session) {
    redirect("/content");
  }

  const resolvedSearchParams = (await searchParams) ?? {};
  const redirectTo = getRedirectTarget(resolvedSearchParams);

  return (
    <main className="auth-page">
      <div className="auth-page__brand">
        <div className="auth-page__brand-content">
          <Link className="auth-page__wordmark" href="/">CMD Social</Link>
          <h1 className="auth-page__headline">
            Welcome back.
          </h1>
          <p className="auth-page__tagline">
            Pick up where you left off — your workspace, your content, your schedule.
          </p>
        </div>
        <p className="auth-page__brand-footer">
          <Link href="/">Back to home</Link>
        </p>
      </div>
      <div className="auth-page__form">
        <SignIn
          fallbackRedirectUrl={redirectTo}
          routing="hash"
          signUpUrl={`/signup?redirectTo=${encodeURIComponent(redirectTo)}`}
        />
      </div>
    </main>
  );
}
