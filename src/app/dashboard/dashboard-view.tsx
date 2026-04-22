import Link from "next/link";

import { getFirstRunChecklist, getFirstRunGuidance } from "@/lib/onboarding/first-run";

const dashboardAreas = [
  {
    title: "Content",
    copy: "Write the main post once, then tailor it for each platform without losing the original idea.",
    href: "/content",
    action: "Open content",
  },
  {
    title: "Publishing",
    copy: "Schedule posts, see what already went live, and quickly spot anything that still needs attention.",
    href: "/publishing",
    action: "Open publishing",
  },
  {
    title: "Connections",
    copy: "Connect the channels you publish to and keep them ready so posting stays smooth.",
    href: "/connections",
    action: "Open connections",
  },
];

export function DashboardView({
  firstRunChecklist,
  firstRunGuidance,
}: {
  firstRunChecklist: ReturnType<typeof getFirstRunChecklist> | null;
  firstRunGuidance: ReturnType<typeof getFirstRunGuidance> | null;
}) {
  const checklistComplete = firstRunChecklist
    ? firstRunChecklist.every((item) => item.complete)
    : false;

  return (
    <main>
      <div className="shell">
        <section className="hero">
          <div className="hero__content">
            <div className="hero__copy-wrap">
              <p className="hero__eyebrow">Dashboard</p>
              <h1 className="hero__title">Keep your next post moving.</h1>
              <p className="hero__copy">
                This is your home base for the next action that matters most: write the
                post, connect the right account, schedule it, and come back here to
                see what happened.
              </p>
              <div className="hero__actions">
                <Link className="button" href="/content">
                  Create a post
                </Link>
                <Link className="button--ghost" href="/publishing">
                  View publishing
                </Link>
                <Link className="button--ghost" href="/connections">
                  Connect accounts
                </Link>
              </div>
            </div>
          </div>
        </section>

        {firstRunGuidance ? (
          <section className="panel feedback-banner">
            <p className="feedback-banner__title">{firstRunGuidance.title}</p>
            <p className="feedback-banner__copy">{firstRunGuidance.copy}</p>
            <div className="action-row">
              <Link className="button" href={firstRunGuidance.primaryAction.href}>
                {firstRunGuidance.primaryAction.label}
              </Link>
              {firstRunGuidance.secondaryAction ? (
                <Link className="button--ghost" href={firstRunGuidance.secondaryAction.href}>
                  {firstRunGuidance.secondaryAction.label}
                </Link>
              ) : null}
            </div>
          </section>
        ) : null}

        {firstRunChecklist && !checklistComplete ? (
          <section className="panel section">
            <p className="section__eyebrow">Getting started</p>
            <h2 className="section__title">Work through the first publishing path</h2>
            <p className="section__copy">
              Most teams start the same way: name the workspace, connect an account,
              create the first post, and send the first scheduled post out.
            </p>
            <div className="account-checklist">
              {firstRunChecklist.map((item) => (
                <Link className="account-choice" href={item.href} key={item.id}>
                  <input checked={item.complete} readOnly type="checkbox" />
                  <div className="account-choice__body">
                    <span className="account-choice__label">{item.label}</span>
                    <span className="account-choice__meta">{item.meta}</span>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        ) : null}

        {checklistComplete ? (
          <section className="panel feedback-banner">
            <p className="feedback-banner__title">Your workspace is set up and ready to publish.</p>
            <p className="feedback-banner__copy">
              You already have the basics in place. The next best move is usually to create
              the next post or review what is already scheduled.
            </p>
            <div className="action-row">
              <Link className="button" href="/content">
                Create a post
              </Link>
              <Link className="button--ghost" href="/publishing">
                Open publishing
              </Link>
            </div>
          </section>
        ) : null}

        <section className="panel section" id="workspace">
          <p className="section__eyebrow">Go next</p>
          <h2 className="section__title">The places you will use most</h2>
          <p className="section__copy">
            Most days, your team only needs three places: where posts are written,
            where accounts are connected, and where publishing is reviewed.
          </p>
          <div className="grid">
            {dashboardAreas.map((area) => (
              <article className="card" key={area.title}>
                <h3 className="card__title">{area.title}</h3>
                <p className="card__copy">{area.copy}</p>
                <div className="content-card__actions">
                  <Link className="button--ghost" href={area.href}>
                    {area.action}
                  </Link>
                </div>
              </article>
            ))}
          </div>
          <div className="content-card__actions" style={{ marginTop: "1rem" }}>
            <div className="action-cluster">
              <Link className="button--ghost" href="/ideas">
                Open ideas
              </Link>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
