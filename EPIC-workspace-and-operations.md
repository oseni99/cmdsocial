# CMD Social Epic: Workspace And Operations

## Phase Status

This epic is now mostly complete.

The original goal was to turn CMD Social from a single-user publishing tool into a safer multi-workspace, multi-person operating system for social teams. The major trust layers are now in place: permissions, lifecycle controls, notifications, identity, review, and publishing safeguards.

At this point, the epic should act less like a large backlog and more like a closeout guide:

- confirm what shipped
- identify the few meaningful remaining gaps
- decide what belongs in the next product area
- avoid continuing generic polish by inertia

## Product Principle

One workspace should feel like a safe, understandable place for a real team to create, schedule, publish, and recover from problems.

That means CMD Social should continue to prefer:

- reliability over novelty
- operational clarity over more surfaces
- team safety over extra polish
- explicit workflows over hidden state

## Shipped Pillars

### 1. Workspace Foundation

CMD Social supports the core multi-workspace model:

- multiple workspaces
- active workspace switching
- named workspace creation
- owned-workspace duplicate-name guards
- workspace-scoped content, connections, scheduling, and publishing history
- workspace creation reliability fixes

### 2. Notifications And Attention Center

The product has a shared attention model instead of scattering operational issues across pages.

Shipped:

- dashboard action-required widget
- notifications inbox beyond the dashboard summary
- reconnect-needed account signals
- failed publication signals
- reconnect-blocked publication signals
- invite expiry and invite-expiring-soon signals
- invite accepted feedback
- review request and approval notifications
- persisted read / resolve behavior

Product read:

- The dashboard remains the summary surface.
- Notifications are the durable follow-up surface.
- A separate operations page is not needed in this phase.

### 3. Workspace Lifecycle

Users can manage the core workspace lifecycle safely.

Shipped:

- leave workspace
- transfer ownership
- delete workspace with safety rules
- fallback workspace switching after leave/delete
- last-owner and no-fallback guardrails

Product read:

- The immediate lifecycle model is complete enough for this phase.
- Archiving instead of deletion remains a future product decision, not a blocker.

### 4. Permissions Depth

The role model is in a solid V1 place.

Shipped roles:

- `Admin`: manage workspace, teammates, connections, content, and publishing
- `Member`: create and edit content, schedule, and publish, without managing teammates or connections
- `Viewer`: read-only access

Shipped behavior:

- admin-only gates on workspace management
- admin-only gates on connection management
- viewer read-only behavior across core surfaces
- role-aware dashboard, settings, connections, content, and publishing UX

Product read:

- Broad enterprise permission matrices are still too early.
- The next permission work should come from a concrete workflow need, not abstract role design.

### 5. Workspace Identity

Names alone are no longer the only workspace signal.

Shipped:

- workspace avatar/logo
- logo upload, normalization, preview, and removal
- workspace accent token
- accent-backed initials fallback
- stronger shell and settings workspace context
- name-based workspace context in publishing, scheduling, publishing history, and publication detail flows
- compact logo/accent workspace identity in high-risk publishing and scheduling actions

Remaining polish:

- carry workspace identity into a few additional user-facing surfaces only where it improves trust or orientation, as tracked in GitHub issue #28

Product read:

- Identity V1 is done.
- More visual identity should be targeted and practical, not decorative.

### 6. Invite Management

Invite workflows now feel like real team management instead of a one-shot action.

Shipped:

- role-aware invites
- resend invite
- copy fresh invite link
- pending invite management
- invite history
- invite accepted/revoked/expired state clarity
- invite activity events and notification coverage

Product read:

- Invite management is complete enough for this epic.

### 7. Accountability Foundation

The product has internal event coverage for meaningful workspace actions.

Shipped:

- durable workspace activity events
- actor tracking for key team and invite actions
- workspace created, renamed, and deleted events
- member added/removed and role-changed events
- ownership transfer events
- review request and approval events
- invite lifecycle events

Product read:

- The event foundation supports notifications and future auditability.
- A visible activity-log UI is still a non-goal for this phase.

### 8. Review And Approval V1

Review is now a real collaboration layer, not just a permission workaround.

Shipped:

- variant-level `Draft / Ready for review / Approved` workflow
- member-to-admin review handoff
- admin-only approvals
- approval-aware content library states
- review queue
- list-level approval from Content
- review notifications
- review-request and approval audit events
- reviewer attribution in library and detail views
- workspace-level approval policy for optional vs required approval before scheduling

Product read:

- V1 answers when work is ready to publish.
- Richer collaboration, such as comments or assignments, belongs to a later product area.

### 9. Publishing Safeguards

The first deeper publishing-safeguards pass is largely in place.

Shipped:

- exact duplicate scheduling protection across schedule and reschedule paths
- DB-level uniqueness for `variant + account + scheduled time`
- stricter active-account-only scheduling
- clearer schedule-panel guidance when accounts need attention
- X-specific multi-account preflight truth in editor and bulk scheduling
- live X queued-body conflict preflight
- approval-policy truth in bulk scheduling
- blocker reasons directly in Publishing history rows
- top-level Publishing health guidance in plain delivery language
- user-facing retry/reschedule feedback without worker jargon

Product read:

- Safeguards are good enough unless a concrete high-risk publishing gap is found.
- Future safeguard work should be specific, testable, and tied to a real mistake the product can prevent.

## Remaining Work

### A. Closeout Polish

These are small and should be done only where they clearly reduce operational mistakes:

- add compact logo/accent workspace identity to high-risk publishing confirmations or queue actions
- audit the riskiest publishing actions for missing workspace/account context
- make sure duplicate-workspace-name behavior is backed by server-side coverage beyond helper tests

### B. Product Decisions

These should be decided before expanding the workspace epic further:

- Should workspace deletion remain permanent, or should archived workspaces exist?
- Is the owner-continuity model strict enough, or should ownership be represented separately from admin role?
- How much should viewers see before read-only access becomes frustrating?
- Are there any remaining publishing safeguards that prevent a real user mistake, or is this phase done?

### C. Next Product Area

The clearest next product area is likely `Personal Account / Auth`.

Potential scope:

- display name
- notification preferences
- session management
- security/account controls
- account-access polish from GitHub issue #14
- production auth hardening from GitHub issue #15

Alternative next area:

- richer collaboration after review V1, such as comments, assignments, request-changes, or lightweight activity context

Separate adjacent epics:

- `Publishing Provider Readiness`: TikTok and YouTube production, audit, compliance, and provider-specific polish from GitHub issues #9, #10, #11, and #12
- `AI Creation Assist`: caption generation and future image/video generation inside Content from GitHub issue #22
- `Publishing Data Scale`: moving Publishing History filtering into SQL from GitHub issue #21

Recommendation:

- finish any tiny closeout polish first
- then start a separate `Personal Account / Auth`, `Publishing Provider Readiness`, `AI Creation Assist`, or `Collaboration V2` epic instead of stretching this workspace epic indefinitely

## Non-Goals For This Phase

Do not get distracted by:

- generic profile pages without real account value
- placeholder billing surfaces
- analytics dashboards that are not backed by real value
- decorative workspace customization beyond basic identity cues
- a visible workspace activity-log UI
- broad enterprise permission matrices too early
- generic publishing polish without a concrete risk

This phase is not about expanding the product sideways. It is about making the existing workflow safer and more trustworthy.

## Decision Rule

Before starting any follow-up from this epic, ask:

Does this improve workspace safety, operational clarity, or team trust?

If not, it probably belongs in a different epic or should wait.

## Progress Tracker

### Complete

- workspace foundation and switching
- named workspace creation and reliability fixes
- owned-workspace duplicate-name guard
- workspace lifecycle controls
- permissions V1 (`Admin / Member / Viewer`)
- permission-aware UX across core surfaces
- dashboard action-required widget
- notifications surface and shared notification-state foundation
- invite notifications and invite accepted feedback
- notification read / resolve persistence
- workspace identity first slice
- workspace logo upload and normalization
- workspace identity cross-shell rendering
- workspace context in publishing flows
- workspace identity in high-risk publishing and scheduling actions
- workspace activity-event foundation
- invite-management expansion
- review / approval V1
- review queue and list-level approvals
- review notifications, audit trail, and reviewer attribution
- workspace-level approval policy and in-context policy UX
- deeper publishing safeguards first pass
- exact duplicate scheduling guards and DB uniqueness hardening
- stricter active-account-only scheduling and account-state guidance
- X-specific multi-account and queued-body safeguard truth
- publishing blocker details and queue-health guidance
- compact toast feedback for action results

### Up Next

- add direct server-action or integration coverage for owned-workspace duplicate-name behavior
- choose the next epic: `Personal Account / Auth`, `Publishing Provider Readiness`, `AI Creation Assist`, or `Collaboration V2`

### Watchlist

- archive vs permanent delete
- owner continuity model
- viewer usefulness vs frustration
- remaining concrete publishing-risk gaps
- Publishing History query-layer filtering if history grows or pagination becomes necessary
