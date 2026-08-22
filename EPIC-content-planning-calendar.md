# CMD Social Epic: Content Planning And Calendar

## Status

V1 is on `main`. V2 and V3 are planned.

- Issues #51–53 shipped the scheduled-post read model, exact-time Publishing detail links, and the read-only week page.
- Later fixes hardened week bounds, workspace-wall-date grouping, and link navigation.
- V2 starts with month view and platform filtering; V3 adds scheduling changes from Calendar.

CMD Social has the scheduling and publishing foundation needed to show users what is planned. This epic turns scheduled content into a Calendar surface so a creator or team can see upcoming posts without digging through individual content items or publishing history rows.

## Product Principle

The calendar should answer one question quickly:

What is planned to publish, when, and where?

CMD Social should prefer:

- planning clarity over scheduling power
- read-only visibility before drag-and-drop editing
- workspace time over browser-local guessing
- direct links to the source content and publishing detail
- compact scheduled-post context over analytics-style dashboards

## Why Now

The workspace-and-operations epic is closed and explicitly moved **Content Planning / Calendar** into a follow-up epic. The original PRD also called for a calendar/list view of scheduled posts and a basic week/list view initially.

Recent scheduling architecture work created a cleaner Scheduling Intent boundary, which makes calendar planning a natural next product layer: scheduled publications now have consistent scheduled time, timezone, media snapshot, platform, account, and status data to read from.

## V1 Scope

Build a read-only planning calendar for scheduled content.

### Core Requirements

- Show upcoming `scheduled` posts grouped by Content Item and scheduled workspace date/time.
- Support a basic current-week view first, with previous/next week navigation.
- Start weeks on Sunday for V1.
- Show the full current week, including past days as muted/empty days.
- Allow navigation only through the current and future weeks in V1.
- Match the existing scheduling horizon for future week navigation.
- Render the same week concept as columns on desktop and a horizontal day-tab week strip plus selected-day agenda on mobile.
- Make mobile day tabs keyboard-accessible buttons or links with selected state.
- Show compact destination badges with platform and Connected Account label.
- Show the first three destination badges in compact cards, then `+N more`.
- Truncate long Connected Account labels inside destination badges so cards keep stable dimensions.
- Use the first scheduled snapshot body as the planned item preview.
- Allow grouped cards to combine different platform body snapshots when the Content Item and scheduled time match; the preview is representative.
- Show one representative media thumbnail when available.
- Use the first publication in the group with media, and the first media snapshot from that publication.
- Render video media as a static video indicator, not a playable video.
- If no grouped publication has media, render the card text-only.
- Link the primary calendar item action to Publishing detail because it represents the actual scheduled snapshot.
- Calendar cards should open the existing grouped publication detail page for exactly the publications in that card.
- Extend the grouped publication detail route to support exact `scheduledFor` matching for Calendar while keeping the existing bucket behavior for Publishing History.
- Include a secondary Edit content link.
- Label the secondary content link as `Open content` for read-only users.
- Include a header-level `Create content` action linking to `/content`.
- Hide `Create content` from read-only workspace users.
- Include a small weekly summary with planned count and next scheduled time.
- Include a `Today` shortcut in week navigation.
- Use workspace timezone labels consistently.
- Group days and time slots by the active workspace's current timezone.
- If a scheduled publication's stored scheduled timezone differs from the current workspace timezone, show a compact original-time label on the card.
- If grouped destinations have mixed original-time labels, show `Mixed original times` and leave per-destination detail to Publishing detail.
- Do not include filters in V1.
- Do not include a timezone toggle in V1.
- Do not add a Dashboard widget in V1.
- Do not show repeated `Scheduled` status chips; presence on Calendar implies scheduled.
- Show scheduled time as a group label, not repeated inside every card.
- Do not include a right-side rail in V1.
- Keep failed, published, canceled, reconnect-needed, and in-flight publishing states out of V1.

### Suggested V1 User Flow

1. User opens the Calendar page at `/calendar`.
2. User sees the current week in workspace time.
3. Scheduled posts appear under their planned day and time.
4. Each item shows a scheduled snapshot preview plus compact destination badges.
5. User clicks an item to inspect the scheduled publication detail.
6. User can use a secondary link to edit the source content.

## V2 Scope: Enhanced Planning Visibility

Richer ways to see and navigate planned content without adding scheduling mutations.

- Month view (condensed grid with count badges, navigation into week view)
- Platform filter (inline filter bar with search params)
- Click an empty date to create content
- External calendar export (subscribable iCal feed)

### V2 Product Decisions

**Month View:**

- Condensed day-cell grid with a simple count badge per day (number of scheduled posts).
- Clicking a day navigates to the week view containing that day.
- Toggle between week and month via tab-style buttons in the calendar header; URL param `?view=month`; week remains the default.
- Same prev/next arrow + "Today" navigation pattern, scoped to month when in month view.
- Current month + future only; no past month navigation (past posts leave `scheduled` status).
- Filled accent highlight on today's cell, muted past days, full contrast future days.
- Week rows start on Sunday, consistent with the week view.
- 5–6 rows of 7 columns depending on the month.

**Platform Filter:**

- Inline filter bar below the calendar header, always visible.
- Platform filter only for V2; author filter deferred until the collaboration epic introduces authorship tracking.
- Filters stored as search params (`?platform=linkedin`) — persist across navigation, view switches, and page refresh.
- Filters apply uniformly to both month and week views (month grid counts reflect filtered results).

**Click Empty Date:**

- Empty days are clickable in both month and week views.
- Hover-only affordance (subtle "+" or highlight on hover); tap on mobile navigates directly.
- Navigates to `/content` (content creation page). No date pre-fill.
- Write-permission gated: read-only users see empty days as inert (no hover affordance, no navigation).

**External Calendar Export:**

- Subscribable iCal (.ics) feed URL with a secret token (unguessable, no auth required).
- One feed token per workspace; all scheduled publications included.
- Any workspace member can generate/copy the feed URL.
- Only admins/owners can revoke/regenerate the token.
- Subscribe button on the calendar page for discovery; token management in workspace settings.
- iCal event mapping:
  - SUMMARY: `[Platform(s)] Body preview (~60 chars truncated)`
  - DTSTART: Scheduled time in workspace timezone
  - DESCRIPTION: Full body snapshot + destination list (platform + account label)
  - URL: Link to grouped publication detail page in CMD Social
- Grouped planned items (same content item + same time) produce one calendar event.
- 5-minute cache on the feed endpoint.
- Events disappear from the feed when no longer in `scheduled` status (published, cancelled, failed).

**Dropped from V2:**

- Dashboard widget (sidebar already provides one-click access to the calendar).
- Author filter (requires authorship tracking from the collaboration epic).
- Connected Account filter (too granular; platform filter is sufficient).

## V3 Scope: Interactive Calendar Editing

Turn the calendar into an editing surface with scheduling mutations.

- Drag to reschedule
- Bulk reschedule from the calendar
- Unscheduled draft planning
- Campaign/group labels
- Content gaps or suggested posting cadence

## Product Decisions (V1)

- Calendar is a planning surface, not a second scheduling editor in V1.
- Workspace timezone is the source of truth for grouping scheduled posts.
- Publication stored scheduled timezone is historical scheduling context, not the Calendar grouping timezone.
- Calendar is a top-level surface at `/calendar`, placed between Content and Publishing.
- Calendar is visible to read-only workspace users because V1 is a read-only planning surface.
- Mutating actions follow existing workspace permissions.
- One planned item represents a Content Item at a scheduled time, not a raw publication row.
- If several publications share the same Content Item and scheduled time, group them visually while still showing platform/account destinations.
- Calendar items should link to Publishing detail first because scheduled publications use snapshots that are not changed by later content edits.
- Editing source content is secondary and does not change already scheduled snapshots.
- Reuse the existing grouped publication detail page instead of creating a Calendar-specific detail route.
- V1 should not depend on Content Item titles; current product usage is body-first.
- Grouping requires the same Content Item and the exact same scheduled time.
- The empty state should link users to Content.
- Empty states should be permission-aware: writable users get a Content action, read-only users get explanatory copy only.
- Empty day messaging should stay subtle: use a larger empty state only for an empty week, and a small message for an empty selected mobile day.
- Use a dedicated Calendar read model instead of bending Publishing History code.
- Keep issue creation until after this epic is tightened; then split into focused implementation issues.

## Non-Goals (all versions)

Do not spend this epic on:

- analytics
- AI content generation
- social-provider publishing changes
- collaboration comments or assignments
- custom campaign management
- drag-and-drop rescheduling before the read-only planning view exists
- replacing Publishing History

## Shipped V1 Implementation

The read-only Calendar page and its three first issues are complete.

### Issue 1: Calendar Read Model

GitHub: https://github.com/oseni99/cmdsocial/issues/51

Status: Closed; shipped through PRs #62 and #70.

The shipped server-side read model includes:

- server-side query scoped to the active workspace
- current-week date range in the active workspace's current timezone
- current/future week support within the existing scheduling horizon
- `scheduled` publications only
- grouping by Content Item and exact scheduled time
- grouped rows by workspace day and scheduled time
- platform and Connected Account badges
- first scheduled snapshot body preview
- one representative media thumbnail per Calendar card
- dedicated Calendar read model, likely under `src/lib/calendar`
- focused tests for date grouping, exact-time grouping, timezone behavior, media selection, and workspace scoping

### Issue 2: Calendar Page And Navigation

GitHub: https://github.com/oseni99/cmdsocial/issues/53

Status: Closed; shipped through PRs #64 and #75, with later navigation and date-boundary fixes.

The shipped Calendar surface includes:

- `/calendar` route
- sidebar nav item between Content and Publishing
- desktop 7-day week columns
- mobile day-tab week strip with selected-day agenda
- previous week, next week, and Today controls
- weekly summary with planned count and next scheduled time
- destination badges with truncation and `+N more`
- original-time labels when scheduled timezone differs from current workspace timezone
- permission-aware Create content action and empty states
- primary card links to grouped publication detail; secondary links to Content
- visual verification across desktop and mobile

### Issue 3: Exact-Time Grouped Publication Detail Links

GitHub: https://github.com/oseni99/cmdsocial/issues/52

Status: Closed; shipped through PRs #63 and #74.

The shipped grouped publication detail flow includes:

- support exact `scheduledFor` query matching for Calendar links
- preserve existing bucket query behavior for Publishing History
- ensure the grouped detail page shows exactly the publications represented by the Calendar card
- add focused coverage or route smoke checks for exact-time groups

## Decision Rule

Before adding a calendar feature, ask:

Does this make it easier to understand what is planned to publish?

If not, it belongs in a later planning slice or another epic.
