import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy Policy | CMD Social",
  description: "Privacy policy for CMD Social.",
};

const sections = [
  {
    title: "Information we collect",
    body:
      "CMD Social stores the information needed to help users create, schedule, publish, and debug social content. This can include account profile details returned by connected providers, publishing metadata, media references, audit history, and product usage information needed to keep the service reliable.",
  },
  {
    title: "How we use information",
    body:
      "We use this information to operate the product, connect social accounts, publish requested content, troubleshoot delivery issues, improve reliability, and communicate important account or publishing status changes.",
  },
  {
    title: "Third-party providers",
    body:
      "When a user connects a platform like TikTok, Meta, X, LinkedIn, Instagram, or Threads, CMD Social receives and stores the authorization and account data required to perform the actions the user approved. Each provider's own terms and privacy rules also apply.",
  },
  {
    title: "Data retention",
    body:
      "We keep connected-account, content, publication, and audit data for as long as it is reasonably needed to operate the service, support users, comply with legal obligations, and investigate delivery or security issues.",
  },
  {
    title: "Security",
    body:
      "We take reasonable administrative, technical, and operational steps to protect account tokens, publishing metadata, and related workspace data. No system can be guaranteed perfectly secure, but protecting user data is a core product responsibility.",
  },
  {
    title: "Contact",
    body:
      "For privacy questions, data requests, or security concerns, contact CMD Social through the primary support or business contact associated with the service.",
  },
];

export default function PrivacyPage() {
  return (
    <main>
      <div className="shell workspace-page">
        <section className="hero">
          <div className="hero__content">
            <div className="hero__copy-wrap">
              <p className="hero__eyebrow">CMD Social</p>
              <h1 className="hero__title">Privacy Policy</h1>
              <p className="hero__copy">
                This page explains, at a high level, how CMD Social collects, uses,
                and protects the information needed to power connected-account content
                publishing.
              </p>
              <div className="hero__actions">
                <Link className="button" href="/">
                  Back to overview
                </Link>
                <Link className="button--ghost" href="/terms">
                  View terms
                </Link>
              </div>
            </div>
            <div className="stats">
              <article className="stat">
                <p className="stat__title">Purpose</p>
                <p className="stat__value">Operate publishing safely</p>
                <p className="stat__copy">
                  Data is used to connect accounts, schedule posts, publish content,
                  and debug delivery outcomes.
                </p>
              </article>
              <article className="stat">
                <p className="stat__title">Scope</p>
                <p className="stat__value">Workspace + provider data</p>
                <p className="stat__copy">
                  The service stores the minimum account, content, media, and audit
                  information needed to run reliably.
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
          <p className="section__eyebrow">Policy summary</p>
          <h2 className="section__title">How CMD Social handles user and provider data</h2>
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
