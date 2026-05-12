import Link from "next/link";

import { getCurrentSession } from "@/lib/auth/session";

const supportedPlatforms = [
  { name: "TikTok", slug: "tiktok" },
  { name: "YouTube", slug: "youtube" },
  { name: "LinkedIn", slug: "linkedin" },
  { name: "X", slug: "x" },
  { name: "Threads", slug: "threads" },
  { name: "Facebook", slug: "facebook" },
] as const;

const landingSteps = [
  {
    num: "01",
    title: "Draft the core post.",
    copy: "Write your message and attach media once. This becomes the source for every platform version.",
  },
  {
    num: "02",
    title: "Customize each variant.",
    copy: "Adjust the text, swap media, and pick the right account for each channel — X, LinkedIn, TikTok, all of them.",
  },
  {
    num: "03",
    title: "Schedule and track.",
    copy: "Queue everything from one view. See what published, what failed, and what still needs attention.",
  },
] as const;

export const dynamic = "force-dynamic";

function LandingPlatformLogo({
  platform,
}: {
  platform: "facebook" | "linkedin" | "threads" | "tiktok" | "x" | "youtube";
}) {
  switch (platform) {
    case "tiktok":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 40 40">
          <path
            d="M22.86 9.69C23.9 11.55 25.72 12.85 28 13.23V16.73C26.2 16.62 24.39 16.06 22.86 15.06V23.19C22.86 27.43 19.67 30.62 15.56 30.62C11.47 30.62 8.27 27.43 8.27 23.33C8.27 19.44 11.17 16.42 15.02 16.05V19.79C13.37 20.15 12.19 21.56 12.19 23.33C12.19 25.34 13.71 26.86 15.56 26.86C17.6 26.86 18.98 25.46 18.98 23.33V7.78H22.86V9.69Z"
            fill="#111111"
          />
          <path
            d="M22.86 9.69C23.9 11.55 25.72 12.85 28 13.23V16.73C26.2 16.62 24.39 16.06 22.86 15.06V23.19C22.86 27.43 19.67 30.62 15.56 30.62C11.47 30.62 8.27 27.43 8.27 23.33C8.27 19.44 11.17 16.42 15.02 16.05V19.79C13.37 20.15 12.19 21.56 12.19 23.33C12.19 25.34 13.71 26.86 15.56 26.86C17.6 26.86 18.98 25.46 18.98 23.33V7.78H22.86V9.69Z"
            fill="#25F4EE"
            opacity=".75"
            transform="translate(-1.3 1)"
          />
          <path
            d="M22.86 9.69C23.9 11.55 25.72 12.85 28 13.23V16.73C26.2 16.62 24.39 16.06 22.86 15.06V23.19C22.86 27.43 19.67 30.62 15.56 30.62C11.47 30.62 8.27 27.43 8.27 23.33C8.27 19.44 11.17 16.42 15.02 16.05V19.79C13.37 20.15 12.19 21.56 12.19 23.33C12.19 25.34 13.71 26.86 15.56 26.86C17.6 26.86 18.98 25.46 18.98 23.33V7.78H22.86V9.69Z"
            fill="#FE2C55"
            opacity=".75"
            transform="translate(1.1 -1)"
          />
        </svg>
      );
    case "youtube":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 40 40">
          <rect fill="#FF0033" height="22" rx="7" width="30" x="5" y="9" />
          <path d="M17 15.5L26 20L17 24.5V15.5Z" fill="#fff" />
        </svg>
      );
    case "linkedin":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 40 40">
          <rect fill="#0A66C2" height="30" rx="8" width="30" x="5" y="5" />
          <path
            d="M14.3 17.1V27M20 27V20.4C20 18.7 20.9 17.6 22.6 17.6C24.2 17.6 25 18.68 25 20.4V27M14.3 14.2C14.3 14.98 13.68 15.6 12.9 15.6C12.12 15.6 11.5 14.98 11.5 14.2C11.5 13.42 12.12 12.8 12.9 12.8C13.68 12.8 14.3 13.42 14.3 14.2Z"
            stroke="#fff"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2"
          />
        </svg>
      );
    case "x":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 40 40">
          <path
            d="M27.98 7H33L22.01 19.55L34.93 33H25.32L17.4 24.65L8.23 33H3.19L14.97 19.49L2.58 7H12.4L19.59 14.66L27.98 7Z"
            fill="#111111"
          />
        </svg>
      );
    case "threads":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 40 40">
          <path
            d="M27.23 17.01C26.97 13.92 25.17 11.54 22.57 10.28C20.24 9.15 17.42 8.98 14.76 9.82C10.42 11.18 7.55 15.09 7.55 19.74C7.55 25.01 11.47 29.21 16.74 29.21H16.8C21.18 29.21 24.7 27.23 26.24 23.88C27.39 21.36 27.49 18.52 27.23 17.01ZM16.94 25.88H16.9C13.54 25.88 11.08 23.34 11.08 19.82C11.08 16.66 12.94 14.02 15.8 13.12C17.54 12.56 19.36 12.68 20.9 13.42C22.38 14.14 23.46 15.54 23.77 17.42C23.45 17.3 23.09 17.21 22.69 17.15C21.99 15.35 20.19 14.1 17.89 14.1C15.01 14.1 12.82 16.26 12.82 19.1C12.82 21.84 14.8 23.94 17.38 23.94C18.96 23.94 20.38 23.08 21.26 21.74C21.96 21.88 22.52 22.12 22.92 22.44C21.88 24.54 19.7 25.88 16.94 25.88Z"
            fill="#111111"
          />
        </svg>
      );
    case "facebook":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 40 40">
          <circle cx="20" cy="20" fill="#1877F2" r="15" />
          <path
            d="M21.82 28V20.32H24.88L25.35 17.14H21.82V15.03C21.82 14.11 22.28 13.48 23.88 13.48H25.7V10.59C25.38 10.55 24.52 10.46 23.28 10.46C20.41 10.46 18.58 12.14 18.58 15.5V17.14H16V20.32H18.58V28"
            fill="#fff"
          />
        </svg>
      );
  }
}

export default async function Home() {
  const session = await getCurrentSession();
  const navPrimaryHref = session ? "/dashboard" : "/signup";
  const navPrimaryLabel = session ? "Go to dashboard" : "Get started";
  const navSecondaryHref = session ? "/content" : "/login";
  const navSecondaryLabel = session ? "Open content" : "Log in";
  const heroPrimaryHref = session ? "/content" : "/signup";
  const heroPrimaryLabel = session ? "Open your workspace" : "Start your workspace";
  const heroSecondaryHref = session ? "/dashboard" : "/login";
  const heroSecondaryLabel = session ? "Go to dashboard" : "Log in";
  const ctaPrimaryHref = session ? "/content" : "/signup";
  const ctaPrimaryLabel = session ? "Open your workspace" : "Get started free";
  const ctaSecondaryHref = session ? "/dashboard" : "/login";
  const ctaSecondaryLabel = session ? "Go to dashboard" : "Log in";

  return (
    <main className="landing-main">
      <div className="landing-shell">
        <section className="landing-hero">
          <div className="landing-hero__glow" aria-hidden="true" />
          <header className="landing-nav" aria-label="Landing page header">
            <Link className="landing-wordmark" href="/">
              CMD Social
            </Link>
            <div className="landing-nav__actions">
              <Link className="landing-link" href={navSecondaryHref}>
                {navSecondaryLabel}
              </Link>
              <Link className="landing-button landing-button--nav" href={navPrimaryHref}>
                {navPrimaryLabel}
              </Link>
            </div>
          </header>

          <div className="landing-hero__content">
            <p className="landing-kicker">Multi-platform publishing workspace</p>
            <h1 className="landing-title">
              <span className="landing-title__accent">One</span> post.<br />
              <span className="landing-title__accent">Six</span> platforms.<br />
              <span className="landing-title__accent">Zero</span> tab-switching.
            </h1>
            <p className="landing-copy">
              Draft a post, create a version for each platform, connect the right accounts, and schedule it — all from one workspace per brand.
            </p>
            <div className="landing-actions">
              <Link className="landing-button landing-button--primary" href={heroPrimaryHref}>
                {heroPrimaryLabel}
              </Link>
              <Link className="landing-button landing-button--ghost" href={heroSecondaryHref}>
                {heroSecondaryLabel}
              </Link>
            </div>
          </div>
        </section>

        <section className="landing-demo" aria-label="Product demo preview">
          <div className="landing-demo__frame">
            <div className="landing-demo__chrome" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
            <div className="landing-demo__viewport">
              <div className="landing-demo__placeholder" aria-hidden="true">
                <div className="landing-demo__sidebar">
                  <div className="landing-demo__sidebar-item landing-demo__sidebar-item--active" />
                  <div className="landing-demo__sidebar-item" />
                  <div className="landing-demo__sidebar-item" />
                  <div className="landing-demo__sidebar-item" />
                </div>
                <div className="landing-demo__main">
                  <div className="landing-demo__toolbar">
                    <div className="landing-demo__toolbar-pill" />
                    <div className="landing-demo__toolbar-pill landing-demo__toolbar-pill--accent" />
                  </div>
                  <div className="landing-demo__content-lines">
                    <div className="landing-demo__line landing-demo__line--wide" />
                    <div className="landing-demo__line landing-demo__line--medium" />
                    <div className="landing-demo__line landing-demo__line--narrow" />
                  </div>
                  <div className="landing-demo__cards">
                    <div className="landing-demo__card" />
                    <div className="landing-demo__card" />
                    <div className="landing-demo__card" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="landing-section landing-section--platforms">
          <p className="landing-platforms__label">Supported platforms</p>
          <div className="landing-platforms__grid">
            {supportedPlatforms.map((platform) => (
              <div className="landing-platforms__item" key={platform.name}>
                <span className="landing-platforms__logo" aria-hidden="true">
                  <LandingPlatformLogo platform={platform.slug} />
                </span>
                <span className="landing-platforms__name">{platform.name}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="landing-section">
          <div className="landing-section__intro">
            <p className="landing-section__label">How it works</p>
            <h2 className="landing-section__title">From draft to published in one flow.</h2>
          </div>
          <div className="landing-steps">
            {landingSteps.map((step) => (
              <article className="landing-step" key={step.num}>
                <span className="landing-step__num">{step.num}</span>
                <div className="landing-step__body">
                  <h3 className="landing-step__title">{step.title}</h3>
                  <p className="landing-step__copy">{step.copy}</p>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="landing-section">
          <div className="landing-section__intro">
            <p className="landing-section__label">Built for teams</p>
            <h2 className="landing-section__title">Control who posts what and when it goes live.</h2>
          </div>
          <div className="landing-teams">
            <article className="landing-card">
              <span className="landing-card__icon" aria-hidden="true">
                <svg fill="none" viewBox="0 0 20 20">
                  <path d="M7.25 9.25C8.63 9.25 9.75 8.13 9.75 6.75C9.75 5.37 8.63 4.25 7.25 4.25C5.87 4.25 4.75 5.37 4.75 6.75C4.75 8.13 5.87 9.25 7.25 9.25Z" stroke="currentColor" strokeWidth="1.5" />
                  <path d="M12.75 10C13.85 10 14.75 9.1 14.75 8C14.75 6.9 13.85 6 12.75 6" stroke="currentColor" strokeLinecap="round" strokeWidth="1.5" />
                  <path d="M3.75 15.25C3.75 13.32 5.32 11.75 7.25 11.75C9.18 11.75 10.75 13.32 10.75 15.25" stroke="currentColor" strokeLinecap="round" strokeWidth="1.5" />
                  <path d="M12.25 11.75C13.78 11.75 15.03 12.96 15.08 14.48" stroke="currentColor" strokeLinecap="round" strokeWidth="1.5" />
                </svg>
              </span>
              <h3 className="landing-card__title">Workspace roles</h3>
              <p className="landing-card__copy">
                Invite teammates as admins, members, or viewers. Each role controls what they can create, edit, or publish.
              </p>
            </article>
            <article className="landing-card">
              <span className="landing-card__icon" aria-hidden="true">
                <svg fill="none" viewBox="0 0 20 20">
                  <path d="M5.25 10L8.75 13.5L14.75 6.5" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" />
                </svg>
              </span>
              <h3 className="landing-card__title">Review before publishing</h3>
              <p className="landing-card__copy">
                Turn on review approval for your workspace. Posts wait for sign-off before anything goes live.
              </p>
            </article>
          </div>
        </section>

        <section className="landing-cta">
          <div className="landing-cta__inner">
            <h2 className="landing-cta__title">Set up a workspace and start posting.</h2>
            <p className="landing-cta__copy">
              Sign in with Google or email. Connect your social accounts. Start scheduling your first post in minutes.
            </p>
            <div className="landing-actions">
              <Link className="landing-button landing-button--primary" href={ctaPrimaryHref}>
                {ctaPrimaryLabel}
              </Link>
              <Link className="landing-button landing-button--ghost-light" href={ctaSecondaryHref}>
                {ctaSecondaryLabel}
              </Link>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
