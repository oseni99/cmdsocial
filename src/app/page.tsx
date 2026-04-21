import Link from "next/link";

import { getCurrentSession } from "@/lib/auth/session";

const workspaceAreas = [
  {
    title: "Ideas Inbox",
    copy: "Capture rough thoughts quickly, keep them lightweight, and move the strongest ones into real content when they are ready.",
    chips: ["Quick capture", "Lightweight", "Turn into content"],
  },
  {
    title: "Content Hub",
    copy: "Write the core post once, then adapt one platform at a time from the same content detail view.",
    chips: ["Core post", "Variants", "Validation"],
  },
  {
    title: "Publishing",
    copy: "Schedule content confidently and keep the latest attempt, retry, and reconnect states visible in one place.",
    chips: ["Scheduled", "History", "Retry flow"],
  },
  {
    title: "Connections",
    copy: "Track each linked account, its health, and whether a reconnect is needed before publish time.",
    chips: ["OAuth health", "Account labels", "Reconnect prompts"],
  },
];

const milestones = [
  {
    title: "Create",
    copy: "Start with one content item, keep the core message central, and adapt it cleanly per platform.",
    subcopy: "Authoring loop",
  },
  {
    title: "Connect",
    copy: "Keep real publishing accounts healthy so content can move into the scheduler without surprise reconnect blockers.",
    subcopy: "Account health",
  },
  {
    title: "Publish",
    copy: "Use the worker-backed publishing flow to schedule, retry, reschedule, and inspect delivery states with confidence.",
    subcopy: "Delivery layer",
  },
];

export default async function Home() {
  const session = await getCurrentSession();

  return (
    <main>
      <div className="shell">
        <section className="hero">
          <div className="hero__content">
            <div className="hero__copy-wrap">
              <p className="hero__eyebrow">Command center</p>
              <h1 className="hero__title">Create once. Connect clearly. Publish with confidence.</h1>
              <p className="hero__copy">
                CMD Social now feels much closer to the real workflow: create content,
                adapt it per platform, connect the right accounts, and watch scheduled
                posts move through publishing with clear health and history.
              </p>
              <div className="hero__actions">
                {session ? (
                  <>
                    <Link className="button" href="/content">
                      Create content
                    </Link>
                    <Link className="button--ghost" href="/publishing">
                      Open publishing
                    </Link>
                    <Link className="button--ghost" href="/connections">
                      Manage connections
                    </Link>
                  </>
                ) : (
                  <>
                    <Link className="button" href="/signup">
                      Create account
                    </Link>
                    <Link className="button--ghost" href="/login">
                      Log in
                    </Link>
                  </>
                )}
              </div>
            </div>
            <div className="stats">
              <article className="stat">
                <p className="stat__title">Primary loop</p>
                <p className="stat__value">Create → adapt → schedule</p>
                <p className="stat__copy">The product is now centered on one content item flowing cleanly into connected-account publishing.</p>
              </article>
              <article className="stat">
                <p className="stat__title">Live text platforms</p>
                <p className="stat__value">X, LinkedIn, Threads-ready</p>
                <p className="stat__copy">Text-first architecture is now the main lane, with Facebook and Meta discovery extending that system.</p>
              </article>
              <article className="stat">
                <p className="stat__title">Operational model</p>
                <p className="stat__value">Worker-backed publishing</p>
                <p className="stat__copy">Publishing now has retries, health visibility, reconnect guidance, and explicit worker heartbeat tracking.</p>
              </article>
            </div>
          </div>
          <nav className="nav" aria-label="Primary workspace areas">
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

        <section className="panel section" id="workspace">
          <p className="section__eyebrow">Main surfaces</p>
          <h2 className="section__title">The workspace now maps to the real publishing flow</h2>
          <p className="section__copy">
            Ideas stay lightweight, content stays central, and publishing plus
            connections now support the same shared delivery model.
          </p>
          <div className="grid">
            {workspaceAreas.map((area) => (
              <article className="card" key={area.title}>
                <h3 className="card__title">{area.title}</h3>
                <p className="card__copy">{area.copy}</p>
                <div className="chip-row">
                  {area.chips.map((chip) => (
                    <span className="chip" key={chip}>
                      {chip}
                    </span>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="panel section" id="model">
          <p className="section__eyebrow">Workflow model</p>
          <h2 className="section__title">Authoring and delivery now feel like one system</h2>
          <p className="section__copy">
            Content items answer what you want to say. Publications answer where
            and when that content should go. Keeping those layers separate is what
            makes the publishing flow feel reliable instead of fragile.
          </p>
          <div className="table">
            <article className="table__row">
              <div>
                <h3 className="table__title">Idea → Content item → Variant</h3>
                <p className="table__copy">Create and adapt</p>
              </div>
              <p className="table__copy">
                Start rough if you need to, then move into one core content item and
                branch the versions that actually need platform-specific wording.
              </p>
              <p className="table__subcopy">This is why the editor now feels more like one workbench than separate tools.</p>
            </article>
            <article className="table__row">
              <div>
                <h3 className="table__title">Variant → Publication</h3>
                <p className="table__copy">Schedule and deliver</p>
              </div>
              <p className="table__copy">
                A platform-ready variant can be scheduled to a specific connected
                account at a specific time.
              </p>
              <p className="table__subcopy">That delivery layer is already wired for retries, reconnects, and clear publishing history.</p>
            </article>
          </div>
        </section>

        <section className="panel section" id="roadmap">
          <p className="section__eyebrow">Command loop</p>
          <h2 className="section__title">The homepage should point users into the flow, not explain the database</h2>
          <p className="section__copy">
            The current product is strongest when it pushes people into creation, connected-account readiness, and publishing confidence.
          </p>
          <div className="table">
            {milestones.map((milestone) => (
              <article className="table__row" key={milestone.title}>
                <div>
                  <h3 className="table__title">{milestone.title}</h3>
                  <p className="table__copy">{milestone.subcopy}</p>
                </div>
                <p className="table__copy">{milestone.copy}</p>
                <p className="table__subcopy">This is the shape the rest of the product now follows more consistently.</p>
              </article>
            ))}
          </div>
        </section>

        <section className="panel section" id="queue">
          <p className="section__eyebrow">What to do next</p>
          <h2 className="section__title">The command center now points toward action, not just architecture</h2>
          <p className="section__copy">
            The strongest next move from here is simple: keep creating content,
            keep the right accounts connected, and use Publishing to track what
            the worker is doing for each scheduled post.
          </p>
          <div className="content-card__actions">
            <div className="action-cluster">
              <Link className="button" href="/content">
                Go to content
              </Link>
              <Link className="button--ghost" href="/ideas">
                Open ideas
              </Link>
              <Link className="button--ghost" href="/publishing">
                Open publishing
              </Link>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
