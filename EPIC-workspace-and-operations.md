# CMD Social Epic: Workspace And Operations

## Objective

Turn CMD Social from a solid single-user publishing tool into a reliable multi-workspace, multi-person operating system for social teams.

This phase is about operational confidence, not feature sprawl.

We already have the core foundation:

- workspaces
- team invites
- connected accounts
- content creation
- scheduling
- publishing history

What is missing now is the layer that makes teams trust the product day to day:

- clearer workspace lifecycle management
- better operational visibility
- stronger access control
- clearer ownership and accountability

## Product Principle

The next stage of CMD Social should optimize for this outcome:

One workspace should feel like a safe, understandable place for a real team to create, schedule, publish, and recover from problems.

That means we should prefer:

- reliability over novelty
- operational clarity over more surfaces
- team safety over extra polish
- explicit workflows over hidden state

## Current State

Today CMD Social already supports:

- multiple workspaces
- switching active workspaces
- workspace naming
- teammate invites and role management
- connected social accounts
- per-platform content editing
- scheduled publishing
- publication history

Current weaknesses:

- workspace identity is stronger, but still early
- review and approval now have a real V1, but richer collaboration is still later-stage
- publishing safeguards are much stronger, but there is still room for future high-risk delivery polish

## Confirmed Gaps

### 1. Notifications And Attention Center

Important issues exist across the product, and the product now has a real shared attention model.

What exists now:

- dashboard action-required widget
- notifications inbox beyond the dashboard summary
- reconnect-needed account signals
- failed publication signals
- reconnect-blocked publication signals
- invite expiry and invite-expiring-soon signals
- invite accepted feedback in the same attention model
- persisted read / resolve behavior

Why it matters:

Teams need one place to understand what needs attention right now without turning the dashboard into a dense operations page.

### 2. Workspace Lifecycle

Users can now manage the core workspace lifecycle safely.

Completed:

- leave workspace
- delete workspace
- transfer ownership

Why it matters:

Without lifecycle controls, workspaces accumulate and ownership becomes fragile.

### 3. Permissions Depth

The current role model is now in a solid V1 place for this phase.

V1 direction:

- `Admin`
- `Member`
- `Viewer`

Meaning:

- `Admin`: manage workspace, teammates, connections, content, and publishing
- `Member`: create and edit content, plus schedule and publish, but cannot manage teammates or connections
- `Viewer`: read-only access

Why it matters:

Publishing products become risky fast when every collaborator is effectively an admin.

What is now in place:

- `Admin / Member / Viewer`
- admin-only gates on workspace and connection management
- real read-only behavior on core viewer surfaces
- role-aware dashboard, settings, connections, content, and publishing UX

### 4. Workspace Identity

Once a user belongs to multiple workspaces, names alone are not enough.

What is now in place:

- workspace avatar or logo
- workspace color / accent identity
- stronger workspace context in shell and settings

What can still improve:

- stronger workspace context in publishing flows

Why it matters:

Users need to feel immediately confident about which brand, client, or team they are operating inside.

### 5. Accountability

Accountability still matters, but a visible activity-log UI is not the next product surface to build in this phase.

What we do need:

- durable workspace activity events
- actor tracking for meaningful team and publishing actions
- enough internal event coverage to support notifications and future auditability

Why it matters:

The moment multiple people share a workspace, accountability becomes a core trust feature.

## Priorities

## Now

These are the next highest-leverage product improvements.

### A. Notifications And Attention Center

Status:

- core notifications and attention-center work is now in place

Delivered:

- one clearer notifications surface for failures and required follow-up
- keep the dashboard as the summary surface, not a full operations page
- continue from the current action-required widget

Success looks like:

- users always know what needs attention now
- the product has a consistent notification model for account, publishing, and invite issues

### B. Workspace Lifecycle Controls

Status:

- core lifecycle controls are now in place

Delivered:

- leave workspace
- transfer ownership
- delete workspace with safety rules

Success looks like:

- users can exit stale workspaces cleanly
- admins cannot accidentally strand a workspace
- the product has a complete core workspace lifecycle model

## Next

These become more valuable once the `Now` items are in place.

### C. Workspace Identity System

Status:

- first identity slice is now in place

Delivered:

- workspace avatar
- workspace accent or logo
- stronger shell context

Success looks like:

- switching workspaces feels immediate and safe
- agency and multi-brand use becomes clearer

### D. Invite Management Expansion

Status:

- core invite-management expansion is now in place

Delivered:

- resend invite
- copy invite link again
- invite accepted feedback
- clearer invite state history

Success looks like:

- invite workflows feel complete instead of minimal

## Later

These are valuable, but should not distract from operational maturity.

### E. Review / Approval Flow

Status:

- V1 is now in place

Recommended V1:

- `Draft`
- `Ready for review`
- `Approved`

Initial meaning:

- collaborators can prepare content without publishing it immediately
- teammates get a clear handoff point before scheduling
- stricter workspaces can require approval before scheduling or publishing

What is now in place:

- variant-level `Draft / Ready for review / Approved` workflow
- member-to-admin review handoff
- admin-only approvals
- approval-aware content library states and review queue
- review notifications in the shared attention model
- list-level approval from Content
- review-request and approval audit events
- reviewer attribution in library and detail views
- workspace-level policy for `approval optional` vs `approval required before scheduling`

Why it matters:

Teams can now collaborate with a real signoff step instead of relying only on raw permissions.

Why it matters:

Permissions answer who is allowed to act.
Review / approval answers when work is actually ready to move forward.

### F. Deeper Publishing Safeguards

Status:

- the first deeper safeguards pass is now largely in place

What is now in place:

- exact duplicate scheduling protection across schedule and reschedule paths
- DB-level duplicate hardening for `variant + account + scheduled time`
- stricter active-account-only scheduling
- clearer schedule-panel guidance when accounts need attention
- X-specific multi-account preflight truth in the editor and bulk scheduling
- approval-policy truth in bulk scheduling
- live X queue-conflict preflight in bulk scheduling
- blocker reasons directly in Publishing history rows
- top-level Publishing health guidance in plain delivery language

Why it matters:

Publishing trust depends on preventing avoidable mistakes before they happen and explaining blocked delivery clearly when something does go wrong.

### G. Personal Account 

Potential:

- display name
- notification preferences
- session management
- security/account controls

This is useful, but not more important than workspace operations right now.

## After This Phase

Once the current workspace-and-operations work is considered done enough, the next product direction should likely be one of these three tracks.

### 1. Personal Account / User Settings

This is the cleanest foundation-finishing move.

Potential:

- personal profile and display name controls
- notification preferences
- session and security controls
- timezone and user-level defaults

Why it matters:

The workspace side of CMD Social is now much stronger than the individual-user side. This track would round out the product by giving users a clear `my account` layer next to workspace-level settings.

### 2. Approval / Collaboration V2

This is the strongest team-workflow expansion.

Potential:

- review comments and change requests
- clearer reviewer workflow and handoff states
- richer approval context than status-only signoff
- more explicit collaboration history around review decisions

Why it matters:

Review / approval V1 now exists, but it is still intentionally lightweight. This track would deepen CMD Social's team value by making collaboration feel more complete, not just safer.

### 3. Content Operations V2

This is the strongest execution-ops expansion.

Potential:

- richer publishing recovery flows
- smarter queue actions and bulk operations
- better rollout controls across scheduled posts
- stronger post-level operational tooling once content is already in flight

Why it matters:

The current publishing-safeguards pass made delivery safer. This track would build on that by making it faster and clearer to manage live publishing operations at scale.

## Non-Goals For This Phase

Do not get distracted by:

- generic profile  pages
- placeholder billing surfaces
- analytics dashboards that are not backed by real value
- decorative workspace customization beyond basic identity cues
- a visible workspace activity-log UI
- broad enterprise permission matrices too early

This phase is not about expanding the product sideways.
It is about making the existing workflow safer and more trustworthy.

## Suggested Implementation Order

1. Notifications and shared attention model
2. Workspace lifecycle controls
3. Workspace identity system
4. Invite-management expansion
5. Review / approval flow
6. Deeper publishing safeguards where approval or risky delivery needs them

## Open Questions

- Should a workspace be deletable immediately, or only archivable first?
- Can a workspace exist without an owner temporarily, or must ownership always be continuous?
- How much read-only context should viewers see before the UI starts feeling teasing instead of useful?
- Should workspace identity start with initials + color only, before supporting logo upload?
- What future publishing safeguards are worth building beyond the current preflight and duplicate-protection pass, and which of those belong in user-facing product copy versus admin/debug tooling?

## Decision Rule

Before starting a new product task, ask:

Does this improve workspace safety, operational clarity, or team trust?

If not, it is probably not the next most important thing in this phase.

## Progress Tracker

### In Progress

- epic status realignment after the first deeper publishing-safeguards pass

### Completed In This Phase

- stronger permissions V1 (`Admin / Member / Viewer`)
- permission-depth polish across dashboard, settings, connections, content, and publishing
- workspace lifecycle controls
- dashboard action-required widget
- invite expiry notifications on the dashboard
- notifications surface and shared notification-state foundation
- invite accepted feedback in notifications
- notification read / resolve persistence
- workspace switcher cleanup
- settings IA refactor toward workspace and team management
- named workspace creation flow
- workspace-creation reliability fixes
- workspace identity first slice
- workspace identity logo upload and normalization
- workspace identity cross-shell rendering
- workspace activity-event foundation
- invite-management expansion
- invite resend / fresh-link regeneration
- invite history and inline management feedback
- review / approval V1
- review queue and list-level approvals
- review notifications, audit trail, and reviewer attribution
- workspace-level approval policy and in-context policy UX
- deeper publishing safeguards first pass
- exact duplicate scheduling guards and DB uniqueness hardening
- stricter active-account-only scheduling and account-state guidance
- X-specific multi-account and queued-body safeguard truth in editor and bulk scheduling
- publishing blocker details and queue-health guidance

### Up Next

- decide whether `F. Deeper Publishing Safeguards` is done enough for this phase or still needs one last targeted pass
- choose the next post-phase product track:
  `1. Personal Account / User Settings`
  `2. Approval / Collaboration V2`
  `3. Content Operations V2`
- identify any genuinely high-value publishing-risk gaps that remain instead of continuing generic polish by inertia
