import Link from "next/link";

import {
  cancelPublication,
  reschedulePublication,
  retryPublicationNow,
} from "@/app/publishing/actions";
import { getConnectionsWorkspaceState } from "@/lib/connections/service";
import { getContentWorkspaceState } from "@/lib/db/workspace";
import { getFirstRunGuidance } from "@/lib/onboarding/first-run";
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
        title: "Scheduled and sending now",
        copy: "Upcoming posts and anything currently moving through the publishing flow.",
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
        copy: "Posts that failed or still need a reconnect before they can go out.",
      },
      reconnect_needed: {
        title: "Posts waiting on a reconnect",
        copy: "Posts blocked because the connected account needs to be connected again.",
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
      copy: "Posts that failed or need a reconnect stay at the top so the team can fix them fast.",
      items: items.filter(
        (publication) =>
          publication.status === "failed" || publication.status === "reconnect_needed",
      ),
    },
    {
      id: "scheduled",
      title: "Scheduled and sending",
      copy: "These posts are queued for later or already moving through the publishing flow.",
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
    return "Publishing needs a closer look";
  }

  if (workerHealth.overdueScheduled > 0) {
    return "Some scheduled posts are waiting longer than expected";
  }

  if (workerHealth.publishingNow > 0) {
    return "Posts are actively being sent";
  }

  return "Publishing looks healthy";
}

function getWorkerHealthCopy(workerHealth: WorkerHealthSummary) {
  if (workerHealth.stalePublishing > 0) {
    return "A few posts have been stuck in publishing long enough to need a closer look. Review the affected posts below first.";
  }

  if (workerHealth.overdueScheduled > 0) {
    return "Some posts are due now but still waiting to be picked up. If this count stays high, publishing may be paused or falling behind.";
  }

  if (workerHealth.publishingNow > 0) {
    return "Publishing is actively sending posts right now.";
  }

  return "No due or stuck posts need attention right now.";
}

function getWorkerHeartbeatTitle(workerHeartbeat: WorkerHeartbeatStatus) {
  if (workerHeartbeat.activeWorkerCount > 0) {
    return `${workerHeartbeat.activeWorkerCount} active sender${
      workerHeartbeat.activeWorkerCount === 1 ? "" : "s"
    }`;
  }

  if (workerHeartbeat.lastSeenAt) {
    return "Nothing is actively sending right now";
  }

  return "Publishing has not started sending posts yet";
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
    return "Start publishing when you want scheduled posts to begin moving automatically.";
  }

  const staleCopy =
    workerHeartbeat.staleWorkerCount > 0
      ? ` ${workerHeartbeat.staleWorkerCount} stale worker row${
          workerHeartbeat.staleWorkerCount === 1 ? " remains" : "s remain"
        } from older runs.`
      : "";

  return `Last activity ${formatRelativeTime(workerHeartbeat.lastSeenAt)} from ${
    workerHeartbeat.latestWorkerId ?? "publishing"
  }.${staleCopy}`;
}

function getWorkerActionGuidance(params: {
  workerHealth: WorkerHealthSummary;
  workerHeartbeat: WorkerHeartbeatStatus;
}) {
  if (params.workerHeartbeat.activeWorkerCount > 0) {
    if (params.workerHealth.overdueScheduled > 0) {
      return "Posts are trying to move, but some due items are still waiting. If the count does not drop soon, something in publishing may be stuck.";
    }

    return "Publishing is running and nothing urgent needs action right now.";
  }

  if (params.workerHealth.overdueScheduled > 0) {
    return "Some posts are due, but publishing is not actively running. Start publishing before those posts can move forward.";
  }

  if (params.workerHeartbeat.lastSeenAt) {
    return "Nothing is actively sending right now. That is fine if nothing is due, but scheduled posts will wait until publishing starts again.";
  }

  return "Publishing has not started yet. Start it once you want scheduled posts to process automatically.";
}

export default async function PublishingPage({ searchParams }: PublishingPageProps) {
  const resolvedSearchParams = (await searchParams) ?? {};
  const state = await getQueueWorkspaceState();
  const contentState = state.status === "ready" ? await getContentWorkspaceState() : null;
  const connectionsState =
    state.status === "ready" ? await getConnectionsWorkspaceState() : null;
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
  const firstRunGuidance =
    state.status === "ready" &&
    contentState?.status === "ready" &&
    connectionsState?.status === "ready"
      ? getFirstRunGuidance({
          contentCount: contentState.items.length,
          connectionCount: connectionsState.summary.totalConnections,
        })
      : null;

  return (
    <main>
      <div className="shell workspace-page">
        <section className="hero">
          <div className="hero__content">
            <div className="hero__copy-wrap">
              <p className="hero__eyebrow">Publishing</p>
              <h1 className="hero__title">See what is scheduled, what went live, and what still needs attention.</h1>
              <p className="hero__copy">
                This page keeps your posting schedule readable. You can review upcoming
                posts, published history, and anything that still needs a reconnect,
                retry, or schedule change.
              </p>
            </div>
            <div className="stats">
              <article className="stat">
                <p className="stat__title">Up next</p>
                <p className="stat__value">{state.status === "ready" ? state.summary.dueNow : 0}</p>
                <p className="stat__copy">Posts that are ready to go out as soon as publishing picks them up.</p>
              </article>
              <article className="stat">
                <p className="stat__title">Scheduled</p>
                <p className="stat__value">
                  {state.status === "ready" ? state.summary.scheduled : 0}
                </p>
                <p className="stat__copy">Posts planned for later and waiting for their scheduled time.</p>
              </article>
              <article className="stat">
                <p className="stat__title">Needs attention</p>
                <p className="stat__value">{state.status === "ready" ? state.summary.failed : 0}</p>
                <p className="stat__copy">Posts that failed or still need a reconnect stay visible here.</p>
              </article>
            </div>
          </div>
          <nav className="nav" aria-label="Workspace navigation">
            <Link className="nav__link" href="/dashboard">
              Dashboard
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
              <h2 className="section__title form-card__title">Keep every scheduled and published post in one place.</h2>
              <p className="section__copy">
                After you schedule a post, this is where you come back to see whether
                it is queued, sending, published, canceled, or waiting on a reconnect.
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
                <span className="content-summary-pill">Scheduled posts</span>
                <span className="content-summary-pill">Attempt history</span>
                <span className="content-summary-pill">Retry visibility</span>
              </div>
            )}
          </div>

          {workerHealth ? (
            <div className="list-stack publishing-health">
              <div className="publishing-health__header">
                <div>
                  <p className="section__eyebrow">Publishing status</p>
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
                  {workerHeartbeat ? (
                    <span className="content-summary-pill">
                      Publishing status {getWorkerRuntimeStatus(workerHeartbeat)}
                    </span>
                  ) : null}
                  {workerHeartbeat ? (
                    <span className="content-summary-pill">
                      Active senders {workerHeartbeat.activeWorkerCount}
                    </span>
                  ) : null}
                </div>
              </div>
              <div className="stats">
                <article className="stat">
                  <p className="stat__title">Ready now</p>
                  <p className="stat__value">{workerHealth.overdueScheduled}</p>
                  <p className="stat__copy">Posts that are due now and waiting for the next publishing pass.</p>
                </article>
                <article className="stat">
                  <p className="stat__title">Sending now</p>
                  <p className="stat__value">{workerHealth.publishingNow}</p>
                  <p className="stat__copy">Posts currently being sent through the publishing flow.</p>
                </article>
                <article className="stat">
                  <p className="stat__title">Stuck posts</p>
                  <p className="stat__value">{workerHealth.stalePublishing}</p>
                  <p className="stat__copy">
                    Posts that have been in publishing too long and likely need a closer look.
                  </p>
                </article>
                <article className="stat">
                  <p className="stat__title">Blocked posts</p>
                  <p className="stat__value">
                    {workerHealth.reconnectNeeded + workerHealth.failed}
                  </p>
                  <p className="stat__copy">
                    Failed posts plus reconnect-needed posts that still need a person to step in.
                  </p>
                </article>
              </div>
              {workerHeartbeat ? (
                <>
                  <div className="attempt-panel attempt-panel--worker">
                    <p className="attempt-panel__title">Publishing activity</p>
                    <p className="table__subcopy">
                      {getWorkerActionGuidance({
                        workerHealth,
                        workerHeartbeat,
                      })}
                    </p>
                  </div>
                  <div className="metadata-grid publishing-health__meta">
                    <p className="table__subcopy">
                      Last seen: {formatDate(workerHeartbeat.lastSeenAt)} (
                      {formatRelativeTime(workerHeartbeat.lastSeenAt)})
                    </p>
                    <p className="table__subcopy">
                      Latest sender: {workerHeartbeat.latestWorkerId ?? "Not recorded"}
                    </p>
                    <p className="table__subcopy">
                      Latest settings:{" "}
                      {workerHeartbeat.latestWorkerConfig
                        ? `limit ${workerHeartbeat.latestWorkerConfig.limit}, concurrency ${workerHeartbeat.latestWorkerConfig.concurrency}, poll ${workerHeartbeat.latestWorkerConfig.pollIntervalMs}ms`
                        : "Not recorded"}
                    </p>
                    <p className="table__subcopy">
                      Inactive sender records: {workerHeartbeat.staleWorkerCount}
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
              <p className="section__eyebrow">
                {firstRunGuidance?.eyebrow ?? "First publish"}
              </p>
              <h3 className="card__title">
                {firstRunGuidance?.title ?? "No publications yet"}
              </h3>
              <p className="table__copy">
                {firstRunGuidance?.copy ??
                  "No publications yet. Schedule a post from Content to start building publishing history."}
              </p>
              <div className="content-card__actions" style={{ marginTop: "1rem" }}>
                <Link
                  className="button"
                  href={firstRunGuidance?.primaryAction.href ?? "/content"}
                >
                  {firstRunGuidance?.primaryAction.label ?? "Create or schedule a post"}
                </Link>
                {firstRunGuidance?.secondaryAction ? (
                  <Link className="button--ghost" href={firstRunGuidance.secondaryAction.href}>
                    {firstRunGuidance.secondaryAction.label}
                  </Link>
                ) : null}
              </div>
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
                      <article className="record-card record-card--publication" key={publication.id}>
                        {(() => {
                          const reconnectGuidance = getReconnectGuidance(publication);

                          return reconnectGuidance ? (
                            <div className="attempt-panel attempt-panel--worker">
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
                                Retrying moves this failed publication back into the publishing flow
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
                          <div className="attempt-panel attempt-panel--worker">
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
                                    Result: {publication.latestAttempt.result} · Sender{" "}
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
