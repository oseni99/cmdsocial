# CMD Social Epic: Collaboration Review Comments

## Status

Review Notes V1 implemented locally; automated release gates pass. Manual multi-role browser smoke and focused commit remain before shipment.

This epic owns the next collaboration layer on top of the shipped review / approval workflow.

## Product Principle

Review should feel like a real handoff between teammates, not just a status dropdown.

CMD Social already supports channel-version approval through `Draft`, `Ready for review`, and `Approved`. This epic adds the missing discussion layer so teammates can explain what needs to change, why something is approved, and what context the reviewer should consider before scheduling.

## Current Foundation

The first review / approval slice already shipped:

- channel versions carry a review state in variant settings
- members can send versions for review
- admins can approve versions
- strict workspaces can require approval before scheduling
- Content has a lightweight `Needs review` queue
- Notifications surface review work
- workspace activity records review requests and approvals
- Content cards and detail views show reviewer attribution

This epic should reuse that foundation instead of creating a parallel approval model.

## Goals

- Add a focused review notes thread per channel version.
- Let teammates leave feedback on a specific channel version during review.
- Let reviewers explain approvals or requested changes with a note.
- Keep review notes inside the channel version editor, close to the review controls.
- Preserve the existing approval policy and scheduling gates.
- Create durable audit context for review decisions without turning the app into a full project-management system.

## Decided: Product Shape

Review notes live **inside the selected channel version**, below the Workflow status and channel body. They do not live in the left "Main post" panel or in a separate tab.

- Click X, see X review notes. Click LinkedIn, see LinkedIn review notes.
- This matches how the channel version editor already works: each platform tab is self-contained.
- The label is **"Review notes"**, not "comments" — keeps the surface review-focused.

### Layout (top to bottom within the channel version panel)

1. Channel selector tabs (X, LinkedIn, Instagram, TikTok, …)
2. Sub-tabs: Edit | Media | Schedule | History
3. Workflow status dropdown
4. Channel body (the platform-specific copy)
5. **Review notes** — chronological thread (author · timestamp, note body)
6. **Add review note** — text input with placeholder "Leave feedback for this {channel} version"
7. Actions: `Add note` and `Approve with note`
8. Schedule section (gated by approval as before)

## First Slice: Review Notes V1

### Data Model

- Add a `content_review_notes` table.
- Every note is scoped to:
  - `workspace_id`
  - `content_item_id`
  - `variant_id` (required — every note belongs to a specific channel version)
  - `author_user_id`
- Store:
  - note body (plain text, V1)
  - created / updated timestamps
- No resolved/unresolved state in V1.

### Product Surface

- Add a "Review notes" section inside the channel version panel on `/content/[id]`.
- Show notes in chronological order with author name and timestamp.
- Display the notes between the channel body and the schedule section.
- Let workspace owners and members add notes.
- Let viewers read notes if they can already see the Content Item.
- Keep the Content library summary lightweight; do not build a full notes inbox in V1.

### Actions

- **Add note** — leave review feedback on the current channel version.
- **Approve with note** — approve the version and attach an explanation in one action. This combines the existing approval flow with a review note.
- Notes are append-only in V1 so approval audit context stays durable.
- No separate `request changes` state in V1. Teammates use notes plus `Draft` to communicate what needs to change.

## Resolved Decisions

- **Comment scope**: Notes attach to the channel version (variant), not the content item. `variant_id` is required.
- **`Request changes` state**: Deferred. V1 uses review notes plus `Draft` status to communicate requested changes.
- **Mandatory approval notes**: Not required. `Approve with note` is available but not enforced. Can revisit for strict-review workspaces later.
- **Notifications**: Deferred until there is real beta feedback on review notes usage.

## Later Slices

- `Request changes` review state or transition.
- Resolve / reopen note threads.
- Mention teammates in notes.
- Assign reviewer / owner.
- Content library badges for unresolved review notes.
- Notifications for new notes or requested changes.
- Email or in-app digest for review activity.
- Content-item-level notes (cross-variant) if the variant-only model proves too narrow.

## Non-Goals

- Full task management.
- Generic workspace chat.
- Cross-workspace notes.
- Per-paragraph annotations.
- File/image markup tools.
- A separate review dashboard before the Content queue proves insufficient.
- Replacing the existing approval policy or scheduling gates.
- Threaded or nested replies in V1.

## Acceptance Criteria

- A teammate can leave a review note on a specific channel version.
- Review notes are visible inside the channel version panel, in the same decision context as the workflow status and approval controls.
- Switching channel tabs shows the notes for that channel version only.
- Notes are workspace-scoped and cannot leak across workspaces.
- `Approve with note` creates both an approval and a review note in one action.
- Approval and scheduling behavior remains compatible with the existing review policy.
- The first slice ships with focused tests for permissions, workspace scoping, and the core note actions.
