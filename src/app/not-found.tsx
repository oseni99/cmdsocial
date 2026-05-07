import Link from "next/link";

export default function NotFoundPage() {
  return (
    <main className="not-found-page">
      <section className="not-found-panel" aria-labelledby="not-found-title">
        <p className="not-found-panel__eyebrow">Page not found</p>
        <h1 className="not-found-panel__title" id="not-found-title">
          This page does not exist
        </h1>
        <p className="not-found-panel__copy">
          The link may be incorrect, or the page may have moved. Head back to your workspace and
          keep going from there.
        </p>
        <div className="not-found-panel__actions">
          <Link className="button" href="/dashboard">
            Go to Dashboard
          </Link>
          <Link className="button--ghost" href="/content">
            Go to Content
          </Link>
        </div>
      </section>
    </main>
  );
}
