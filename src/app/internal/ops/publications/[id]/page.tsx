import Link from "next/link";

import { getPublicationInspectorState } from "@/lib/publishing/ops";

export const dynamic = "force-dynamic";

type PublicationInspectorPageProps = {
  params: Promise<{
    id: string;
  }>;
};

function formatDate(date: Date | null) {
  if (!date) {
    return "Not set";
  }

  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function formatJson(value: unknown) {
  return JSON.stringify(value ?? {}, null, 2);
}

function formatReasonCode(reasonCode: string) {
  return reasonCode
    .split("_")
    .filter(Boolean)
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(" ");
}

function getTransitionLabel(event: { fromStatus: string | null; toStatus: string }) {
  if (!event.fromStatus || event.fromStatus === event.toStatus) {
    return event.toStatus;
  }

  return `${event.fromStatus} → ${event.toStatus}`;
}

function getBodyPreview(body: string, maxLength = 120) {
  const normalized = body.replace(/\s+/g, " ").trim();

  if (!normalized) {
    return "No body";
  }

  if (normalized.length <= maxLength) {
    return normalized;
  }

  return `${normalized.slice(0, maxLength - 1).trimEnd()}…`;
}

export default async function PublicationInspectorPage({
  params,
}: PublicationInspectorPageProps) {
  const resolvedParams = await params;
  const publicationId = Number(resolvedParams.id);

  if (!Number.isInteger(publicationId) || publicationId <= 0) {
    return (
      <main className="publishing-page">
        <section className="publishing-page__shell">
          <div className="publishing-page__header-card">
            <p className="publishing-page__eyebrow">Internal Ops</p>
            <h1>Publication inspector</h1>
            <p className="publishing-page__intro">
              The publication id in the URL is invalid.
            </p>
          </div>
        </section>
      </main>
    );
  }

  const state = await getPublicationInspectorState(publicationId);

  if (state.status === "not_found") {
    return (
      <main className="publishing-page">
        <section className="publishing-page__shell">
          <div className="publishing-page__header-card">
            <p className="publishing-page__eyebrow">Internal Ops</p>
            <h1>Publication inspector</h1>
            <p className="publishing-page__intro">
              Publication #{publicationId} was not found in the default workspace.
            </p>
            <Link className="publishing-page__primary-link" href="/publishing">
              Back to Publishing
            </Link>
          </div>
        </section>
      </main>
    );
  }

  const { publication, attempts, events, webhookDeliveries, workspace } = state;
  const displayTitle = publication.titleSnapshot?.trim()
    || publication.contentItemTitle?.trim()
    || getBodyPreview(publication.bodySnapshot);

  return (
    <main className="publishing-page">
      <section className="publishing-page__shell">
        <div className="publishing-page__header-card">
          <p className="publishing-page__eyebrow">Internal Ops</p>
          <h1>Publication inspector</h1>
          <p className="publishing-page__intro">
            Read-only ops view for one publication, scoped to workspace{" "}
            <strong>{workspace.name}</strong>.
          </p>
          <div className="publishing-page__header-actions">
            <Link className="publishing-page__primary-link" href="/publishing">
              Back to Publishing
            </Link>
            <Link
              className="publishing-page__secondary-link"
              href={`/content/${publication.contentItemId}`}
            >
              Open content
            </Link>
          </div>
        </div>

        <article className="publication-card publication-card--ops">
          <header className="publication-card__header">
            <div>
              <p className="publication-card__platform">
                {publication.variantPlatform} via {publication.accountLabel}
              </p>
              <h2>{displayTitle}</h2>
              <p className="publication-card__body">{getBodyPreview(publication.bodySnapshot)}</p>
            </div>
            <span className={`publication-card__status publication-card__status--${publication.status}`}>
              {publication.status}
            </span>
          </header>

          <div className="ops-grid">
            <section className="publication-card__section">
              <h3>Summary</h3>
              <dl className="ops-key-values">
                <div><dt>Publication ID</dt><dd>{publication.id}</dd></div>
                <div><dt>Content ID</dt><dd>{publication.contentItemId}</dd></div>
                <div><dt>Variant ID</dt><dd>{publication.variantId}</dd></div>
                <div><dt>Platform</dt><dd>{publication.variantPlatform}</dd></div>
                <div><dt>Scheduled</dt><dd>{formatDate(publication.scheduledFor)}</dd></div>
                <div><dt>Published</dt><dd>{formatDate(publication.publishedAt)}</dd></div>
                <div><dt>External post ID</dt><dd>{publication.externalPostId ?? "Not set"}</dd></div>
                <div><dt>Retries used</dt><dd>{publication.retryCount}</dd></div>
                <div><dt>Last error code</dt><dd>{publication.lastErrorCode ?? "Not set"}</dd></div>
              </dl>
            </section>

            <section className="publication-card__section">
              <h3>Connection context</h3>
              <dl className="ops-key-values">
                <div><dt>Connected account</dt><dd>{publication.accountLabel}</dd></div>
                <div><dt>Account status</dt><dd>{publication.accountStatus}</dd></div>
                <div><dt>Platform account ID</dt><dd>{publication.platformAccountId}</dd></div>
                <div><dt>Handle</dt><dd>{publication.platformHandle ?? "Not set"}</dd></div>
                <div><dt>Authorization provider</dt><dd>{publication.authorizationProvider}</dd></div>
                <div><dt>Authorization status</dt><dd>{publication.authorizationStatus}</dd></div>
                <div><dt>Processing worker</dt><dd>{publication.processingWorkerId ?? "Not set"}</dd></div>
                <div><dt>Prepared at</dt><dd>{formatDate(publication.preparedAt)}</dd></div>
              </dl>
            </section>
          </div>

          <section className="publication-card__section">
            <h3>Recent publication events</h3>
            {events.length === 0 ? (
              <p className="publication-card__empty">No publication events recorded.</p>
            ) : (
              <div className="publication-card__event-list">
                {events.map((event) => (
                  <article className="publication-card__event" key={event.id}>
                    <div className="publication-card__event-header">
                      <span className="publication-card__event-transition">
                        {getTransitionLabel(event)}
                      </span>
                      <span className="publication-card__event-reason">
                        {formatReasonCode(event.reasonCode)}
                      </span>
                      <span>{formatDate(event.createdAt)}</span>
                    </div>
                    {event.reasonMessage ? (
                      <p className="publication-card__event-copy">{event.reasonMessage}</p>
                    ) : null}
                    <p className="publication-card__event-copy">
                      Actor: {event.actorType}
                      {event.actorId ? ` · ${event.actorId}` : ""}
                    </p>
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="publication-card__section">
            <h3>Publish attempts</h3>
            {attempts.length === 0 ? (
              <p className="publication-card__empty">No publish attempts recorded.</p>
            ) : (
              <div className="publication-card__event-list">
                {attempts.map((attempt) => (
                  <article className="publication-card__event" key={attempt.id}>
                    <div className="publication-card__event-header">
                      <span className="publication-card__event-transition">
                        Attempt #{attempt.attemptNumber}
                      </span>
                      <span className="publication-card__event-reason">{attempt.result}</span>
                      <span>{formatDate(attempt.startedAt)}</span>
                    </div>
                    <p className="publication-card__event-copy">
                      Worker: {attempt.workerId}
                    </p>
                    {attempt.errorCode || attempt.errorMessage ? (
                      <p className="publication-card__event-copy">
                        {attempt.errorCode ?? "error"}: {attempt.errorMessage ?? "No message"}
                      </p>
                    ) : null}
                    {attempt.platformResponse ? (
                      <pre className="ops-json-block">{formatJson(attempt.platformResponse)}</pre>
                    ) : null}
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="publication-card__section">
            <h3>Matched webhook deliveries</h3>
            {webhookDeliveries.length === 0 ? (
              <p className="publication-card__empty">
                No matching provider webhook deliveries were found for this publication.
              </p>
            ) : (
              <div className="publication-card__event-list">
                {webhookDeliveries.map((webhook) => (
                  <article className="publication-card__event" key={webhook.id}>
                    <div className="publication-card__event-header">
                      <span className="publication-card__event-transition">
                        {webhook.provider} / {webhook.providerObject ?? "unknown"}
                      </span>
                      <span className="publication-card__event-reason">{webhook.status}</span>
                      <span>{formatDate(webhook.receivedAt)}</span>
                    </div>
                    <p className="publication-card__event-copy">
                      matched {webhook.matchedCount} · updated {webhook.updatedCount} · confirmed{" "}
                      {webhook.confirmedCount}
                    </p>
                    {webhook.errorCode || webhook.errorMessage ? (
                      <p className="publication-card__event-copy">
                        {webhook.errorCode ?? "error"}: {webhook.errorMessage ?? "No message"}
                      </p>
                    ) : null}
                    <pre className="ops-json-block">{formatJson(webhook.metadata)}</pre>
                  </article>
                ))}
              </div>
            )}
          </section>
        </article>
      </section>
    </main>
  );
}
