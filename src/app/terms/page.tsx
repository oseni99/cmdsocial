import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Terms of Service | CMD Social",
  description: "Terms of service for CMD Social.",
};

const sections = [
  {
    title: "Use of the service",
    body:
      "CMD Social is intended to help users create, schedule, publish, and inspect social content workflows. Users are responsible for the content they publish, the accounts they connect, and their compliance with the rules of each destination platform.",
  },
  {
    title: "Connected accounts",
    body:
      "By connecting a third-party platform account, the user authorizes CMD Social to perform the actions that account owner explicitly approves, such as reading account details, preparing media, and publishing content on the user's behalf.",
  },
  {
    title: "Acceptable behavior",
    body:
      "Users may not use CMD Social to violate platform policies, applicable law, intellectual property rights, privacy rights, or the rights of other people or businesses. Abuse, fraud, or harmful automated publishing behavior may result in suspension or termination of access.",
  },
  {
    title: "Service availability",
    body:
      "CMD Social works with third-party APIs and provider infrastructure, so some features depend on systems outside our control. We aim for reliability, but availability, publishing success, and platform-specific capabilities may change over time.",
  },
  {
    title: "Changes and termination",
    body:
      "We may update the service, supported platforms, limits, or workflows as the product evolves. We may also suspend or terminate access when necessary to protect the service, comply with legal obligations, or address abuse or security issues.",
  },
  {
    title: "Contact",
    body:
      "Questions about these terms should be directed to the primary support or business contact associated with CMD Social.",
  },
];

export default function TermsPage() {
  return (
    <main>
      <div className="shell workspace-page">
        <section className="hero">
          <div className="hero__content">
            <div className="hero__copy-wrap">
              <p className="hero__eyebrow">CMD Social</p>
              <h1 className="hero__title">Terms of Service</h1>
              <p className="hero__copy">
                These terms describe the basic rules for using CMD Social to manage,
                connect, and publish content across supported social platforms.
              </p>
              <div className="hero__actions">
                <Link className="button" href="/">
                  Back to overview
                </Link>
                <Link className="button--ghost" href="/privacy">
                  View privacy policy
                </Link>
              </div>
            </div>
            <div className="stats">
              <article className="stat">
                <p className="stat__title">Responsibility</p>
                <p className="stat__value">Users control their content</p>
                <p className="stat__copy">
                  The person connecting and publishing through the service remains
                  responsible for what gets posted.
                </p>
              </article>
              <article className="stat">
                <p className="stat__title">Reality</p>
                <p className="stat__value">Provider-dependent</p>
                <p className="stat__copy">
                  Some publishing capabilities depend on third-party APIs and can
                  change as those platforms evolve.
                </p>
              </article>
            </div>
          </div>
          <nav className="nav" aria-label="Legal navigation">
            <Link className="nav__link" href="/">
              Overview
            </Link>
            <Link className="nav__link" href="/privacy">
              Privacy
            </Link>
            <Link className="nav__link" href="/terms">
              Terms
            </Link>
          </nav>
        </section>

        <section className="panel section">
          <p className="section__eyebrow">Terms summary</p>
          <h2 className="section__title">The operating rules for using CMD Social</h2>
          <div className="table">
            {sections.map((section) => (
              <article className="table__row" key={section.title}>
                <div>
                  <h3 className="table__title">{section.title}</h3>
                </div>
                <p className="table__copy">{section.body}</p>
              </article>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
