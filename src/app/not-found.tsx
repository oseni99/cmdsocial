import Link from "next/link";

export default function NotFoundPage() {
  return (
    <main className="not-found-page">
      <div className="not-found-panel" aria-labelledby="not-found-title">
        <p className="not-found-panel__code">404</p>
        <h1 className="not-found-panel__title" id="not-found-title">
          Page not found.
        </h1>
        <p className="not-found-panel__copy">
          The link may be incorrect, or the page may have been moved.
        </p>
        <div className="not-found-panel__actions">
          <Link className="not-found-panel__button not-found-panel__button--primary" href="/dashboard">
            Go to dashboard
          </Link>
          <Link className="not-found-panel__button not-found-panel__button--ghost" href="/">
            Back to home
          </Link>
        </div>
      </div>
    </main>
  );
}
