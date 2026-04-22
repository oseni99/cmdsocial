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

function getContentLabel(body: string) {
  const compact = body.replace(/\s+/g, " ").trim();

  if (!compact) {
    return "Untitled content item";
  }

  return compact.length > 72 ? `${compact.slice(0, 72).trimEnd()}...` : compact;
}

function getContentPreview(body: string) {
  const compact = body.replace(/\s+/g, " ").trim();

  if (!compact) {
    return "Open the content item to start shaping the core post and platform versions.";
  }

  return compact.length > 180 ? `${compact.slice(0, 180).trimEnd()}...` : compact;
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
  const firstRunGuidance =
    state.status === "ready" && connectionsState?.status === "ready"
      ? getFirstRunGuidance({
          contentCount: state.items.length,
          connectionCount: connectionsState.summary.totalConnections,
        })
      : null;

  return (
    <main>
      <div className="shell workspace-page">
        <section className="hero">
          <div className="hero__content">
            <div className="hero__copy-wrap">
              <p className="hero__eyebrow">Content library</p>
              <h1 className="hero__title">Write the main post once, then tailor it where you need to.</h1>
              <p className="hero__copy">
                This is where your posts start. Write the main version here, then open a
                post when you want to fine-tune the wording, media, or publishing setup for
                a specific channel.
              </p>
            </div>
            <div className="stats">
              <article className="stat">
                <p className="stat__title">Workspace</p>
                <p className="stat__value">
                  {state.status === "ready" ? state.workspace.name : "Waiting for setup"}
                </p>
                <p className="stat__copy">
                  {state.status === "ready"
                    ? `Primary owner: ${state.workspace.ownerName ?? state.workspace.ownerEmail}`
                    : "Connect the local database and seed the demo workspace to unlock content."}
                </p>
              </article>
              <article className="stat">
                <p className="stat__title">Posts in progress</p>
                <p className="stat__value">{state.status === "ready" ? state.items.length : 0}</p>
                <p className="stat__copy">
                  Drafts, ready posts, and archived work all stay in one place so your
                  publishing plan is easier to manage.
                </p>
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
              {feedback === "error" ? "Something needs attention" : "Update saved"}
            </p>
            <p className="feedback-banner__copy">{message}</p>
          </section>
        ) : null}

        <section className="panel section split-layout">
          <article className="card form-card">
            <div>
              <p className="section__eyebrow">New content</p>
              <h2 className="section__title form-card__title">Start with the post you want to share.</h2>
            </div>
            <p className="card__copy">
              Capture the core message first. Once it feels right, open the post and make
              only the channel-specific changes that actually improve it.
            </p>
            {feedback === "error" && form === "create" && message ? (
              <p className="form-feedback form-feedback--error">{message}</p>
            ) : null}
            <form action={createContent} className="form-stack">
              <label className="field">
                <span className="field__label">Core content</span>
                <textarea
                  className="field__textarea"
                  name="body"
                  placeholder="Write the core message you want to adapt across platforms."
                  rows={8}
                  required
                />
              </label>
              <button className="button" type="submit">
                Create content
              </button>
            </form>
          </article>

          <article className="panel section">
            <div>
              <p className="section__eyebrow">Content library</p>
              <h2 className="section__title form-card__title">Everything your workspace is planning to publish.</h2>
            </div>
            {state.status === "ready" ? (
              <div className="content-library__summary">
                <span className="content-summary-pill">Total {state.items.length}</span>
                <span className="content-summary-pill content-summary-pill--draft">
                  Draft {draftCount}
                </span>
                <span className="content-summary-pill content-summary-pill--ready">
                  Ready {readyCount}
                </span>
                <span className="content-summary-pill content-summary-pill--archived">
                  Archived {archivedCount}
                </span>
              </div>
            ) : null}
            {state.status !== "ready" ? (
              <div className="empty-state">
                <p className="table__copy">{state.message}</p>
              </div>
            ) : state.items.length === 0 ? (
              <div className="empty-state">
                <p className="section__eyebrow">
                  {firstRunGuidance?.eyebrow ?? "First content"}
                </p>
                <h3 className="card__title">
                  {firstRunGuidance?.title ?? "Create your first post"}
                </h3>
                <p className="table__copy">
                  {firstRunGuidance?.copy ??
                    "No posts yet. Start one here or turn an idea into a post so you can begin scheduling."}
                </p>
                {firstRunGuidance?.secondaryAction ? (
                  <div className="content-card__actions" style={{ marginTop: "1rem" }}>
                    <Link className="button--ghost" href={firstRunGuidance.secondaryAction.href}>
                      {firstRunGuidance.secondaryAction.label}
                    </Link>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="list-stack">
                {state.items.map((contentItem) => (
                  <article className="record-card" key={contentItem.id}>
                    <div className="record-card__top">
                      <div>
                        <h3 className="card__title">{getContentLabel(contentItem.body)}</h3>
                        <p className="table__copy">
                          Updated {formatDate(contentItem.updatedAt)} · Variants {contentItem.variantCount}
                        </p>
                      </div>
                      <span className={`status-pill status-pill--${contentItem.status}`}>{contentItem.status}</span>
                    </div>
                    <div className="record-card__body">
                      <p className="card__copy">{getContentPreview(contentItem.body)}</p>
                      <div className="content-card__meta">
                        <span className="chip">Updated {formatDate(contentItem.updatedAt)}</span>
                        <span className="chip">Variants {contentItem.variantCount}</span>
                        <span className="chip">Stage {contentItem.status}</span>
                      </div>
                    </div>
                    <div className="content-card__actions">
                      <div className="action-cluster">
                        <Link className="button" href={`/content/${contentItem.id}`}>
                          Open content
                        </Link>
                        {contentItem.status === "archived" ? (
                          <form action={setContentStatus}>
                            <input name="contentId" type="hidden" value={contentItem.id} />
                            <input name="status" type="hidden" value="draft" />
                            <button className="button--ghost" type="submit">
                              Restore to draft
                            </button>
                          </form>
                        ) : contentItem.status !== "ready" ? (
                          <form action={setContentStatus}>
                            <input name="contentId" type="hidden" value={contentItem.id} />
                            <input name="status" type="hidden" value="ready" />
                            <button className="button--ghost" type="submit">
                              Mark ready
                            </button>
                          </form>
                        ) : (
                          <form action={setContentStatus}>
                            <input name="contentId" type="hidden" value={contentItem.id} />
                            <input name="status" type="hidden" value="draft" />
                            <button className="button--ghost" type="submit">
                              Move back to draft
                            </button>
                          </form>
                        )}
                      </div>
                      <div className="action-cluster action-cluster--secondary">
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
                        ) : null}
                        <details className="editor-panel compact-form">
                          <summary className="editor-panel__summary">Delete</summary>
                          <form action={deleteContent} className="form-stack compact-form">
                            <input name="contentId" type="hidden" value={contentItem.id} />
                            <p className="table__subcopy">
                              Delete is permanent. If this content already has publishing history, the app will block delete and ask you to archive it instead.
                            </p>
                            <div className="action-row">
                              <button className="button--ghost" type="submit">
                                Confirm delete
                              </button>
                            </div>
                          </form>
                        </details>
                      </div>
                    </div>
                    <details
                      className="editor-panel"
                      open={feedback === "error" && form === "edit" && focusContentId === contentItem.id}
                    >
                      <summary className="editor-panel__summary">Edit content</summary>
                      <form action={updateContentListItem} className="form-stack compact-form">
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
                  </article>
                ))}
              </div>
            )}
          </article>
        </section>
      </div>
    </main>
  );
}
