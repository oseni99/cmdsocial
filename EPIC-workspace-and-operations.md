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

Keep future changes here to regression fixes only.

## Product Watchlist

These questions are not blockers for closing this epic. Revisit them only when real user behavior or production risk makes the decision urgent:

- Should workspace deletion remain permanent, or should archived workspaces exist?
- Is the owner-continuity model strict enough, or should ownership be represented separately from the admin role?
- How much should viewers see before read-only access becomes frustrating?
- Are there any new concrete publishing safeguards that prevent a real user mistake?

## Move Out Of This Epic

These are valid product directions, but they should not keep expanding the workspace-and-operations epic.

### Personal Account / Auth

Potential scope:

- display name
- notification preferences
- session management
- security/account controls
- account-access polish from GitHub issue #14
- production auth hardening from GitHub issue #15

### Content Planning / Calendar

Potential scope:

- week or month planning view
- scheduled posts grouped by date and time
- platform/account badges on planned posts
- links from calendar items into content or publishing detail
- later drag/reschedule behavior if it proves useful

### AI Creation Assist

Potential scope:

- generate platform-specific variants from base content
- rewrite for tone or length
- suggest hooks
- caption/image/video generation from GitHub issue #22

### Collaboration V2

Potential scope:

- comments
- assignments
- request-changes workflow
- richer review handoff context

### Publishing Provider Readiness

Potential scope:

- provider production approval and compliance work
- provider-specific operational polish
- TikTok and YouTube readiness items from GitHub issues #9, #10, #11, and #12

### Publishing Data Scale

Potential scope:

- move Publishing History filters/search/sort into SQL
- add pagination when history volume warrants it
- follow [tasks/issues/publishing-history-sql-filtering-follow-up.md](/Users/oluwatosin/cmd_soc/tasks/issues/publishing-history-sql-filtering-follow-up.md)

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
