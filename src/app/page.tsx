import Link from "next/link";

import { getCurrentSession } from "@/lib/auth/session";

const landingPrinciples = [
  {
    label: "Write once",
    icon: "pen",
    title: "Start from the post, not the channel.",
    copy: "Write the core message once. Only tweak what each platform needs.",
  },
  {
    label: "Stay ready",
    icon: "plug",
    title: "Keep your accounts ready before it is time to publish.",
    copy: "Spot reconnect issues early. Keep accounts ready before publish time.",
  },
  {
    label: "See the outcome",
    icon: "pulse",
    title: "Know what went live and what still needs follow-up.",
    copy: "See what went live and what needs follow-up instantly.",
  },
 ] as const;

const landingProof = [
  "Built around separate workspaces for brands, clients, and teams",
  "Google sign-in and email sign-in links built in",
  "Connected accounts, scheduled posts, and publishing history in one product",
];

const landingAudience = [
  { title: "Creators running multiple channels", icon: "sparkles" },
  { title: "Small social teams keeping work in one place", icon: "users" },
  { title: "Agencies managing client workspaces separately", icon: "briefcase" },
] as const;

const supportedPlatforms = [
  { name: "TikTok", slug: "tiktok", note: "Publish videos and photo posts from one shared flow." },
  { name: "YouTube", slug: "youtube", note: "Upload videos with privacy and playlist controls." },
  { name: "LinkedIn", slug: "linkedin", note: "Publish professional updates from the same workspace." },
  { name: "X", slug: "x", note: "Turn one post into a clean text-first version." },
  { name: "Threads", slug: "threads", note: "Publish conversational text posts without leaving the flow." },
  { name: "Facebook", slug: "facebook", note: "Schedule brand posts with the same account model." },
] as const;

const landingSteps = [
  {
    label: "Step 01",
    icon: "pen",
    title: "Write the main post.",
    copy: "Start with the main message first.",
  },
  {
    label: "Step 02",
    icon: "sliders",
    title: "Adapt it for each channel.",
    copy: "Adjust wording, media, or settings only where needed.",
  },
  {
    label: "Step 03",
    icon: "calendar",
    title: "Schedule it from the right workspace.",
    copy: "Keep accounts, teammates, and history tied to the right brand.",
  },
] as const;

const landingSignals = [
  "Write the main post once",
  "Tailor it per platform only where needed",
  "Keep accounts connected and publishing visible",
];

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

function LandingFeatureIcon({
  icon,
}: {
  icon: "briefcase" | "calendar" | "pen" | "plug" | "pulse" | "sliders" | "sparkles" | "users";
}) {
  switch (icon) {
    case "users":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <path d="M7.25 9.25C8.63 9.25 9.75 8.13 9.75 6.75C9.75 5.37 8.63 4.25 7.25 4.25C5.87 4.25 4.75 5.37 4.75 6.75C4.75 8.13 5.87 9.25 7.25 9.25Z" stroke="currentColor" strokeWidth="1.5" />
          <path d="M12.75 10C13.85 10 14.75 9.1 14.75 8C14.75 6.9 13.85 6 12.75 6" stroke="currentColor" strokeLinecap="round" strokeWidth="1.5" />
          <path d="M3.75 15.25C3.75 13.32 5.32 11.75 7.25 11.75C9.18 11.75 10.75 13.32 10.75 15.25" stroke="currentColor" strokeLinecap="round" strokeWidth="1.5" />
          <path d="M12.25 11.75C13.78 11.75 15.03 12.96 15.08 14.48" stroke="currentColor" strokeLinecap="round" strokeWidth="1.5" />
        </svg>
      );
    case "pen":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <path d="M4.75 15.25L7.46 14.71L14.73 7.44L12.56 5.27L5.29 12.54L4.75 15.25Z" stroke="currentColor" strokeLinejoin="round" strokeWidth="1.5" />
          <path d="M11.83 6L14 8.17" stroke="currentColor" strokeLinecap="round" strokeWidth="1.5" />
        </svg>
      );
    case "plug":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <path d="M7 6.25V8.25M13 6.25V8.25M6.25 10.25H13.75V11C13.75 13.07 12.07 14.75 10 14.75C7.93 14.75 6.25 13.07 6.25 11V10.25Z" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" />
          <path d="M10 14.75V17" stroke="currentColor" strokeLinecap="round" strokeWidth="1.5" />
        </svg>
      );
    case "pulse":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <path d="M3.75 10H6.3L7.9 6.75L10.55 13.25L12.2 10H16.25" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" />
        </svg>
      );
    case "sparkles":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <path d="M10 3.25L11.3 7.2L15.25 8.5L11.3 9.8L10 13.75L8.7 9.8L4.75 8.5L8.7 7.2L10 3.25Z" stroke="currentColor" strokeLinejoin="round" strokeWidth="1.5" />
        </svg>
      );
    case "briefcase":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <rect height="9.5" rx="2" stroke="currentColor" strokeWidth="1.5" width="12.5" x="3.75" y="6.25" />
          <path d="M7.25 6.25V5.5C7.25 4.81 7.81 4.25 8.5 4.25H11.5C12.19 4.25 12.75 4.81 12.75 5.5V6.25" stroke="currentColor" strokeWidth="1.5" />
          <path d="M3.75 10.25H16.25" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      );
    case "sliders":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <path d="M4.75 6.25H15.25M4.75 13.75H15.25" stroke="currentColor" strokeLinecap="round" strokeWidth="1.5" />
          <circle cx="8" cy="6.25" fill="#0fa76e" r="1.5" />
          <circle cx="12" cy="13.75" fill="#0fa76e" r="1.5" />
        </svg>
      );
    case "calendar":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <rect height="11" rx="2" stroke="currentColor" strokeWidth="1.5" width="12.5" x="3.75" y="5.75" />
          <path d="M6.75 3.75V7M13.25 3.75V7M3.75 8.25H16.25" stroke="currentColor" strokeLinecap="round" strokeWidth="1.5" />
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
  const ctaPrimaryLabel = session ? "Open your workspace" : "Start your workspace";
  const ctaSecondaryHref = session ? "/dashboard" : "/login";
  const ctaSecondaryLabel = session ? "Go to dashboard" : "Log in";

  return (
    <main className="landing-main">
      <div className="landing-shell">
        <section className="landing-hero">
          <header className="landing-nav" aria-label="Landing page header">
            <Link className="landing-wordmark" href="/">
              CMD Social
            </Link>
            <div className="landing-nav__actions">
              <Link className="landing-link" href={navSecondaryHref}>
                {navSecondaryLabel}
              </Link>
              <Link className="landing-button landing-button--dark" href={navPrimaryHref}>
                {navPrimaryLabel}
              </Link>
            </div>
          </header>

          <div className="landing-hero__glow" aria-hidden="true" />
          <div className="landing-hero__content">
            <div className="landing-kicker">MULTI-PLATFORM PUBLISHING WORKSPACE</div>
            <h1 className="landing-title">
              Plan your content once.
              <br />
              Publish across channels without the usual mess.
            </h1>
            <p className="landing-copy">
              CMD Social gives creators, teams, and client workspaces one place to write
              the post, tailor it for each platform, connect the right accounts, and
              keep track of what is scheduled, published, or still needs attention.
            </p>
            <div className="landing-actions">
              <Link className="landing-button landing-button--dark" href={heroPrimaryHref}>
                {heroPrimaryLabel}
              </Link>
              <Link className="landing-button landing-button--ghost" href={heroSecondaryHref}>
                {heroSecondaryLabel}
              </Link>
            </div>
            <div className="landing-proof" aria-label="Trust signals">
              {landingProof.map((item) => (
                <span className="landing-proof__item" key={item}>
                  {item}
                </span>
              ))}
            </div>
            <div className="landing-signals" aria-label="Product highlights">
              {landingSignals.map((signal) => (
                <span className="landing-pill" key={signal}>
                  {signal}
                </span>
              ))}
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
              <video
                autoPlay
                className="landing-demo__media"
                loop
                muted
                playsInline
              />
            </div>
          </div>
        </section>

        <section className="landing-section landing-section--audience">
          <div className="landing-section__intro">
            <p className="landing-section__label">WHO IT IS FOR</p>
            <h2 className="landing-section__title">A better fit for the teams actually doing the posting.</h2>
            <p className="landing-section__copy">
              CMD Social is built for the people who need a cleaner workflow than scattered docs,
              disconnected accounts, and last-minute publishing surprises.
            </p>
          </div>
          <div className="landing-grid landing-grid--three">
            {landingAudience.map((item) => (
              <article className="landing-card landing-card--audience" key={item.title}>
                <span className="landing-card__icon" aria-hidden="true">
                  <LandingFeatureIcon icon={item.icon} />
                </span>
                <h3 className="landing-card__title">{item.title}</h3>
              </article>
            ))}
          </div>
        </section>

        <section className="landing-section">
          <div className="landing-section__intro">
            <p className="landing-section__label">WHY IT FEELS DIFFERENT</p>
            <h2 className="landing-section__title">Built for the real posting workflow.</h2>
            <p className="landing-section__copy">
              The goal is simple: help you get from idea to published post without
              losing track of your content, your accounts, or your team along the way.
            </p>
          </div>
          <div className="landing-grid landing-grid--three">
            {landingPrinciples.map((item) => (
              <article className="landing-card" key={item.title}>
                <p className="landing-card__label">{item.label}</p>
                <span className="landing-card__icon" aria-hidden="true">
                  <LandingFeatureIcon icon={item.icon} />
                </span>
                <h3 className="landing-card__title">{item.title}</h3>
                <p className="landing-card__copy">{item.copy}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="landing-section landing-section--split">
          <div className="landing-section__intro">
            <p className="landing-section__label">SUPPORTED NOW</p>
            <h2 className="landing-section__title">One workflow across the channels you already use.</h2>
            <p className="landing-section__copy">
              You keep one content workflow, while each platform still gets the media,
              settings, and account handling it needs behind the scenes.
            </p>
          </div>
          <div className="landing-grid landing-grid--platforms">
            {supportedPlatforms.map((platform) => (
              <article className="landing-platform" key={platform.name}>
                <div className="landing-platform__top">
                  <span className="landing-platform__logo" aria-hidden="true">
                    <LandingPlatformLogo platform={platform.slug} />
                  </span>
                </div>
                <h3 className="landing-platform__title">{platform.name}</h3>
                <p className="landing-platform__copy">{platform.note}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="landing-section">
          <div className="landing-section__intro">
            <p className="landing-section__label">HOW IT WORKS</p>
            <h2 className="landing-section__title">A simple flow your team can actually follow.</h2>
          </div>
          <div className="landing-steps">
            {landingSteps.map((step) => (
              <article className="landing-step" key={step.title}>
                <p className="landing-step__label">{step.label}</p>
                <span className="landing-card__icon" aria-hidden="true">
                  <LandingFeatureIcon icon={step.icon} />
                </span>
                <h3 className="landing-step__title">{step.title}</h3>
                <p className="landing-step__copy">{step.copy}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="landing-section landing-section--story">
          <div className="landing-story">
            <div>
              <p className="landing-section__label">WORKSPACES, NOT SHARED CHAOS</p>
              <h2 className="landing-section__title">Keep each brand, client, or team in the right space.</h2>
            </div>
            <p className="landing-section__copy">
              Each workspace holds its own posts, connected accounts, publishing
              history, and teammates, so collaboration stays organized instead of messy.
            </p>
          </div>
          <div className="landing-grid landing-grid--two">
            <article className="landing-card landing-card--feature">
              <p className="landing-card__label">TEAM FLOW</p>
              <span className="landing-card__icon" aria-hidden="true">
                <LandingFeatureIcon icon="users" />
              </span>
              <h3 className="landing-card__title">Invite teammates without losing control.</h3>
              <p className="landing-card__copy">
                Bring the right people into the workspace. Keep access scoped and shared plans clear.
              </p>
            </article>
            <article className="landing-card landing-card--feature">
              <p className="landing-card__label">PUBLISHING CLARITY</p>
              <span className="landing-card__icon" aria-hidden="true">
                <LandingFeatureIcon icon="calendar" />
              </span>
              <h3 className="landing-card__title">See what happened after you hit schedule.</h3>
              <p className="landing-card__copy">
                Track what was sent, queued, or blocked at a glance.
              </p>
            </article>
          </div>
        </section>

        <section className="landing-cta">
          <div className="landing-cta__inner">
            <p className="landing-section__label">START CLEAN</p>
            <h2 className="landing-section__title">Create your account and start with one clean workspace.</h2>
            <p className="landing-section__copy">
              Start with Google or an email sign-in link, connect your first account,
              and begin planning and publishing right away.
            </p>
            <div className="landing-actions">
              <Link className="landing-button landing-button--dark" href={ctaPrimaryHref}>
                {ctaPrimaryLabel}
              </Link>
              <Link className="landing-button landing-button--ghost" href={ctaSecondaryHref}>
                {ctaSecondaryLabel}
              </Link>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
