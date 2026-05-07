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
    <main className="legal-page">
      <div className="legal-shell">
        <section className="legal-hero">
          <div className="legal-hero__glow" aria-hidden="true" />
          <p className="legal-hero__brand">CMD Social</p>
          <h1 className="legal-hero__title">Privacy Policy</h1>
          <p className="legal-hero__copy">
            This page explains how CMD Social collects, uses, and protects the
            information needed to power connected-account content publishing.
          </p>
          <div className="legal-hero__actions">
            <Link className="legal-button legal-button--dark" href="/">
              Back to home
            </Link>
            <Link className="legal-button legal-button--ghost" href="/terms">
              View terms
            </Link>
          </div>
        </section>

        <nav className="legal-nav" aria-label="Legal navigation">
          <Link className="legal-nav__link" href="/">Home</Link>
          <Link className="legal-nav__link legal-nav__link--active" href="/privacy">Privacy</Link>
          <Link className="legal-nav__link" href="/terms">Terms</Link>
        </nav>

        <section className="legal-content">
          <div className="legal-content__header">
            <p className="legal-content__label">Policy summary</p>
            <h2 className="legal-content__title">How CMD Social handles user and provider data</h2>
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
