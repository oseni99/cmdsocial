import Link from "next/link";

import {
  cancelPublication,
  reschedulePublication,
  retryPublicationNow,
} from "@/app/publishing/actions";
import {
  getQueueWorkerHeartbeatStatus,
  getQueueWorkerHealthSummary,
} from "@/lib/publishing/queue";
import { getQueueWorkspaceState } from "@/lib/publishing/queries";

export const dynamic = "force-dynamic";

type PublishingPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

type ReadyPublishingState = Extract<
  Awaited<ReturnType<typeof getQueueWorkspaceState>>,
  { status: "ready" }
>;

type PublicationItem = ReadyPublishingState["items"][number];
type WorkerHealthSummary = Awaited<ReturnType<typeof getQueueWorkerHealthSummary>>;
type WorkerHeartbeatStatus = Awaited<ReturnType<typeof getQueueWorkerHeartbeatStatus>>;

type PublishingStatusFilter =
  | "all"
  | "scheduled"
  | "published"
  | "canceled"
  | "needs_attention"
  | "reconnect_needed";

const PUBLISHING_FILTERS: Array<{
  id: PublishingStatusFilter;
  label: string;
}> = [
  { id: "all", label: "All" },
  { id: "scheduled", label: "Scheduled" },
  { id: "published", label: "Published" },
  { id: "canceled", label: "Canceled" },
  { id: "needs_attention", label: "Needs attention" },
  { id: "reconnect_needed", label: "Reconnect needed" },
];

function getFirstNonEmptyValue(values: Array<string | null | undefined>) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }

  return null;
}

function getBodyPreview(body: string | null | undefined, maxLength = 72) {
  const normalizedBody = body?.replace(/\s+/g, " ").trim();

  if (!normalizedBody) {
    return null;
  }

  if (normalizedBody.length <= maxLength) {
    return normalizedBody;
  }

  return `${normalizedBody.slice(0, maxLength - 1).trimEnd()}…`;
}

export function getPublicationDisplayTitle(params: {
  variantTitle: string | null;
  contentItemTitle: string | null;
  variantBody: string;
}) {
  return (
    getFirstNonEmptyValue([params.variantTitle, params.contentItemTitle]) ??
    getBodyPreview(params.variantBody) ??
    "Untitled publication"
  );
}

export function shouldShowPublicationRetryAt(params: {
  attemptCount: number;
  nextRetryAt: Date | null;
}) {
  return params.attemptCount > 0 && params.nextRetryAt !== null;
}

function formatDate(date: Date | null) {
  if (!date) {
    return "Not set";
  }

  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function formatPublicationEventReasonCode(reasonCode: string) {
  return reasonCode
    .split("_")
    .filter(Boolean)
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(" ");
}

export function getPublicationEventTransitionLabel(event: {
  fromStatus: string | null;
  toStatus: string;
}) {
  if (!event.fromStatus) {
    return event.toStatus;
  }

  if (event.fromStatus === event.toStatus) {
    return event.toStatus;
  }

  return `${event.fromStatus} → ${event.toStatus}`;
}

function formatRelativeTime(date: Date | null) {
  if (!date) {
    return "Not seen yet";
  }

  const diffMs = date.getTime() - Date.now();
  const absDiffMs = Math.abs(diffMs);
  const rtf = new Intl.RelativeTimeFormat("en-US", { numeric: "auto" });

  if (absDiffMs < 60_000) {
    return rtf.format(Math.round(diffMs / 1000), "second");
  }

  if (absDiffMs < 60 * 60_000) {
    return rtf.format(Math.round(diffMs / 60_000), "minute");
  }

  if (absDiffMs < 24 * 60 * 60_000) {
    return rtf.format(Math.round(diffMs / (60 * 60_000)), "hour");
  }

  return rtf.format(Math.round(diffMs / (24 * 60 * 60_000)), "day");
}

function formatDateTimeLocal(date: Date | null) {
  if (!date) {
    return "";
  }

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");

  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

function getSingleParam(
  searchParams: Record<string, string | string[] | undefined>,
  key: string,
) {
  const value = searchParams[key];

  if (Array.isArray(value)) {
    return value[0];
  }

  return value;
}

function getPublishingStatusFilter(
  rawValue: string | undefined,
): PublishingStatusFilter {
  if (
    rawValue === "scheduled" ||
    rawValue === "published" ||
    rawValue === "canceled" ||
    rawValue === "needs_attention" ||
    rawValue === "reconnect_needed"
  ) {
    return rawValue;
  }

  return "all";
}

function matchesPublishingFilter(
  publication: PublicationItem,
  filter: PublishingStatusFilter,
) {
  switch (filter) {
    case "scheduled":
      return publication.status === "scheduled" || publication.status === "publishing";
    case "published":
      return publication.status === "published";
    case "canceled":
      return publication.status === "canceled";
    case "needs_attention":
      return (
        publication.status === "failed" || publication.status === "reconnect_needed"
      );
    case "reconnect_needed":
      return publication.status === "reconnect_needed";
    case "all":
    default:
      return true;
  }
}

function getFilterCount(items: PublicationItem[], filter: PublishingStatusFilter) {
  return items.filter((publication) => matchesPublishingFilter(publication, filter)).length;
}

function buildPublishingFilterHref(
  filter: PublishingStatusFilter,
  currentSearchParams: Record<string, string | string[] | undefined>,
) {
  const params = new URLSearchParams();

  if (filter !== "all") {
    params.set("status", filter);
  }

  const feedback = getSingleParam(currentSearchParams, "feedback");
  const message = getSingleParam(currentSearchParams, "message");

  if (feedback) {
    params.set("feedback", feedback);
  }

  if (message) {
    params.set("message", message);
  }

  const query = params.toString();

  return query ? `/publishing?${query}` : "/publishing";
}

function getPublishingSections(
  items: PublicationItem[],
  activeFilter: PublishingStatusFilter,
) {
  if (activeFilter !== "all") {
    const filteredItems = items.filter((publication) =>
      matchesPublishingFilter(publication, activeFilter),
    );

    const metadata = {
      all: {
        title: "All publications",
        copy: "Every scheduled, published, and attention-needed publication in one list.",
      },
      scheduled: {
        title: "Scheduled and in-progress publications",
        copy: "Upcoming posts and any deliveries the worker is actively moving through.",
      },
      published: {
        title: "Published posts",
        copy: "Posts that reached the platform successfully.",
      },
      canceled: {
        title: "Canceled posts",
        copy: "Posts you intentionally stopped before they could publish remain here for auditability.",
      },
      needs_attention: {
        title: "Posts that need attention",
        copy: "Failed and reconnect-needed publications that still need a fix.",
      },
      reconnect_needed: {
        title: "Reconnect-needed posts",
        copy: "Posts blocked because the connected account needs a fresh authorization.",
      },
    } satisfies Record<
      PublishingStatusFilter,
      {
        title: string;
        copy: string;
      }
    >;

    return [
      {
        id: activeFilter,
        title: metadata[activeFilter].title,
        copy: metadata[activeFilter].copy,
        items: filteredItems,
      },
    ];
  }

  return [
    {
      id: "needs_attention",
      title: "Needs attention",
      copy: "Failures and reconnect-needed posts stay at the top so the team can fix them fast.",
      items: items.filter(
        (publication) =>
          publication.status === "failed" || publication.status === "reconnect_needed",
      ),
    },
    {
      id: "scheduled",
      title: "Scheduled and publishing",
      copy: "These posts are queued for future delivery or currently being processed by the worker.",
      items: items.filter(
        (publication) =>
          publication.status === "scheduled" || publication.status === "publishing",
      ),
    },
    {
      id: "published",
      title: "Published",
      copy: "Posts that were delivered successfully remain here for history and auditing.",
      items: items.filter((publication) => publication.status === "published"),
    },
    {
      id: "canceled",
      title: "Canceled",
      copy: "These posts were intentionally stopped and can be rescheduled later if needed.",
      items: items.filter((publication) => publication.status === "canceled"),
    },
  ].filter((section) => section.items.length > 0);
}

function getPlatformResponseDetail(platformResponse: Record<string, unknown> | null) {
  if (!platformResponse) {
    return null;
  }

  const errors = platformResponse.errors;

  if (Array.isArray(errors) && errors[0] && typeof errors[0] === "object") {
    const firstError = errors[0] as Record<string, unknown>;

    return (
      (typeof firstError.detail === "string" && firstError.detail) ||
      (typeof firstError.title === "string" && firstError.title) ||
      (typeof firstError.type === "string" && firstError.type) ||
      null
    );
  }

  if (typeof platformResponse.error_description === "string") {
    return platformResponse.error_description;
  }

  if (typeof platformResponse.error === "string") {
    return platformResponse.error;
  }

  return null;
}

function getPublishingCardActions(publication: PublicationItem) {
  const actions: Array<{
    href: string;
    label: string;
    style: "primary" | "secondary";
  }> = [
    {
      href: `/content/${publication.contentItemId}`,
      label: "Open content",
      style: "secondary",
    },
    {
      href: `/internal/ops/publications/${publication.id}`,
      label: "Open ops view",
      style: "secondary",
    },
  ];

  if (
    publication.status === "reconnect_needed" ||
    publication.connectionStatus === "reconnect_needed" ||
    publication.authorizationStatus !== "active"
  ) {
    actions.push({
      href: `/connections?focusAccountId=${publication.connectedAccountId}`,
      label: "Reconnect account",
      style: "primary",
    });
  }

  return actions;
}

function getReconnectGuidance(publication: PublicationItem) {
  if (
    publication.status !== "reconnect_needed" &&
    publication.connectionStatus !== "reconnect_needed" &&
    publication.authorizationStatus === "active"
  ) {
    return null;
  }

  if (publication.authorizationStatus === "expired") {
    return `${publication.connectionLabel} needs a fresh ${publication.variantPlatform} login because the provider authorization expired. Reconnect that account in Connections, then retry or reschedule this publication.`;
  }

  if (
    publication.authorizationStatus === "revoked" ||
    publication.authorizationStatus === "error"
  ) {
    return `${publication.connectionLabel} lost its ${publication.variantPlatform} authorization. Reconnect that account in Connections before this publication can run again.`;
  }

  if (publication.connectionStatus === "reconnect_needed") {
    return `${publication.connectionLabel} is marked for reconnection, so this ${publication.variantPlatform} post is paused until that account is refreshed in Connections.`;
  }

  if (publication.status === "reconnect_needed") {
    return `This publication is waiting on a fresh ${publication.variantPlatform} connection for ${publication.connectionLabel}. Reconnect that account in Connections, then retry or reschedule it here.`;
  }

  return null;
}

function canReschedulePublication(publication: PublicationItem) {
  return (
    publication.status === "scheduled" ||
    publication.status === "failed" ||
    publication.status === "reconnect_needed" ||
    publication.status === "canceled"
  );
}

function canCancelPublication(publication: PublicationItem) {
  return (
    publication.status === "scheduled" ||
    publication.status === "failed" ||
    publication.status === "reconnect_needed"
  );
}

function getWorkerHealthHeadline(workerHealth: WorkerHealthSummary) {
  if (workerHealth.stalePublishing > 0) {
    return "Worker needs attention";
  }

  if (workerHealth.overdueScheduled > 0) {
    return "Worker has due work waiting";
  }

  if (workerHealth.publishingNow > 0) {
    return "Worker is actively publishing";
  }

  return "Worker looks healthy";
}

function getWorkerHealthCopy(workerHealth: WorkerHealthSummary) {
  if (workerHealth.stalePublishing > 0) {
    return "Some publications have been stuck in publishing long enough to look stale. Check the worker logs and the affected publication cards below.";
  }

  if (workerHealth.overdueScheduled > 0) {
    return "There are due publications waiting to be claimed. If this count stays elevated, the worker may be paused or falling behind.";
  }

  if (workerHealth.publishingNow > 0) {
    return "The worker is actively moving publications through provider delivery right now.";
  }

  return "No overdue or stale publications are visible right now, so the queue looks clear from the database side.";
}

function getWorkerHeartbeatTitle(workerHeartbeat: WorkerHeartbeatStatus) {
  if (workerHeartbeat.activeWorkerCount > 0) {
    return `${workerHeartbeat.activeWorkerCount} active worker${
      workerHeartbeat.activeWorkerCount === 1 ? "" : "s"
    }`;
  }

  if (workerHeartbeat.lastSeenAt) {
    return "No active worker heartbeat";
  }

  return "No worker heartbeat recorded yet";
}

function getWorkerRuntimeStatus(workerHeartbeat: WorkerHeartbeatStatus) {
  if (workerHeartbeat.activeWorkerCount > 0) {
    return "Active";
  }

  if (workerHeartbeat.lastSeenAt) {
    return "Not running";
  }

  return "Not started";
}

function getWorkerHeartbeatCopy(workerHeartbeat: WorkerHeartbeatStatus) {
  if (!workerHeartbeat.lastSeenAt) {
    return "Start the publication worker to begin recording explicit liveness data here.";
  }

  const staleCopy =
    workerHeartbeat.staleWorkerCount > 0
      ? ` ${workerHeartbeat.staleWorkerCount} stale worker row${
          workerHeartbeat.staleWorkerCount === 1 ? " remains" : "s remain"
        } from older runs.`
      : "";

  return `Last heartbeat ${formatRelativeTime(workerHeartbeat.lastSeenAt)} from ${
    workerHeartbeat.latestWorkerId ?? "the worker"
  }.${staleCopy}`;
}

function getWorkerActionGuidance(params: {
  workerHealth: WorkerHealthSummary;
  workerHeartbeat: WorkerHeartbeatStatus;
}) {
  if (params.workerHeartbeat.activeWorkerCount > 0) {
    if (params.workerHealth.overdueScheduled > 0) {
      return "The worker is alive, but due publications are still waiting. If this count does not fall on the next pass, check worker logs for a stuck provider or claim issue.";
    }

    return "The worker is running and no immediate operator action is needed.";
  }

  if (params.workerHealth.overdueScheduled > 0) {
    return "Due publications are waiting with no active worker heartbeat. Start the worker before those posts can move forward.";
  }

  if (params.workerHeartbeat.lastSeenAt) {
    return "No active worker is running right now. That is okay if nothing is due, but scheduled posts will wait until the worker starts again.";
  }

  return "No worker heartbeat has been recorded yet. Start the worker once you want scheduled posts to begin processing automatically.";
}

export default async function PublishingPage({ searchParams }: PublishingPageProps) {
  const resolvedSearchParams = (await searchParams) ?? {};
  const state = await getQueueWorkspaceState();
  const feedback = getSingleParam(resolvedSearchParams, "feedback");
  const message = getSingleParam(resolvedSearchParams, "message");
  const activeFilter = getPublishingStatusFilter(
    getSingleParam(resolvedSearchParams, "status"),
  );
  const activeFilterLabel =
    PUBLISHING_FILTERS.find((filter) => filter.id === activeFilter)?.label ?? "All";
  const workerHealth =
    state.status === "ready" ? await getQueueWorkerHealthSummary(state.workspace.id) : null;
  const workerHeartbeat =
    state.status === "ready" ? await getQueueWorkerHeartbeatStatus() : null;

  return (
    <main>
      <div className="shell workspace-page">
        <section className="hero">
          <div className="hero__content">
            <div className="hero__copy-wrap">
              <p className="hero__eyebrow">Publishing</p>
              <h1 className="hero__title">Track every scheduled post and its latest delivery state.</h1>
              <p className="hero__copy">
                Scheduled publications now run through the background worker. This page is
                for visibility: what is scheduled, what published, and what needs attention.
              </p>
            </div>
            <div className="stats">
              <article className="stat">
                <p className="stat__title">Due now</p>
                <p className="stat__value">{state.status === "ready" ? state.summary.dueNow : 0}</p>
                <p className="stat__copy">Items the worker can claim on its next pass.</p>
              </article>
              <article className="stat">
                <p className="stat__title">Scheduled</p>
                <p className="stat__value">
                  {state.status === "ready" ? state.summary.scheduled : 0}
                </p>
                <p className="stat__copy">Future publications waiting for their scheduled time.</p>
              </article>
              <article className="stat">
                <p className="stat__title">Needs attention</p>
                <p className="stat__value">{state.status === "ready" ? state.summary.failed : 0}</p>
                <p className="stat__copy">Failed or reconnect-needed deliveries stay visible here.</p>
              </article>
            </div>
          </div>
          <nav className="nav" aria-label="Workspace navigation">
            <Link className="nav__link" href="/">
              Overview
            </Link>
            <Link className="nav__link" href="/ideas">
              Ideas
            </Link>
            <Link className="nav__link" href="/content">
              Content
            </Link>
            <Link className="nav__link" href="/publishing">
              Publishing
            </Link>
            <Link className="nav__link" href="/connections">
              Connections
            </Link>
          </nav>
        </section>

        {message ? (
          <section
            className={`panel feedback-banner ${
              feedback === "error" ? "feedback-banner--error" : "feedback-banner--success"
            }`}
          >
            <p className="feedback-banner__title">
              {feedback === "error" ? "Publishing needs attention" : "Publishing updated"}
            </p>
            <p className="feedback-banner__copy">{message}</p>
          </section>
        ) : null}

        <section className="panel section">
          <div className="split-layout split-layout--top">
            <div>
              <p className="section__eyebrow">Publishing history</p>
              <h2 className="section__title form-card__title">Publications and their latest attempts</h2>
              <p className="section__copy">
                Schedule from a content item, then come here to watch it move through scheduled,
                published, failed, or reconnect-needed states.
              </p>
            </div>
            {state.status === "ready" ? (
              <div className="platform-tabs" aria-label="Publishing filters">
                {PUBLISHING_FILTERS.map((filter) => (
                  <Link
                    key={filter.id}
                    className={`platform-tab ${
                      activeFilter === filter.id ? "platform-tab--active" : ""
                    }`}
                    href={buildPublishingFilterHref(filter.id, resolvedSearchParams)}
                  >
                    {filter.label} {getFilterCount(state.items, filter.id)}
                  </Link>
                ))}
              </div>
            ) : (
              <div className="content-library__summary">
                <span className="content-summary-pill">Background worker</span>
                <span className="content-summary-pill">Attempt history</span>
                <span className="content-summary-pill">Retry visibility</span>
              </div>
            )}
          </div>

          {workerHealth ? (
            <div className="list-stack publishing-health">
              <div className="publishing-health__header">
                <div>
                  <p className="section__eyebrow">Worker health</p>
                  <p className="section__copy publishing-health__copy">
                    {getWorkerHealthHeadline(workerHealth)} {getWorkerHealthCopy(workerHealth)}
                  </p>
                  {workerHeartbeat ? (
                    <p className="section__copy publishing-health__copy">
                      {getWorkerHeartbeatTitle(workerHeartbeat)}.{" "}
                      {getWorkerHeartbeatCopy(workerHeartbeat)}
                    </p>
                  ) : null}
                </div>
                <div className="content-library__summary">
                  <span className="content-summary-pill">
                    {workerHealth.stalePublishing > 0 ? "Needs attention" : "Healthy"}
                  </span>
                  <span className="content-summary-pill">Concurrency-backed</span>
                  {workerHeartbeat ? (
                    <span className="content-summary-pill">
                      Worker status {getWorkerRuntimeStatus(workerHeartbeat)}
                    </span>
                  ) : null}
                  {workerHeartbeat ? (
                    <span className="content-summary-pill">
                      Active workers {workerHeartbeat.activeWorkerCount}
                    </span>
                  ) : null}
                </div>
              </div>
              <div className="stats">
                <article className="stat">
                  <p className="stat__title">Ready to claim</p>
                  <p className="stat__value">{workerHealth.overdueScheduled}</p>
                  <p className="stat__copy">Due publications waiting for the next worker pass.</p>
                </article>
                <article className="stat">
                  <p className="stat__title">Publishing now</p>
                  <p className="stat__value">{workerHealth.publishingNow}</p>
                  <p className="stat__copy">Rows currently claimed by an active worker loop.</p>
                </article>
                <article className="stat">
                  <p className="stat__title">Stale claims</p>
                  <p className="stat__value">{workerHealth.stalePublishing}</p>
                  <p className="stat__copy">
                    Publishing rows older than the stale-claim window.
                  </p>
                </article>
                <article className="stat">
                  <p className="stat__title">Blocked posts</p>
                  <p className="stat__value">
                    {workerHealth.reconnectNeeded + workerHealth.failed}
                  </p>
                  <p className="stat__copy">
                    Reconnect-needed or failed publications waiting on intervention.
                  </p>
                </article>
              </div>
              {workerHeartbeat ? (
                <>
                  <div className="attempt-panel">
                    <p className="attempt-panel__title">Worker status</p>
                    <p className="table__subcopy">
                      {getWorkerActionGuidance({
                        workerHealth,
                        workerHeartbeat,
                      })}
                    </p>
                  </div>
                  <div className="metadata-grid">
                    <p className="table__subcopy">
                      Last seen: {formatDate(workerHeartbeat.lastSeenAt)} (
                      {formatRelativeTime(workerHeartbeat.lastSeenAt)})
                    </p>
                    <p className="table__subcopy">
                      Latest worker: {workerHeartbeat.latestWorkerId ?? "Not recorded"}
                    </p>
                    <p className="table__subcopy">
                      Latest config:{" "}
                      {workerHeartbeat.latestWorkerConfig
                        ? `limit ${workerHeartbeat.latestWorkerConfig.limit}, concurrency ${workerHeartbeat.latestWorkerConfig.concurrency}, poll ${workerHeartbeat.latestWorkerConfig.pollIntervalMs}ms`
                        : "Not recorded"}
                    </p>
                    <p className="table__subcopy">
                      Inactive worker rows: {workerHeartbeat.staleWorkerCount}
                    </p>
                  </div>
                </>
              ) : null}
            </div>
          ) : null}

          {state.status !== "ready" ? (
            <div className="empty-state">
              <p className="table__copy">{state.message}</p>
            </div>
          ) : state.items.length === 0 ? (
            <div className="empty-state">
              <p className="table__copy">
                No publications yet. Schedule a post from{" "}
                <Link href="/content">Content</Link> to start building publishing history.
              </p>
            </div>
          ) : (
            <div className="list-stack">
              <div className="publishing-toolbar">
                <div>
                  <p className="section__eyebrow">Current view</p>
                  <p className="section__copy publishing-health__copy">
                    {activeFilterLabel} showing{" "}
                    {getFilterCount(state.items, activeFilter)} publication
                    {getFilterCount(state.items, activeFilter) === 1 ? "" : "s"}.
                  </p>
                </div>
                <div className="content-library__summary">
                  <span className="content-summary-pill">
                    Total {state.items.length}
                  </span>
                  <span className="content-summary-pill content-summary-pill--ready">
                    Published {getFilterCount(state.items, "published")}
                  </span>
                  <span className="content-summary-pill content-summary-pill--draft">
                    Scheduled {getFilterCount(state.items, "scheduled")}
                  </span>
                  <span className="content-summary-pill content-summary-pill--archived">
                    Attention {getFilterCount(state.items, "needs_attention")}
                  </span>
                </div>
              </div>
              {getPublishingSections(state.items, activeFilter).map((section) => (
                <section className="list-stack" key={section.id}>
                  <div className="publishing-section__header">
                    <div>
                      <p className="section__eyebrow">{section.title}</p>
                      <p className="section__copy">
                        {section.copy} Showing {section.items.length} publication
                        {section.items.length === 1 ? "" : "s"}.
                      </p>
                    </div>
                    <div className="content-library__summary">
                      <span className="content-summary-pill">
                        {section.items.length} visible
                      </span>
                    </div>
                  </div>

                  {section.items.length === 0 ? (
                    <div className="empty-state">
                      <p className="table__copy">No publications match this filter yet.</p>
                    </div>
                  ) : (
                    section.items.map((publication) => (
                      <article className="record-card" key={publication.id}>
                        {(() => {
                          const reconnectGuidance = getReconnectGuidance(publication);

                          return reconnectGuidance ? (
                            <div className="attempt-panel">
                              <p className="attempt-panel__title">Reconnect needed</p>
                              <p className="table__subcopy">{reconnectGuidance}</p>
                            </div>
                          ) : null;
                        })()}
                        <div className="record-card__top">
                          <div>
                            <h3 className="card__title">
                              {getPublicationDisplayTitle({
                                variantTitle: publication.variantTitle,
                                contentItemTitle: publication.contentItemTitle,
                                variantBody: publication.variantBody,
                              })}
                            </h3>
                            <p className="table__copy">
                              {publication.variantPlatform} via {publication.connectionLabel}
                            </p>
                          </div>
                          <span className={`status-pill status-pill--${publication.status}`}>
                            {publication.status}
                          </span>
                        </div>
                        <div className="record-card__body">
                          <p className="card__copy">{publication.variantBody}</p>
                          <div className="content-card__meta">
                            <span className="chip">
                              {publication.variantPlatform} via {publication.connectionLabel}
                            </span>
                            <span className="chip">Attempts {publication.attemptCount}</span>
                            <span className={`status-pill status-pill--${publication.connectionStatus}`}>
                              {publication.connectionStatus}
                            </span>
                            {publication.externalPostId ? (
                              <span className="chip">External ID {publication.externalPostId}</span>
                            ) : null}
                          </div>
                        </div>
                        <div className="metadata-grid publishing-card__meta">
                          <p className="table__subcopy">
                            Scheduled: {formatDate(publication.scheduledFor)}
                          </p>
                          <p className="table__subcopy">
                            Retry at: {shouldShowPublicationRetryAt({
                              attemptCount: publication.attemptCount,
                              nextRetryAt: publication.nextRetryAt,
                            })
                              ? formatDate(publication.nextRetryAt)
                              : "Not set"}
                          </p>
                          <p className="table__subcopy">
                            Published: {formatDate(publication.publishedAt)}
                          </p>
                          <p className="table__subcopy">Retries used: {publication.retryCount}</p>
                        </div>
                        <div className="content-card__actions">
                          <div className="action-cluster">
                            {getPublishingCardActions(publication).map((action) => (
                              <Link
                                key={`${publication.id}-${action.label}`}
                                className={action.style === "primary" ? "button" : "button--ghost"}
                                href={action.href}
                              >
                                {action.label}
                              </Link>
                            ))}
                          </div>
                        </div>
                        {canReschedulePublication(publication) ? (
                          <details className="editor-panel">
                            <summary className="editor-panel__summary">Reschedule</summary>
                            <form action={reschedulePublication} className="compact-form">
                              <input type="hidden" name="publicationId" value={publication.id} />
                              <input type="hidden" name="returnStatus" value={activeFilter} />
                              <label className="field">
                                <span className="field__label">New publish time</span>
                                <input
                                  className="field__input"
                                  defaultValue={formatDateTimeLocal(publication.scheduledFor)}
                                  name="scheduledFor"
                                  type="datetime-local"
                                />
                              </label>
                              <button className="button" type="submit">
                                Save new time
                              </button>
                            </form>
                          </details>
                        ) : null}
                        {publication.status === "failed" ? (
                          <details className="editor-panel">
                            <summary className="editor-panel__summary">Retry now</summary>
                            <form action={retryPublicationNow} className="compact-form form-stack">
                              <input type="hidden" name="publicationId" value={publication.id} />
                              <input type="hidden" name="returnStatus" value={activeFilter} />
                              <p className="table__subcopy">
                                Retrying moves this failed publication back into the worker queue
                                immediately. Keep the current content and connected account as-is
                                if you just want another delivery attempt.
                              </p>
                              <button className="button" type="submit">
                                Confirm retry
                              </button>
                            </form>
                          </details>
                        ) : null}
                        {canCancelPublication(publication) ? (
                          <details className="editor-panel">
                            <summary className="editor-panel__summary">Cancel publication</summary>
                            <form action={cancelPublication} className="compact-form form-stack">
                              <input type="hidden" name="publicationId" value={publication.id} />
                              <input type="hidden" name="returnStatus" value={activeFilter} />
                              <p className="table__subcopy">
                                Canceling stops this publication from running until you
                                reschedule it. Its publishing history will stay visible here.
                              </p>
                              <button className="button--ghost" type="submit">
                                Confirm cancel
                              </button>
                            </form>
                          </details>
                        ) : null}
                        {publication.latestAttempt ? (
                          <div className="attempt-panel">
                            {(() => {
                              const platformResponseDetail = getPlatformResponseDetail(
                                publication.latestAttempt.platformResponse ?? null,
                              );

                              return (
                                <>
                                  <p className="attempt-panel__title">
                                    Latest attempt #{publication.latestAttempt.attemptNumber}
                                  </p>
                                  <p className="table__subcopy">
                                    Result: {publication.latestAttempt.result} · Worker{" "}
                                    {publication.latestAttempt.workerId}
                                  </p>
                                  <p className="table__subcopy">
                                    Started: {formatDate(publication.latestAttempt.startedAt)} · Finished:{" "}
                                    {formatDate(publication.latestAttempt.finishedAt)}
                                  </p>
                                  {publication.latestAttempt.errorMessage ? (
                                    <p className="attempt-panel__error">
                                      {publication.latestAttempt.errorCode
                                        ? `${publication.latestAttempt.errorCode}: `
                                        : null}
                                      {publication.latestAttempt.errorMessage}
                                    </p>
                                  ) : null}
                                  {platformResponseDetail &&
                                  platformResponseDetail !== publication.latestAttempt.errorMessage ? (
                                    <p className="table__subcopy">
                                      Platform detail: {platformResponseDetail}
                                    </p>
                                  ) : null}
                                </>
                              );
                            })()}
                          </div>
                        ) : (
                          <div className="empty-state empty-state--subtle">
                            <p className="table__copy">No publish attempts recorded yet.</p>
                          </div>
                        )}
                        {publication.recentEvents.length > 0 ? (
                          <div className="attempt-panel">
                            <p className="attempt-panel__title">Recent activity</p>
                            <div className="publication-event-list">
                              {publication.recentEvents.map((event, index) => (
                                <div className="publication-event" key={`${publication.id}-${event.createdAt.toISOString()}-${index}`}>
                                  <div className="publication-event__meta">
                                    <span className={`status-pill status-pill--${event.toStatus}`}>
                                      {getPublicationEventTransitionLabel(event)}
                                    </span>
                                    <span className="chip">
                                      {formatPublicationEventReasonCode(event.reasonCode)}
                                    </span>
                                    <span className="table__subcopy">
                                      {formatDate(event.createdAt)}
                                    </span>
                                  </div>
                                  {event.reasonMessage ? (
                                    <p className="table__subcopy publication-event__message">
                                      {event.reasonMessage}
                                    </p>
                                  ) : null}
                                  <p className="table__subcopy publication-event__detail">
                                    Actor: {event.actorType}
                                    {event.actorId ? ` · ${event.actorId}` : ""}
                                  </p>
                                </div>
                              ))}
                            </div>
                          </div>
                        ) : null}
                        {publication.lastErrorMessage ? (
                          <p className="attempt-panel__error">{publication.lastErrorMessage}</p>
                        ) : null}
                      </article>
                    ))
                  )}
                </section>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
