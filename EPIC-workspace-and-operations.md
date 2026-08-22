# CMD Social Epic: Workspace And Operations

## Status

This epic is closed.

The workspace-and-operations phase has already delivered the main trust layer CMD Social needed before moving beyond solo publishing: workspaces, team roles, invitations, lifecycle controls, notifications, review/approval, workspace identity, and publishing safeguards.

Do not use this epic as a broad backlog anymore. New work should start in one of the follow-up epics below unless it directly fixes a regression in the shipped workspace-and-operations foundation.

## Product Principle

One workspace should feel like a safe, understandable place for a real team to create, schedule, publish, and recover from problems.

CMD Social should continue to prefer:

- reliability over novelty
- operational clarity over more surfaces
- team safety over extra polish
- explicit workflows over hidden state

## Closeout Result

The final closeout pass is complete:

- owned-workspace duplicate-name behavior is covered through the shared server-bound query path used by create and rename actions
- high-risk publishing and scheduling actions have workspace/account context in the product surface
- publication mutations continue to scope through the active workspace and connected-account joins
- Clerk now owns auth while CMD Social keeps workspace membership and roles
- Calendar V1, Review Notes V1, and Request changes have shipped as follow-up work
- Publishing History now uses SQL filtering, grouped pagination, and durable group identity

Keep future changes here to regression fixes only.

## Product Watchlist

These questions are not blockers for closing this epic. Revisit them only when real user behavior or production risk makes the decision urgent:

- Should workspace deletion remain permanent, or should archived workspaces exist?
- Is the owner-continuity model strict enough, or should ownership be represented separately from the admin role?
- How much should viewers see before read-only access becomes frustrating?
- Are there any new concrete publishing safeguards that prevent a real user mistake?

## Follow-up Epic Status

These directions moved out of workspace-and-operations. Their current state is below.

### Personal Account / Auth

Completed under [EPIC-personal-account-auth-clerk.md](./EPIC-personal-account-auth-clerk.md). Clerk owns sign-in and sessions; CMD Social keeps product users, memberships, and roles.

### Content Planning / Calendar

Calendar V1 shipped its read-only week view. Month view and other V2/V3 work remain in [EPIC-content-planning-calendar.md](./EPIC-content-planning-calendar.md).

### AI Creation Assist

Potential scope:

- generate platform-specific variants from base content
- rewrite for tone or length
- suggest hooks
- caption/image/video generation from GitHub issue #22

### Collaboration V2

Review Notes V1, Request changes, and Resolve/Reopen shipped. Mentions, reviewer assignment, unresolved-note badges, and notifications remain later work in [EPIC-collaboration-review-comments.md](./EPIC-collaboration-review-comments.md).

### Publishing Provider Readiness

TikTok publish options from issue #9 and YouTube control copy from issue #11 shipped. TikTok issue #10 and YouTube issue #12 remain open for production and audit readiness.

### Publishing Data Scale

The planned SQL filters, search, grouped pagination, and durable Publishing History Group identity have shipped. Start new scale work only when real volume exposes a new limit.

## Non-Goals For This Epic

Do not get distracted by:

- generic profile pages without real account value
- placeholder billing surfaces
- analytics dashboards that are not backed by real value
- decorative workspace customization beyond basic identity cues
- a visible workspace activity-log UI without a clear user need
- broad enterprise permission matrices too early
- generic publishing polish without a concrete risk

## Decision Rule

Before starting any follow-up from this epic, ask:

Does this improve workspace safety, operational clarity, or team trust?

If not, it belongs in a different epic or should wait.
