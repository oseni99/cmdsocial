import Link from "next/link";

import {
  approveContentReviewItems,
  createContent,
  deleteContent,
  setContentStatus,
} from "./actions";
import { getContentWorkspaceState } from "@/lib/db/workspace";
import { getConnectionsWorkspaceState } from "@/lib/connections/service";
import { getSingleSearchParam, type RouteSearchParams } from "@/lib/navigation/search-params";
import { getFirstRunGuidance } from "@/lib/onboarding/first-run";

export const dynamic = "force-dynamic";

type TargetPlatform =
  | "linkedin"
  | "x"
  | "instagram"
  | "facebook"
  | "threads"
  | "tiktok"
  | "youtube";

type ContentListPageProps = {
  searchParams?: Promise<RouteSearchParams>;
};

type ContentListStatus = "all" | "archived" | "draft" | "ready" | "review";
type ContentListSort = "oldest" | "recent";
type ContentListTargets = "all" | "with";

function formatTimestamp(date: Date) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function formatRelativeTimestamp(date: Date) {
  const diffMs = date.getTime() - Date.now();
  const diffMinutes = Math.round(diffMs / 60000);
  const absMinutes = Math.abs(diffMinutes);

  if (absMinutes < 1) {
    return "just now";
  }

  if (absMinutes < 60) {
    return diffMinutes > 0 ? `in ${absMinutes}m` : `${absMinutes}m ago`;
  }

  const absHours = Math.round(absMinutes / 60);

  if (absHours < 24) {
    return diffMinutes > 0 ? `in ${absHours}h` : `${absHours}h ago`;
  }

  const absDays = Math.round(absHours / 24);
  return diffMinutes > 0 ? `in ${absDays}d` : `${absDays}d ago`;
}

function getContentLabel(title: string | null, body: string) {
  const compactTitle = title?.replace(/\s+/g, " ").trim();

  if (compactTitle) {
    return compactTitle.length > 64 ? `${compactTitle.slice(0, 64).trimEnd()}…` : compactTitle;
  }

  const compact = body.replace(/\s+/g, " ").trim();

  if (!compact) {
    return "Untitled draft";
  }

  return compact.length > 56 ? `${compact.slice(0, 56).trimEnd()}…` : compact;
}

function getContentPreview(body: string) {
  const compact = body.replace(/\s+/g, " ").trim();

  if (!compact) {
    return "Open this draft to start shaping the core message, platform versions, media, and publishing plan.";
  }

  return compact.length > 140 ? `${compact.slice(0, 140).trimEnd()}…` : compact;
}

function normalizeContentListStatus(value: string | undefined): ContentListStatus {
  return value === "draft" || value === "ready" || value === "review" || value === "archived"
    ? value
    : "all";
}

function normalizeContentListSort(value: string | undefined): ContentListSort {
  return value === "oldest" ? "oldest" : "recent";
}

function normalizeContentListTargets(value: string | undefined): ContentListTargets {
  return value === "with" ? "with" : "all";
}

function buildContentListHref(params: {
  q?: string;
  sort?: ContentListSort;
  status?: ContentListStatus;
  targets?: ContentListTargets;
}) {
  const searchParams = new URLSearchParams();
  const q = params.q?.trim() ?? "";

  if (params.status && params.status !== "all") {
    searchParams.set("status", params.status);
  }

  if (q) {
    searchParams.set("q", q);
  }

  if (params.sort && params.sort !== "recent") {
    searchParams.set("sort", params.sort);
  }

  if (params.targets && params.targets !== "all") {
    searchParams.set("targets", params.targets);
  }

  const query = searchParams.toString();
  return query ? `/content?${query}` : "/content";
}

function StatusPill({
  active = false,
  count,
  href,
  label,
}: {
  active?: boolean;
  count: number;
  href?: string;
  label: string;
}) {
  const className =
    `content-library-status-pill ${active ? "content-library-status-pill--active" : ""}`;

  if (href) {
    return (
      <Link
        className={className}
        href={href}
      >
        <span>{label}</span>
        <span
          className={`content-library-status-pill__count ${
            active
              ? "content-library-status-pill__count--active"
              : "content-library-status-pill__count--inactive"
          }`}
        >
          {count}
        </span>
      </Link>
    );
  }

  return (
    <span
      className={`content-library-status-pill ${active ? "content-library-status-pill--active" : ""}`}
    >
      <span>{label}</span>
      <span
        className={`content-library-status-pill__count ${
          active
            ? "content-library-status-pill__count--active"
            : "content-library-status-pill__count--inactive"
        }`}
      >
        {count}
      </span>
    </span>
  );
}

function getStatusLabel(status: "draft" | "ready" | "archived") {
  if (status === "ready") {
    return "Ready";
  }

  if (status === "archived") {
    return "Archived";
  }

  return "Draft";
}

function getStatusCardClassName(status: "draft" | "ready" | "archived") {
  if (status === "ready") {
    return "content-library-card content-library-card--ready";
  }

  if (status === "archived") {
    return "content-library-card content-library-card--archived";
  }

  return "content-library-card content-library-card--draft";
}

function getReviewSummaryLabel(params: {
  approvedCount: number;
  readyForReviewCount: number;
  waitingOnPlatforms: TargetPlatform[];
}) {
  if (params.readyForReviewCount > 0) {
    const waitingOn = params.waitingOnPlatforms
      .map((platform) => {
        switch (platform) {
          case "x":
            return "X";
          case "linkedin":
            return "LinkedIn";
          case "instagram":
            return "Instagram";
          case "facebook":
            return "Facebook";
          case "threads":
            return "Threads";
          case "tiktok":
            return "TikTok";
          case "youtube":
            return "YouTube";
        }
      })
      .join(", ");

    return waitingOn
      ? `Waiting on: ${waitingOn}`
      : `${params.readyForReviewCount} ready for review`;
  }

  if (params.approvedCount > 0) {
    return `${params.approvedCount} approved`;
  }

  return "No approvals yet";
}

export function getReviewSummaryTone(params: {
  approvedCount: number;
  readyForReviewCount: number;
}) {
  if (params.readyForReviewCount > 0) {
    return "content-library-review-pill content-library-review-pill--needs-review";
  }

  if (params.approvedCount > 0) {
    return "content-library-review-pill content-library-review-pill--approved";
  }

  return "content-library-review-pill content-library-review-pill--draft";
}

function getReviewAttributionLabel(params: {
  approvedCount: number;
  readyForReviewCount: number;
  latestRequestedAt: Date | null;
  latestRequestedBy: string | null;
  latestApprovedAt: Date | null;
  latestApprovedBy: string | null;
}) {
  if (params.readyForReviewCount > 0 && params.latestRequestedAt && params.latestRequestedBy) {
    return `Sent for review by ${params.latestRequestedBy} ${formatRelativeTimestamp(params.latestRequestedAt)}`;
  }

  if (params.approvedCount > 0 && params.latestApprovedAt && params.latestApprovedBy) {
    return `Approved by ${params.latestApprovedBy} ${formatRelativeTimestamp(params.latestApprovedAt)}`;
  }

  return null;
}

function getVisibleTargets(
  targets: Array<{ id: number; platform: TargetPlatform; handle: string }>,
) {
  if (targets.length <= 3) {
    return {
      hiddenHandles: [] as string[],
      visibleTargets: targets,
    };
  }

  return {
    hiddenHandles: targets.slice(2).map((target) => target.handle),
    visibleTargets: targets.slice(0, 2),
  };
}

function MetricIcon({ kind }: { kind: "posts" | "drafts" | "ready" | "published" }) {
  switch (kind) {
    case "posts":
      return (
        <svg fill="none" viewBox="0 0 20 20">
          <rect height="12" rx="2.5" stroke="currentColor" strokeWidth="1.6" width="10" x="5" y="4" />
          <path d="M7.8 8H12.2M7.8 11H11.2" stroke="currentColor" strokeLinecap="round" strokeWidth="1.6" />
        </svg>
      );
    case "drafts":
      return (
        <svg fill="none" viewBox="0 0 20 20">
          <path d="M5.5 14.5L7.7 14.1L14.8 7L13 5.2L5.9 12.3L5.5 14.5Z" stroke="currentColor" strokeLinejoin="round" strokeWidth="1.6" />
          <path d="M12.3 5.9L14.1 7.7" stroke="currentColor" strokeLinecap="round" strokeWidth="1.6" />
        </svg>
      );
    case "ready":
      return (
        <svg fill="none" viewBox="0 0 20 20">
          <circle cx="10" cy="10" r="6.2" stroke="currentColor" strokeWidth="1.6" />
          <path d="M7.3 10.1L9.1 11.9L12.9 8.1" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.6" />
        </svg>
      );
    case "published":
      return (
        <svg fill="none" viewBox="0 0 20 20">
          <path d="M10 3.8V16.2M10 3.8L6.8 7M10 3.8L13.2 7" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.6" />
        </svg>
      );
  }
}

function TargetIcon({ platform }: { platform: TargetPlatform }) {
  switch (platform) {
    case "x":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <path
            d="M14.98 3.2H17.48L12.01 9.45L18.44 18H13.66L9.72 12.82L5.15 18H2.64L8.5 11.33L2.34 3.2H7.25L10.82 7.95L14.98 3.2Z"
            fill="currentColor"
          />
        </svg>
      );
    case "linkedin":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <rect fill="currentColor" height="14" rx="2.6" width="14" x="3" y="3" />
          <path d="M7.2 8.2V13M10 13V9.8C10 8.95 10.46 8.4 11.28 8.4C12.08 8.4 12.5 8.94 12.5 9.8V13M7.2 6.8C7.2 7.19 6.89 7.5 6.5 7.5C6.11 7.5 5.8 7.19 5.8 6.8C5.8 6.41 6.11 6.1 6.5 6.1C6.89 6.1 7.2 6.41 7.2 6.8Z" stroke="#fff" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.3" />
        </svg>
      );
    case "instagram":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <defs>
            <linearGradient id="content-ig-gradient" x1="3" x2="17" y1="17" y2="3">
              <stop offset="0%" stopColor="#F58529" />
              <stop offset="45%" stopColor="#DD2A7B" />
              <stop offset="100%" stopColor="#515BD4" />
            </linearGradient>
          </defs>
          <rect fill="url(#content-ig-gradient)" height="14" rx="4" width="14" x="3" y="3" />
          <rect height="8" rx="2.5" stroke="#fff" strokeWidth="1.4" width="8" x="6" y="6" />
          <circle cx="10" cy="10" r="1.9" stroke="#fff" strokeWidth="1.4" />
          <circle cx="13.5" cy="6.5" fill="#fff" r=".8" />
        </svg>
      );
    case "threads":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <path d="M13.86 8.45C13.72 6.9 12.82 5.71 11.52 5.08C10.36 4.52 8.95 4.44 7.62 4.86C5.45 5.54 4.02 7.49 4.02 9.81C4.02 12.45 5.98 14.55 8.62 14.55H8.65C10.84 14.55 12.6 13.56 13.37 11.88C13.94 10.62 14 9.2 13.86 8.45ZM8.72 12.88H8.7C7.02 12.88 5.79 11.61 5.79 9.85C5.79 8.27 6.72 6.95 8.15 6.5C9.02 6.22 9.93 6.28 10.7 6.65C11.44 7.01 11.98 7.71 12.13 8.65C11.97 8.59 11.79 8.55 11.59 8.52C11.24 7.62 10.34 7 9.19 7C7.75 7 6.66 8.08 6.66 9.5C6.66 10.87 7.65 11.92 8.94 11.92C9.73 11.92 10.44 11.49 10.88 10.82C11.23 10.89 11.51 11.01 11.71 11.17C11.19 12.22 10.1 12.88 8.72 12.88Z" fill="currentColor" />
        </svg>
      );
    case "facebook":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <circle cx="10" cy="10" fill="currentColor" r="7" />
          <path d="M10.85 14V10.42H12.28L12.5 8.83H10.85V7.85C10.85 7.39 11.07 7.07 11.82 7.07H12.67V5.62C12.51 5.6 12.08 5.56 11.46 5.56C10.03 5.56 9.12 6.4 9.12 8.08V8.83H7.84V10.42H9.12V14" fill="#fff" />
        </svg>
      );
    case "tiktok":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <path d="M11.58 5.12C12.1 6.05 13.01 6.7 14.15 6.89V8.64C13.25 8.58 12.34 8.3 11.58 7.8V11.87C11.58 13.99 9.98 15.59 7.92 15.59C5.87 15.59 4.27 13.99 4.27 11.94C4.27 9.99 5.72 8.48 7.64 8.29V10.16C6.82 10.34 6.23 11.04 6.23 11.94C6.23 12.95 6.99 13.71 7.92 13.71C8.94 13.71 9.63 13.01 9.63 11.94V4.17H11.58V5.12Z" fill="currentColor" />
        </svg>
      );
    case "youtube":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <path d="M17.13 6.31C16.78 5.37 16.05 4.63 15.11 4.29C13.41 3.67 10.67 3.67 10.67 3.67C10.67 3.67 7.92 3.67 6.22 4.29C5.28 4.63 4.55 5.37 4.2 6.31C3.58 8.01 3.58 10 3.58 10C3.58 10 3.58 11.99 4.2 13.69C4.55 14.63 5.28 15.37 6.22 15.71C7.92 16.33 10.67 16.33 10.67 16.33C10.67 16.33 13.41 16.33 15.11 15.71C16.05 15.37 16.78 14.63 17.13 13.69C17.75 11.99 17.75 10 17.75 10C17.75 10 17.75 8.01 17.13 6.31Z" fill="currentColor" />
          <path d="M9.49 12.57L12.96 10L9.49 7.43V12.57Z" fill="#fff" />
        </svg>
      );
  }
}

const contentMetricCards = [
  { key: "total", label: "Total posts", icon: "posts" as const },
  { key: "drafts", label: "Drafts", icon: "drafts" as const },
  { key: "ready", label: "Ready to publish", icon: "ready" as const },
  { key: "published", label: "Published this week", icon: "published" as const },
];

export default async function ContentListPage({ searchParams }: ContentListPageProps) {
  const resolvedSearchParams = (await searchParams) ?? {};
  const activeStatus = normalizeContentListStatus(getSingleSearchParam(resolvedSearchParams, "status"));
  const activeSort = normalizeContentListSort(getSingleSearchParam(resolvedSearchParams, "sort"));
  const activeTargets = normalizeContentListTargets(getSingleSearchParam(resolvedSearchParams, "targets"));
  const query = getSingleSearchParam(resolvedSearchParams, "q")?.trim() ?? "";
  const state = await getContentWorkspaceState({
    query,
    sort: activeSort,
    status: activeStatus,
    targets: activeTargets,
  });
  const isReadOnly = state.status === "ready" && state.workspace.role === "viewer";
  const canApproveFromList = state.status === "ready" && state.workspace.role === "owner";
  const connectionsState = state.status === "ready" ? await getConnectionsWorkspaceState() : null;
  const feedback = getSingleSearchParam(resolvedSearchParams, "feedback");
  const message = getSingleSearchParam(resolvedSearchParams, "message");
  const form = getSingleSearchParam(resolvedSearchParams, "form");
  const draftCount =
    state.status === "ready"
      ? state.summary.drafts
      : 0;
  const readyCount =
    state.status === "ready"
      ? state.summary.ready
      : 0;
  const archivedCount =
    state.status === "ready"
      ? state.summary.archived
      : 0;
  const readyForReviewCount =
    state.status === "ready"
      ? state.summary.readyForReview
      : 0;
  const totalCount = state.status === "ready" ? state.summary.total : 0;
  const requireReviewApproval =
    state.status === "ready" ? state.workspace.requireReviewApproval : false;
  const publishedThisWeekCount = 0;
  const firstRunGuidance =
    state.status === "ready" && connectionsState?.status === "ready"
      ? getFirstRunGuidance({
          contentCount: state.summary.total,
          connectionCount: connectionsState.summary.totalConnections,
        })
      : null;

  return (
    <main>
      <div className="shell workspace-page content-library-page">
        <nav aria-label="Breadcrumb" className="content-library-breadcrumb">
          <span>Workspace</span>
          <span aria-hidden="true">›</span>
          <span>Content</span>
        </nav>

        <section className="product-hero content-library-hero">
          <div className="product-hero__content content-library-hero__content">
            <div className="product-hero__copy content-library-hero__copy">
              <p className="soft-pill soft-pill--active content-library-hero__pill">
                • {isReadOnly ? "Content review" : "Content library"}
              </p>
              <h1 className="product-title content-library-hero__title">
                {isReadOnly ? (
                  <>
                    <span className="content-library-hero__title-strong">Review once.</span>{" "}
                    <span className="content-library-hero__title-soft">Track everywhere.</span>
                  </>
                ) : (
                  <>
                    <span className="content-library-hero__title-strong">Write once.</span>{" "}
                    <span className="content-library-hero__title-soft">Tailor everywhere.</span>
                  </>
                )}
              </h1>
              <p className="product-subtitle content-library-hero__subtitle">
                {isReadOnly
                  ? "Review the core message, media, and publishing setup for each channel without changing the saved posts."
                  : "Build the core message once, then open any post when you want to adapt the wording, media, and publishing setup for each channel."}
              </p>
            </div>
            <div className="product-hero__metrics content-library-metrics">
              {contentMetricCards.map((metric) => {
                const value =
                  metric.key === "total"
                    ? totalCount
                    : metric.key === "drafts"
                      ? draftCount
                      : metric.key === "ready"
                        ? readyCount
                        : publishedThisWeekCount;

                return (
                  <article className="metric-card content-library-metric-card" key={metric.key}>
                    <span className="content-library-metric-card__icon" aria-hidden="true">
                      <MetricIcon kind={metric.icon} />
                    </span>
                    <p className="metric-card__label content-library-metric-card__label">{metric.label}</p>
                    <p className="metric-card__value content-library-metric-card__value">{value}</p>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {message ? (
          <section
            className={`panel feedback-banner ${
              feedback === "error" ? "feedback-banner--error" : "feedback-banner--success"
            }`}
          >
            <p className="feedback-banner__title">
              {feedback === "error" ? "Something needs attention" : "Update saved"}
            </p>
            <p className="feedback-banner__copy">{message}</p>
          </section>
        ) : null}

        {isReadOnly ? (
          <section className="panel feedback-banner">
            <p className="feedback-banner__title">Viewer access</p>
            <p className="feedback-banner__copy">
              You can review posts in this workspace, but only admins and members can create,
              edit, retarget, archive, or delete them.
            </p>
          </section>
        ) : (
          <section className="product-surface content-inline-composer">
            <form action={createContent} className="content-inline-composer__form">
              <div className="content-inline-composer__header">
                <div className="content-inline-composer__identity">
                  <span aria-hidden="true" className="content-inline-composer__avatar">
                    OO
                  </span>
                  <div className="content-inline-composer__intro">
                    <p className="content-inline-composer__title">Create a new post</p>
                    <p className="content-inline-composer__subtitle">
                      Write the core message once, then shape it for each channel when you are ready.
                    </p>
                  </div>
                </div>
              </div>

              {feedback === "error" && form === "create" && message ? (
                <p className="form-feedback form-feedback--error">{message}</p>
              ) : null}

              <label className="content-inline-composer__body">
                <textarea
                  className="content-inline-composer__textarea"
                  name="body"
                  placeholder="What are you posting about?"
                  required
                  rows={4}
                />
              </label>

              <div className="content-inline-composer__toolbar">
                <div className="content-inline-composer__actions">
                  <button className="button" type="submit">
                    Create draft
                  </button>
                </div>
              </div>
            </form>
          </section>
        )}

        <section className="content-library-controls">
          <div className="toolbar-row content-library-controls__status-row" aria-label="Status filters">
            <StatusPill
              active={activeStatus === "all"}
              count={totalCount}
              href={buildContentListHref({
                q: query,
                sort: activeSort,
                status: "all",
                targets: activeTargets,
              })}
              label="All"
            />
            <StatusPill
              active={activeStatus === "draft"}
              count={draftCount}
              href={buildContentListHref({
                q: query,
                sort: activeSort,
                status: "draft",
                targets: activeTargets,
              })}
              label="Drafts"
            />
            <StatusPill
              active={activeStatus === "review"}
              count={readyForReviewCount}
              href={buildContentListHref({
                q: query,
                sort: activeSort,
                status: "review",
                targets: activeTargets,
              })}
              label="Needs review"
            />
            <StatusPill
              active={activeStatus === "ready"}
              count={readyCount}
              href={buildContentListHref({
                q: query,
                sort: activeSort,
                status: "ready",
                targets: activeTargets,
              })}
              label="Ready"
            />
            <StatusPill count={publishedThisWeekCount} label="Published" />
            <StatusPill
              active={activeStatus === "archived"}
              count={archivedCount}
              href={buildContentListHref({
                q: query,
                sort: activeSort,
                status: "archived",
                targets: activeTargets,
              })}
              label="Archived"
            />
          </div>
          <div className="toolbar-row content-library-controls__search-row">
            <form action="/content" className="content-library-controls__search-form" method="get">
              <input name="status" type="hidden" value={activeStatus} />
              <input name="sort" type="hidden" value={activeSort} />
              <input name="targets" type="hidden" value={activeTargets} />
              <label className="content-library-search">
                <span aria-hidden="true" className="content-library-search__icon">
                  <svg fill="none" viewBox="0 0 20 20">
                    <circle cx="9" cy="9" r="5.5" stroke="currentColor" strokeWidth="1.5" />
                    <path d="M13.2 13.2L17 17" stroke="currentColor" strokeLinecap="round" strokeWidth="1.5" />
                  </svg>
                </span>
                <input
                  defaultValue={query}
                  name="q"
                  placeholder="Search posts, snippets, or recent drafts"
                  type="search"
                />
              </label>
            </form>
            <div className="toolbar-row content-library-controls__buttons">
              <Link
                className={`button--ghost content-library-controls__ghost ${
                  activeTargets === "with" ? "content-library-controls__ghost--active" : ""
                }`}
                href={buildContentListHref({
                  q: query,
                  sort: activeSort,
                  status: activeStatus,
                  targets: activeTargets === "with" ? "all" : "with",
                })}
              >
                <span aria-hidden="true">
                  <svg fill="none" viewBox="0 0 20 20">
                    <path d="M4 6H16M6.5 10H13.5M8.5 14H11.5" stroke="currentColor" strokeLinecap="round" strokeWidth="1.5" />
                  </svg>
                </span>
                {activeTargets === "with" ? "Targets only" : "Filters"}
              </Link>
              <Link
                className="button--ghost content-library-controls__ghost"
                href={buildContentListHref({
                  q: query,
                  sort: activeSort === "recent" ? "oldest" : "recent",
                  status: activeStatus,
                  targets: activeTargets,
                })}
              >
                <span aria-hidden="true">
                  <svg fill="none" viewBox="0 0 20 20">
                    <path d="M6 7L10 11L14 7" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" />
                  </svg>
                </span>
                Sort: {activeSort === "recent" ? "Recent" : "Oldest"}
              </Link>
            </div>
          </div>
        </section>

        <section className="content-library-posts">
          <div className="section-header content-library-posts__header">
            <div className="section-header__copy">
              <p className="section-header__eyebrow">Your posts</p>
              <h2 className="section-header__title content-library-posts__title">
                Everything your workspace is working on
              </h2>
              <p className="section-header__subtitle content-library__summary-copy">
                {totalCount} post{totalCount === 1 ? "" : "s"} total. {draftCount} draft
                {draftCount === 1 ? "" : "s"} - {readyCount} ready to publish.
              </p>
              <p className="table__subcopy">
                {requireReviewApproval
                  ? "This workspace requires admin approval before channel versions can be scheduled."
                  : "This workspace keeps approval optional, so ready channel versions can be scheduled without admin signoff."}
              </p>
            </div>
          </div>

          {state.status !== "ready" ? (
            <div className="empty-state">
              <p className="table__copy">{state.message}</p>
            </div>
          ) : (
            <div className="content-library-grid">
              {state.items.map((contentItem) => {
                const { hiddenHandles, visibleTargets } = getVisibleTargets(contentItem.targets);
                const hiddenTargetsLabel = hiddenHandles.join(", ");

                return (
                <article className={getStatusCardClassName(contentItem.status)} key={contentItem.id}>
                  <div className="content-library-card__top">
                    <div>
                      <h3 className="content-library-card__title">
                        {getContentLabel(contentItem.title, contentItem.body)}
                      </h3>
                      <p className="content-library-card__meta" style={{ marginTop: "0.35rem" }}>
                        {getReviewSummaryLabel(contentItem.reviewSummary)}
                      </p>
                    </div>
                    <div style={{ display: "grid", gap: "0.45rem", justifyItems: "end" }}>
                      <span className="content-library-draft-pill">
                        {getStatusLabel(contentItem.status)}
                      </span>
                      <span className={getReviewSummaryTone(contentItem.reviewSummary)}>
                        {contentItem.reviewSummary.readyForReviewCount > 0
                          ? "Needs review"
                          : contentItem.reviewSummary.approvedCount > 0
                            ? "Approved"
                            : "Draft workflow"}
                      </span>
                    </div>
                  </div>

                  <div className="content-library-card__body">
                    <p className="content-library-card__snippet">{getContentPreview(contentItem.body)}</p>
                    <p className="content-library-card__meta">
                      Edited {formatTimestamp(contentItem.updatedAt)} • {contentItem.variantCount} variant
                      {contentItem.variantCount === 1 ? "" : "s"}
                    </p>
                    {getReviewAttributionLabel(contentItem.reviewSummary) ? (
                      <p className="content-library-card__meta">
                        {getReviewAttributionLabel(contentItem.reviewSummary)}
                      </p>
                    ) : null}
                  </div>

                  <div className="content-library-card__targets">
                    <div className="content-library-card__targets-row">
                      <span className="content-library-card__targets-label">Publishing to</span>
                      {!isReadOnly ? (
                        <Link className="content-library-card__targets-manage" href={`/content/${contentItem.id}`}>
                          Manage targets
                        </Link>
                      ) : null}
                    </div>
                    <div className="content-library-card__target-list">
                      {visibleTargets.length > 0 ? (
                        visibleTargets.map((target) => (
                          <span className="content-library-card__target-pill" key={target.id}>
                            <span
                              className={`content-library-card__target-icon content-library-card__target-icon--${target.platform}`}
                              aria-hidden="true"
                            >
                              <TargetIcon platform={target.platform} />
                            </span>
                            <span className="content-library-card__target-handle">{target.handle}</span>
                          </span>
                        ))
                      ) : (
                        <span className="content-library-card__target-empty">No targets selected</span>
                      )}
                      {hiddenHandles.length > 0 ? (
                        <span
                          className="content-library-card__target-pill content-library-card__target-pill--more"
                          title={hiddenTargetsLabel}
                        >
                          +{hiddenHandles.length} more
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="content-library-card__footer">
                    <div className="content-library-card__actions">
                      <Link className="button content-library-card__open" href={`/content/${contentItem.id}`}>
                        Open
                      </Link>
                      {!isReadOnly ? (
                        <>
                          <Link className="content-library-card__edit-button" href={`/content/${contentItem.id}`}>
                            Edit
                          </Link>
                          {canApproveFromList && contentItem.reviewSummary.readyForReviewCount > 0 ? (
                            <form action={approveContentReviewItems}>
                              <input name="contentId" type="hidden" value={contentItem.id} />
                              <button className="content-library-card__ready-button" type="submit">
                                Approve waiting
                              </button>
                            </form>
                          ) : null}
                          {contentItem.status !== "ready" ? (
                            <form action={setContentStatus}>
                              <input name="contentId" type="hidden" value={contentItem.id} />
                              <input name="status" type="hidden" value="ready" />
                              <button className="content-library-card__ready-button" type="submit">
                                Mark ready
                              </button>
                            </form>
                          ) : (
                            <form action={setContentStatus}>
                              <input name="contentId" type="hidden" value={contentItem.id} />
                              <input name="status" type="hidden" value="draft" />
                              <button className="content-library-card__ready-button" type="submit">
                                Move to draft
                              </button>
                            </form>
                          )}
                        </>
                      ) : null}
                    </div>
                    {!isReadOnly ? (
                      <details className="content-library-card__delete">
                        <summary className="content-library-card__delete-link">
                          Delete
                        </summary>
                        <div className="content-library-card__delete-panel">
                          <p className="content-library-card__delete-copy">
                            Delete permanently. If this post already has publishing history, the app will block deletion and ask you to archive it instead.
                          </p>
                          <form action={deleteContent}>
                            <input name="contentId" type="hidden" value={contentItem.id} />
                            <button
                              className="content-library-card__menu-action content-library-card__menu-action--danger"
                              type="submit"
                            >
                              Confirm delete
                            </button>
                          </form>
                        </div>
                      </details>
                    ) : null}
                  </div>
                </article>
              )})}

              <article className="content-library-add-card">
                <div className="content-library-add-card__inner">
                  <span aria-hidden="true" className="content-library-add-card__plus">
                    +
                  </span>
                  <h3 className="content-library-add-card__title">
                    {state.items.length === 0
                      ? firstRunGuidance?.title ?? "Start another post"
                      : "Start another post"}
                  </h3>
                  <p className="content-library-add-card__copy">
                    {isReadOnly
                      ? "This workspace is read-only for you. Admins and members can create the next post from their own session."
                      : state.items.length === 0
                      ? firstRunGuidance?.copy ??
                        "Use the inline composer above to capture the next message you want to shape across channels."
                      : "Use the inline composer above to capture the next message you want to shape across channels."}
                  </p>
                </div>
              </article>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
