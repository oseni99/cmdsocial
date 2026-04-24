"use client";

import Link from "next/link";

type GlobalErrorProps = {
  error: Error & { digest?: string };
  reset: () => void;
};

function isDatabaseUnavailableMessage(message: string) {
  return message.includes("Database unavailable.");
}

export default function GlobalError({ error, reset }: GlobalErrorProps) {
  const databaseUnavailable = isDatabaseUnavailableMessage(error.message);

  return (
    <html lang="en">
      <body>
        <main className="landing-main">
          <div className="landing-shell">
            <section className="landing-hero landing-hero--compact">
              <header className="landing-nav" aria-label="Error page header">
                <Link className="landing-wordmark" href="/">
                  CMD Social
                </Link>
              </header>

              <div className="landing-hero__content landing-hero__content--compact">
                <div className="landing-kicker">
                  {databaseUnavailable ? "TEMPORARILY UNAVAILABLE" : "SOMETHING WENT WRONG"}
                </div>
                <h1 className="landing-title">
                  {databaseUnavailable
                    ? "CMD Social cannot reach the database right now."
                    : "We hit a problem loading this page."}
                </h1>
                <p className="landing-copy">
                  {databaseUnavailable
                    ? error.message
                    : "Try again in a moment. If the problem keeps showing up, reload the app or head back to the home page."}
                </p>
                <div className="landing-actions">
                  <button className="landing-button landing-button--dark" onClick={() => reset()} type="button">
                    Try again
                  </button>
                  <Link className="landing-button landing-button--ghost" href="/">
                    Go home
                  </Link>
                </div>
              </div>
            </section>
          </div>
        </main>
      </body>
    </html>
  );
}
