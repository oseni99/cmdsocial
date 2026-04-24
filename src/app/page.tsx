import Link from "next/link";
import { redirect } from "next/navigation";

import { getCurrentSession } from "@/lib/auth/session";

const landingPrinciples = [
  {
    label: "Write once",
    title: "Start from the post, not the channel.",
    copy: "Write the main idea once, then adapt it for each platform instead of rewriting everything from scratch every time.",
  },
  {
    label: "Stay ready",
    title: "Keep your accounts ready before it is time to publish.",
    copy: "Connected accounts stay in one place, so you can spot a needed reconnect before a post gets blocked at the last minute.",
  },
  {
    label: "See the outcome",
    title: "Know what went live and what still needs follow-up.",
    copy: "Publishing history helps you see what was scheduled, what was published, and which posts still need attention without digging through logs.",
  },
];

const landingProof = [
  "Built around separate workspaces for brands, clients, and teams",
  "Google sign-in and email sign-in links built in",
  "Connected accounts, scheduled posts, and publishing history in one product",
];

const landingAudience = [
  "Creators running multiple channels",
  "Small social teams keeping work in one place",
  "Agencies managing client workspaces separately",
];

const supportedPlatforms = [
  { name: "TikTok", note: "Publish videos and photo posts from the same shared workflow." },
  { name: "YouTube", note: "Upload videos with privacy controls and optional playlist placement." },
  { name: "LinkedIn", note: "Publish professional updates from the same content workspace." },
  { name: "X", note: "Turn the same core post into a clean text-first version." },
  { name: "Threads", note: "Publish conversational text posts without leaving the shared workflow." },
  { name: "Facebook", note: "Schedule brand posts with the same connected-account model." },
];

const landingSteps = [
  {
    label: "Step 01",
    title: "Write the main post.",
    copy: "Start with the message you want to share before worrying about the platform version.",
  },
  {
    label: "Step 02",
    title: "Adapt it for each channel.",
    copy: "Change the wording, media, or settings only where a platform really needs something different.",
  },
  {
    label: "Step 03",
    title: "Schedule it from the right workspace.",
    copy: "Your accounts, team, and publishing history stay organized around the brand or client that owns the work.",
  },
];

const landingSignals = [
  "Write the main post once",
  "Tailor it per platform only where needed",
  "Keep accounts connected and publishing visible",
];

export const dynamic = "force-dynamic";

export default async function Home() {
  const session = await getCurrentSession();

  if (session) {
    redirect("/dashboard");
  }

  return (
    <main className="landing-main">
      <div className="landing-shell">
        <section className="landing-hero">
          <header className="landing-nav" aria-label="Landing page header">
            <Link className="landing-wordmark" href="/">
              CMD Social
            </Link>
            <div className="landing-nav__actions">
              <Link className="landing-link" href="/login">
                Log in
              </Link>
              <Link className="landing-button landing-button--dark" href="/signup">
                Get started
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
              <Link className="landing-button landing-button--dark" href="/signup">
                Start your workspace
              </Link>
              <Link className="landing-button landing-button--ghost" href="/login">
                Log in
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
              <article className="landing-card landing-card--audience" key={item}>
                <h3 className="landing-card__title">{item}</h3>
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
                  <span className="landing-platform__badge">{platform.name}</span>
                </div>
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
              <h3 className="landing-card__title">Invite teammates without losing control.</h3>
              <p className="landing-card__copy">
                Bring the right people into the workspace, keep account access scoped
                correctly, and let everyone work from the same publishing plan.
              </p>
            </article>
            <article className="landing-card landing-card--feature">
              <p className="landing-card__label">PUBLISHING CLARITY</p>
              <h3 className="landing-card__title">See what happened after you hit schedule.</h3>
              <p className="landing-card__copy">
                Publishing history helps you see what was sent, what is still queued,
                and what needs a reconnect or follow-up.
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
              <Link className="landing-button landing-button--dark" href="/signup">
                Start your workspace
              </Link>
              <Link className="landing-button landing-button--ghost" href="/login">
                Log in
              </Link>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
