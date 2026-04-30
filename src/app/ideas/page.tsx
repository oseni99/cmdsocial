import Link from "next/link";

import { createIdea, convertIdeaToDraft, setIdeaStatus, updateIdea } from "./actions";
import { getIdeasWorkspaceState } from "@/lib/db/workspace";

export const dynamic = "force-dynamic";

type IdeasPageProps = {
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

export default async function IdeasPage({ searchParams }: IdeasPageProps) {
  const resolvedSearchParams = (await searchParams) ?? {};
  const state = await getIdeasWorkspaceState();
  const isReadOnly = state.status === "ready" && state.workspace.role === "viewer";
  const feedback = getSingleParam(resolvedSearchParams, "feedback");
  const message = getSingleParam(resolvedSearchParams, "message");
  const form = getSingleParam(resolvedSearchParams, "form");
  const focusIdeaId = Number(getSingleParam(resolvedSearchParams, "focusIdeaId") ?? 0);

  return (
    <main>
      <div className="shell workspace-page">
        <section className="hero">
          <div className="hero__content">
            <div className="hero__copy-wrap">
              <p className="hero__eyebrow">
                {isReadOnly ? "Ideas review" : "Ideas inbox"}
              </p>
              <h1 className="hero__title">
                {isReadOnly
                  ? "Review the strongest ideas your workspace is holding onto."
                  : "Capture quickly, then move only the strongest ideas forward."}
              </h1>
              <p className="hero__copy">
                {isReadOnly
                  ? "You can scan active and archived ideas here, then hand off any edits or conversions to an admin or member."
                  : "Save rough thoughts here first, then turn the strongest ones into real posts when you are ready to shape them properly."}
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
                    ? `Owned by ${state.workspace.ownerName ?? state.workspace.ownerEmail}`
                    : "Start Postgres and seed the app to populate a default workspace."}
                </p>
              </article>
              <article className="stat">
                <p className="stat__title">Ideas saved</p>
                <p className="stat__value">{state.status === "ready" ? state.items.length : 0}</p>
                <p className="stat__copy">
                  Active and archived ideas stay together here before you turn them into posts.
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

        {isReadOnly ? (
          <section className="panel feedback-banner">
            <p className="feedback-banner__title">Viewer access</p>
            <p className="feedback-banner__copy">
              You can review ideas in this workspace, but only admins and members can create, edit,
              archive, or convert them into content.
            </p>
          </section>
        ) : null}

        <section className="panel section split-layout">
          <article className="card form-card">
            <div>
              <p className="section__eyebrow">New idea</p>
              <h2 className="section__title form-card__title">Save something you may want to turn into a post later.</h2>
            </div>
            {isReadOnly ? (
              <p className="card__copy">
                This workspace is read-only for you. You can review saved ideas here, but an admin
                or member needs to create new ones.
              </p>
            ) : (
              <>
                <p className="card__copy">
                  Keep this rough on purpose. The goal is to save the thought before it
                  disappears, then come back later when you are ready to turn it into a post.
                </p>
                {feedback === "error" && form === "create" && message ? (
                  <p className="form-feedback form-feedback--error">{message}</p>
                ) : null}
                <form action={createIdea} className="form-stack">
                  <label className="field">
                    <span className="field__label">Title</span>
                    <input className="field__input" name="title" placeholder="Optional headline or angle" />
                  </label>
                  <label className="field">
                    <span className="field__label">Body</span>
                    <textarea
                      className="field__textarea"
                      name="body"
                      placeholder="Capture the raw thought, story, or lesson."
                      rows={6}
                      required
                    />
                  </label>
                  <label className="field">
                    <span className="field__label">Tags</span>
                    <input
                      className="field__input"
                      name="tags"
                      placeholder="growth, founder journey, product updates"
                    />
                  </label>
                  <button className="button" type="submit">
                    Save idea
                  </button>
                </form>
              </>
            )}
          </article>

          <article className="panel section">
            <div>
              <p className="section__eyebrow">Inbox</p>
              <h2 className="section__title form-card__title">Ideas your workspace is still holding onto.</h2>
            </div>
            {state.status !== "ready" ? (
              <div className="empty-state">
                <p className="table__copy">{state.message}</p>
              </div>
            ) : state.items.length === 0 ? (
              <div className="empty-state">
                <p className="table__copy">No ideas yet. Save the first one with the form on the left.</p>
              </div>
            ) : (
              <div className="list-stack">
                {state.items.map((idea) => (
                  <article className="record-card" key={idea.id}>
                    <div className="record-card__top">
                      <div>
                        <h3 className="card__title">{idea.title ?? "Untitled idea"}</h3>
                        <p className="table__copy">
                          Updated {formatDate(idea.updatedAt)} · Created {formatDate(idea.createdAt)}
                        </p>
                      </div>
                      <span className={`status-pill status-pill--${idea.status}`}>{idea.status}</span>
                    </div>
                    <p className="card__copy">{idea.body}</p>
                    {idea.tags.length > 0 ? (
                      <div className="chip-row">
                        {idea.tags.map((tag) => (
                          <span className="chip" key={tag}>
                            {tag}
                          </span>
                        ))}
                      </div>
                    ) : null}
                    {!isReadOnly ? (
                      <>
                        <div className="action-row">
                          {idea.status === "active" ? (
                            <>
                              <form action={convertIdeaToDraft}>
                                <input name="ideaId" type="hidden" value={idea.id} />
                                <button className="button" type="submit">
                                  Turn into content
                                </button>
                              </form>
                              <Link className="button--ghost" href={`/content/${idea.id}`}>
                                Open content
                              </Link>
                              <form action={setIdeaStatus}>
                                <input name="ideaId" type="hidden" value={idea.id} />
                                <input name="status" type="hidden" value="archived" />
                                <button className="button--ghost" type="submit">
                                  Archive
                                </button>
                              </form>
                            </>
                          ) : idea.status === "archived" ? (
                            <>
                              <Link className="button--ghost" href={`/content/${idea.id}`}>
                                Open content
                              </Link>
                              <form action={setIdeaStatus}>
                                <input name="ideaId" type="hidden" value={idea.id} />
                                <input name="status" type="hidden" value="active" />
                                <button className="button--ghost" type="submit">
                                  Restore
                                </button>
                              </form>
                            </>
                          ) : null}
                        </div>
                        <details
                          className="editor-panel"
                          open={feedback === "error" && form === "edit" && focusIdeaId === idea.id}
                        >
                          <summary className="editor-panel__summary">Edit idea</summary>
                          <form action={updateIdea} className="form-stack compact-form">
                            <input name="ideaId" type="hidden" value={idea.id} />
                            <label className="field">
                              <span className="field__label">Title</span>
                              <input
                                className="field__input"
                                defaultValue={idea.title ?? ""}
                                name="title"
                                placeholder="Optional headline or angle"
                              />
                            </label>
                            <label className="field">
                              <span className="field__label">Body</span>
                              <textarea
                                className="field__textarea"
                                defaultValue={idea.body}
                                name="body"
                                rows={5}
                              />
                            </label>
                            <label className="field">
                              <span className="field__label">Tags</span>
                              <input
                                className="field__input"
                                defaultValue={idea.tags.join(", ")}
                                name="tags"
                                placeholder="growth, founder journey, product updates"
                              />
                            </label>
                            <button className="button" type="submit">
                              Save changes
                            </button>
                          </form>
                        </details>
                      </>
                    ) : null}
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
