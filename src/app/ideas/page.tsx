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
              <p className="hero__eyebrow">Ideas inbox</p>
              <h1 className="hero__title">Capture quickly, then promote the winners.</h1>
              <p className="hero__copy">
                This is the lightweight capture inbox. Save rough thoughts here, then
                turn the best ones into real content when you are ready to shape them.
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
                <p className="stat__title">Ideas loaded</p>
                <p className="stat__value">{state.status === "ready" ? state.items.length : 0}</p>
                <p className="stat__copy">Active and archived ideas stay in one lighter-weight inbox.</p>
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
              {feedback === "error" ? "Something needs attention" : "Update saved"}
            </p>
            <p className="feedback-banner__copy">{message}</p>
          </section>
        ) : null}

        <section className="panel section split-layout">
          <article className="card form-card">
            <div>
              <p className="section__eyebrow">New idea</p>
              <h2 className="section__title form-card__title">Add something worth developing later</h2>
            </div>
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
          </article>

          <article className="panel section">
            <div>
              <p className="section__eyebrow">Inbox</p>
              <h2 className="section__title form-card__title">Ideas already in the workspace</h2>
            </div>
            {state.status !== "ready" ? (
              <div className="empty-state">
                <p className="table__copy">{state.message}</p>
              </div>
            ) : state.items.length === 0 ? (
              <div className="empty-state">
                <p className="table__copy">No ideas yet. Create one with the form on the left.</p>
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
                    <div className="action-row">
                      <Link className="button--ghost" href={`/content/${idea.id}`}>
                        Open content
                      </Link>
                      {idea.status === "active" ? (
                        <>
                          <form action={convertIdeaToDraft}>
                            <input name="ideaId" type="hidden" value={idea.id} />
                            <button className="button" type="submit">
                              Turn into content
                            </button>
                          </form>
                          <form action={setIdeaStatus}>
                            <input name="ideaId" type="hidden" value={idea.id} />
                            <input name="status" type="hidden" value="archived" />
                            <button className="button--ghost" type="submit">
                              Archive
                            </button>
                          </form>
                        </>
                      ) : idea.status === "archived" ? (
                        <form action={setIdeaStatus}>
                          <input name="ideaId" type="hidden" value={idea.id} />
                          <input name="status" type="hidden" value="active" />
                          <button className="button--ghost" type="submit">
                            Restore
                          </button>
                        </form>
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
