import Link from "next/link";

import {
  createContent,
  deleteContent,
  duplicateContent,
  setContentStatus,
  updateContentListItem,
} from "./actions";
import { getContentWorkspaceState } from "@/lib/db/workspace";
import { getConnectionsWorkspaceState } from "@/lib/connections/service";
import { getFirstRunGuidance } from "@/lib/onboarding/first-run";

export const dynamic = "force-dynamic";

type ContentListPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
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

function formatTimestamp(date: Date) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function getContentLabel(body: string) {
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

function TargetIcon({ platform }: { platform: "x" | "linkedin" | "instagram" | "threads" | "facebook" }) {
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
  }
}

const contentMetricCards = [
  { key: "total", label: "Total posts", icon: "posts" as const },
  { key: "drafts", label: "Drafts", icon: "drafts" as const },
  { key: "ready", label: "Ready to publish", icon: "ready" as const },
  { key: "published", label: "Published this week", icon: "published" as const },
];

const inlineTargetPlatforms = ["x", "linkedin", "instagram", "threads", "facebook"] as const;
const exampleTargets = ["x", "linkedin", "threads"] as const;

export default async function ContentListPage({ searchParams }: ContentListPageProps) {
  const resolvedSearchParams = (await searchParams) ?? {};
  const state = await getContentWorkspaceState();
  const connectionsState = state.status === "ready" ? await getConnectionsWorkspaceState() : null;
  const feedback = getSingleParam(resolvedSearchParams, "feedback");
  const message = getSingleParam(resolvedSearchParams, "message");
  const form = getSingleParam(resolvedSearchParams, "form");
  const focusContentId = Number(getSingleParam(resolvedSearchParams, "focusContentId") ?? 0);
  const draftCount =
    state.status === "ready"
      ? state.items.filter((item) => item.status === "draft").length
      : 0;
  const readyCount =
    state.status === "ready"
      ? state.items.filter((item) => item.status === "ready").length
      : 0;
  const archivedCount =
    state.status === "ready"
      ? state.items.filter((item) => item.status === "archived").length
      : 0;
  const totalCount = state.status === "ready" ? state.items.length : 0;
  const publishedThisWeekCount = 0;
  const firstRunGuidance =
    state.status === "ready" && connectionsState?.status === "ready"
      ? getFirstRunGuidance({
          contentCount: state.items.length,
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
              <p className="soft-pill soft-pill--active content-library-hero__pill">• Content library</p>
              <h1 className="product-title content-library-hero__title">
                <span className="content-library-hero__title-strong">Write once.</span>{" "}
                <span className="content-library-hero__title-soft">Tailor everywhere.</span>
              </h1>
              <p className="product-subtitle content-library-hero__subtitle">
                Build the core message once, then open any post when you want to adapt the wording,
                media, and publishing setup for each channel.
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
              <span className="content-summary-pill content-summary-pill--ready">Core draft</span>
            </div>

            {feedback === "error" && form === "create" && message ? (
              <p className="form-feedback form-feedback--error">{message}</p>
            ) : null}

            <label className="content-inline-composer__body">
              <span className="sr-only">Create a new post</span>
              <textarea
                className="content-inline-composer__textarea"
                name="body"
                placeholder="What’s the main idea you want to share across your channels?"
                required
                rows={6}
              />
            </label>

            <div className="content-inline-composer__toolbar">
              <div className="content-inline-composer__tools">
                <button className="button--ghost content-inline-composer__ghost" type="button">
                  Media
                </button>
                <button className="button--ghost content-inline-composer__ghost" type="button">
                  Link
                </button>
                <button className="content-inline-composer__assist" type="button">
                  <span aria-hidden="true">
                    <svg fill="none" viewBox="0 0 20 20">
                      <path d="M10 2.8L11.8 8.2L17.2 10L11.8 11.8L10 17.2L8.2 11.8L2.8 10L8.2 8.2L10 2.8Z" fill="currentColor" />
                    </svg>
                  </span>
                  AI assist
                </button>
              </div>
              <div className="content-inline-composer__actions">
                <div className="content-inline-composer__targets">
                  <span className="content-inline-composer__targets-label">Targets:</span>
                  <div className="content-inline-composer__targets-icons">
                    {inlineTargetPlatforms.map((platform) => (
                      <span
                        key={platform}
                        className={`content-inline-composer__target-icon content-inline-composer__target-icon--${platform}`}
                        aria-hidden="true"
                      >
                        <TargetIcon platform={platform} />
                      </span>
                    ))}
                    <span className="content-inline-composer__target-more" aria-hidden="true">
                      <svg fill="none" viewBox="0 0 16 16">
                        <path d="M4 6L8 10L12 6" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" />
                      </svg>
                    </span>
                  </div>
                </div>
                <button className="button" type="submit">
                  Create draft
                </button>
              </div>
            </div>
          </form>
        </section>

        <section className="product-surface content-library-controls">
          <div className="toolbar-row content-library-controls__search-row">
            <label className="content-library-search">
              <span aria-hidden="true" className="content-library-search__icon">
                <svg fill="none" viewBox="0 0 20 20">
                  <circle cx="9" cy="9" r="5.5" stroke="currentColor" strokeWidth="1.5" />
                  <path d="M13.2 13.2L17 17" stroke="currentColor" strokeLinecap="round" strokeWidth="1.5" />
                </svg>
              </span>
              <input placeholder="Search posts, snippets, or recent drafts" type="search" />
            </label>
            <div className="toolbar-row content-library-controls__buttons">
              <button className="button--ghost content-library-controls__ghost" type="button">
                <span aria-hidden="true">
                  <svg fill="none" viewBox="0 0 20 20">
                    <path d="M4 6H16M6.5 10H13.5M8.5 14H11.5" stroke="currentColor" strokeLinecap="round" strokeWidth="1.5" />
                  </svg>
                </span>
                Filters
              </button>
              <button className="button--ghost content-library-controls__ghost" type="button">
                <span aria-hidden="true">
                  <svg fill="none" viewBox="0 0 20 20">
                    <path d="M6 7L10 11L14 7" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" />
                  </svg>
                </span>
                Sort: Recent
              </button>
            </div>
          </div>
          <div className="toolbar-row content-library-controls__status-row" aria-label="Status filters">
            <span className="soft-pill soft-pill--neutral content-library-status-pill content-library-status-pill--active">
              All {totalCount}
            </span>
            <span className="soft-pill soft-pill--neutral content-library-status-pill">Drafts {draftCount}</span>
            <span className="soft-pill soft-pill--neutral content-library-status-pill">Ready {readyCount}</span>
            <span className="soft-pill soft-pill--neutral content-library-status-pill">Published {publishedThisWeekCount}</span>
            <span className="soft-pill soft-pill--neutral content-library-status-pill">Archived {archivedCount}</span>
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
            </div>
          </div>

          {state.status !== "ready" ? (
            <div className="empty-state">
              <p className="table__copy">{state.message}</p>
            </div>
          ) : (
            <div className="content-library-grid">
              {state.items.map((contentItem) => (
                <article className="content-library-card" key={contentItem.id}>
                  <div className="content-library-card__top">
                    <span className="content-library-draft-pill">
                      {contentItem.status === "ready" ? "Ready" : contentItem.status === "archived" ? "Archived" : "Draft"}
                    </span>
                    <span className="content-library-card__timestamp">
                      {formatTimestamp(contentItem.updatedAt)}
                    </span>
                  </div>

                  <div className="content-library-card__body">
                    <h3 className="content-library-card__title">{getContentLabel(contentItem.body)}</h3>
                    <p className="content-library-card__snippet">{getContentPreview(contentItem.body)}</p>
                  </div>

                  <div className="content-library-card__targets">
                    <div className="content-library-card__targets-row">
                      <span className="content-library-card__targets-label">Targets</span>
                      <span className="content-library-card__targets-count">
                        {contentItem.variantCount} variant{contentItem.variantCount === 1 ? "" : "s"}
                      </span>
                    </div>
                    <div className="content-library-card__targets-icons">
                      {exampleTargets.map((platform) => (
                        <span
                          key={platform}
                          className={`content-inline-composer__target-icon content-inline-composer__target-icon--${platform}`}
                          aria-hidden="true"
                        >
                          <TargetIcon platform={platform} />
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="content-library-card__footer">
                    <div className="content-library-card__actions">
                      <Link className="button content-library-card__open" href={`/content/${contentItem.id}`}>
                        Open
                      </Link>
                      <details
                        className="editor-panel compact-form content-library-card__inline-edit"
                        open={feedback === "error" && form === "edit" && focusContentId === contentItem.id}
                      >
                        <summary className="button--ghost content-library-card__summary-button">Edit</summary>
                        <form action={updateContentListItem} className="form-stack compact-form content-library-card__edit-form">
                          <input name="contentId" type="hidden" value={contentItem.id} />
                          <label className="field">
                            <span className="field__label">Core content</span>
                            <textarea
                              className="field__textarea"
                              defaultValue={contentItem.body}
                              name="body"
                              rows={6}
                            />
                          </label>
                          <button className="button" type="submit">
                            Save content
                          </button>
                        </form>
                      </details>
                      <form action={duplicateContent}>
                        <input name="contentId" type="hidden" value={contentItem.id} />
                        <button className="button--ghost" type="submit">
                          Duplicate
                        </button>
                      </form>
                      {contentItem.status !== "archived" ? (
                        <form action={setContentStatus}>
                          <input name="contentId" type="hidden" value={contentItem.id} />
                          <input name="status" type="hidden" value="archived" />
                          <button className="button--ghost" type="submit">
                            Archive
                          </button>
                        </form>
                      ) : (
                        <form action={setContentStatus}>
                          <input name="contentId" type="hidden" value={contentItem.id} />
                          <input name="status" type="hidden" value="draft" />
                          <button className="button--ghost" type="submit">
                            Restore
                          </button>
                        </form>
                      )}
                    </div>
                    <details className="editor-panel compact-form content-library-card__delete">
                      <summary className="content-library-card__delete-button">Delete</summary>
                      <form action={deleteContent} className="form-stack compact-form content-library-card__delete-form">
                        <input name="contentId" type="hidden" value={contentItem.id} />
                        <p className="table__subcopy">
                          Delete is permanent. If this post already has publishing history, archive it instead.
                        </p>
                        <button className="button--ghost" type="submit">
                          Confirm delete
                        </button>
                      </form>
                    </details>
                  </div>
                </article>
              ))}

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
                    {state.items.length === 0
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
