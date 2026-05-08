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
    <main className="legal-page">
      <div className="legal-shell">
        <section className="legal-hero">
          <div className="legal-hero__glow" aria-hidden="true" />
          <p className="legal-hero__brand">CMD Social</p>
          <h1 className="legal-hero__title">Terms of Service</h1>
          <p className="legal-hero__copy">
            These terms describe the basic rules for using CMD Social to manage,
            connect, and publish content across supported social platforms.
          </p>
          <div className="legal-hero__actions">
            <Link className="legal-button legal-button--dark" href="/">
              Back to home
            </Link>
            <Link className="legal-button legal-button--ghost" href="/privacy">
              View privacy policy
            </Link>
          </div>
        </section>

        <nav className="legal-nav" aria-label="Legal navigation">
          <Link className="legal-nav__link" href="/">Home</Link>
          <Link className="legal-nav__link" href="/privacy">Privacy</Link>
          <Link className="legal-nav__link legal-nav__link--active" href="/terms">Terms</Link>
        </nav>

        <section className="legal-content">
          <div className="legal-content__header">
            <p className="legal-content__label">Terms summary</p>
            <h2 className="legal-content__title">The operating rules for using CMD Social</h2>
          </div>
          <div className="legal-sections">
            {sections.map((section) => (
              <article className="legal-section" key={section.title}>
                <h3 className="legal-section__title">{section.title}</h3>
                <p className="legal-section__body">{section.body}</p>
              </article>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
