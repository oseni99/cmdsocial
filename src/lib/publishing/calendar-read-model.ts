import { and, asc, eq, gte, inArray, lt } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import {
  connectedAccounts,
  contentItems,
  publicationMedia,
  publications,
  variants,
} from "@/lib/db/schema";
import { getShortTimezoneLabel } from "@/lib/scheduling/timezone";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type CalendarDestination = {
  publicationId: number;
  platform: string;
  accountLabel: string;
};

export type CalendarPlannedItem = {
  groupKey: string;
  contentItemId: number;
  /** Present for batches created after durable group ids; use in group detail URLs. */
  publishingHistoryGroupId: string | null;
  scheduledFor: Date;
  timeLabel: string;
  originalTimeLabel: string | null;
  bodyPreview: string | null;
  destinations: CalendarDestination[];
  representativeMedia: {
    id: number;
    kind: string;
    storageKey: string;
  } | null;
};

export type CalendarDay = {
  date: string;
  dayLabel: string;
  plannedItems: CalendarPlannedItem[];
};

export type CalendarWeek = {
  weekStart: Date;
  weekEnd: Date;
  timezone: string;
  days: CalendarDay[];
};

// ---------------------------------------------------------------------------
// Raw row type from the DB query (or synthetic for testing)
// ---------------------------------------------------------------------------

export type CalendarPublicationRow = {
  publicationId: number;
  contentItemId: number;
  publishingHistoryGroupId: string | null;
  scheduledFor: Date;
  scheduledTimezone: string;
  bodySnapshot: string;
  platform: string;
  accountLabel: string;
};

export type CalendarMediaRow = {
  publicationId: number;
  mediaId: number;
  kind: string;
  storageKey: string;
  sortOrder: number;
};

// ---------------------------------------------------------------------------
// Week range calculation
// ---------------------------------------------------------------------------

function getZonedDateParts(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    weekday: "short",
  }).formatToParts(date);

  const values = Object.fromEntries(parts.map((p) => [p.type, p.value]));

  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
    weekday: values.weekday as string,
  };
}

const WEEKDAY_TO_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

/**
 * Convert a wall-clock time (year, month, day, hour, minute, second) in the
 * given timezone to a UTC Date. Uses iterative convergence (same approach as
 * convertWorkspaceWallClockToUtc in timezone.ts).
 */
function wallClockToUtc(
  timezone: string,
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
): Date {
  let utcMs = Date.UTC(year, month - 1, day, hour, minute, second);

  for (let i = 0; i < 4; i++) {
    const parts = getZonedDateParts(new Date(utcMs), timezone);
    const targetMs = Date.UTC(year, month - 1, day, hour, minute, second);
    const zonedMs = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
    );
    const delta = targetMs - zonedMs;

    if (delta === 0) break;
    utcMs += delta;
  }

  return new Date(utcMs);
}

/** Upper bound for ?week= navigation to avoid invalid Date / RangeError from huge offsets. */
export const MAX_CALENDAR_WEEK_OFFSET = 520;

/**
 * Parse the calendar `week` search param into a safe non-negative offset (capped).
 * Rejects non-finite values so `?week=Infinity` or extremely large integers cannot crash Intl.
 */
export function parseCalendarWeekOffset(weekParam: string | undefined): number {
  const n = Number(weekParam);
  if (!Number.isFinite(n) || n < 0) {
    return 0;
  }
  return Math.min(Math.floor(n), MAX_CALENDAR_WEEK_OFFSET);
}

export function getCalendarWeekRange(
  timezone: string,
  weekOffset: number,
  now: Date = new Date(),
): { weekStart: Date; weekEnd: Date; exclusiveWeekEnd: Date } {
  // Find the current day-of-week in workspace timezone
  const nowParts = getZonedDateParts(now, timezone);
  const dayOfWeek = WEEKDAY_TO_INDEX[nowParts.weekday] ?? 0;

  // Walk back to Sunday
  const sundayDay = nowParts.day - dayOfWeek + weekOffset * 7;

  // Sunday 00:00:00 in workspace timezone
  const weekStart = wallClockToUtc(
    timezone,
    nowParts.year,
    nowParts.month,
    sundayDay,
    0,
    0,
    0,
  );

  // Following Sunday 00:00:00 — use as an exclusive upper bound for queries so
  // every sub-second instant through Saturday night stays in-range.
  const exclusiveWeekEnd = wallClockToUtc(
    timezone,
    nowParts.year,
    nowParts.month,
    sundayDay + 7,
    0,
    0,
    0,
  );

  // Inclusive last instant before the next week (for display / metadata).
  const weekEnd = new Date(exclusiveWeekEnd.getTime() - 1);

  return { weekStart, weekEnd, exclusiveWeekEnd };
}

// ---------------------------------------------------------------------------
// Pure grouping function (testable without DB)
// ---------------------------------------------------------------------------

function formatTimeLabel(date: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function formatDateString(date: Date, timezone: string): string {
  const parts = getZonedDateParts(date, timezone);
  const m = String(parts.month).padStart(2, "0");
  const d = String(parts.day).padStart(2, "0");

  return `${parts.year}-${m}-${d}`;
}

function formatDayLabel(date: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(date);
}

function computeOriginalTimeLabel(
  rows: CalendarPublicationRow[],
  workspaceTimezone: string,
): string | null {
  // Collect unique scheduled timezones in this group
  const uniqueTimezones = new Set(rows.map((r) => r.scheduledTimezone));

  // If all match the workspace timezone, no label needed
  if (uniqueTimezones.size === 1 && uniqueTimezones.has(workspaceTimezone)) {
    return null;
  }

  // If all share a single non-workspace timezone, show that timezone's label
  if (uniqueTimezones.size === 1) {
    const tz = [...uniqueTimezones][0]!;
    const refDate = rows[0]!.scheduledFor;
    const shortLabel = getShortTimezoneLabel(tz, refDate);
    const time = formatTimeLabel(refDate, tz);

    return `${time} ${shortLabel}`;
  }

  // Mixed timezones
  return "Mixed original times";
}

export function groupCalendarPublications(params: {
  rows: CalendarPublicationRow[];
  mediaRows: CalendarMediaRow[];
  workspaceTimezone: string;
  weekStart: Date;
  weekEnd: Date;
}): CalendarWeek {
  const { rows, mediaRows, workspaceTimezone, weekStart, weekEnd } = params;

  // Index media by publicationId
  const mediaByPublication = new Map<number, CalendarMediaRow[]>();

  for (const m of mediaRows) {
    const existing = mediaByPublication.get(m.publicationId) ?? [];
    existing.push(m);
    mediaByPublication.set(m.publicationId, existing);
  }

  // Sort media by sortOrder within each publication
  for (const [, items] of mediaByPublication) {
    items.sort((a, b) => a.sortOrder - b.sortOrder);
  }

  // Group rows by exact groupKey
  const groupMap = new Map<string, CalendarPublicationRow[]>();
  const groupOrder: string[] = [];

  for (const row of rows) {
    const groupKey = row.publishingHistoryGroupId
      ? `pg:${row.publishingHistoryGroupId}`
      : `${row.contentItemId}:${row.scheduledFor.toISOString()}`;
    const existing = groupMap.get(groupKey);

    if (existing) {
      existing.push(row);
    } else {
      groupMap.set(groupKey, [row]);
      groupOrder.push(groupKey);
    }
  }

  // Build planned items
  const plannedItemsByDate = new Map<string, CalendarPlannedItem[]>();
  // Track earliest scheduledFor per date for day label formatting
  const refDateByDate = new Map<string, Date>();

  for (const groupKey of groupOrder) {
    const groupRows = groupMap.get(groupKey)!;
    const first = groupRows[0]!;
    const dateStr = formatDateString(first.scheduledFor, workspaceTimezone);

    if (!refDateByDate.has(dateStr)) {
      refDateByDate.set(dateStr, first.scheduledFor);
    }

    // Destinations
    const destinations: CalendarDestination[] = groupRows.map((r) => ({
      publicationId: r.publicationId,
      platform: r.platform,
      accountLabel: r.accountLabel,
    }));

    // Representative media: first publication with media, sortOrder=0
    let representativeMedia: CalendarPlannedItem["representativeMedia"] = null;

    for (const r of groupRows) {
      const pubMedia = mediaByPublication.get(r.publicationId);

      if (pubMedia && pubMedia.length > 0) {
        const firstMedia = pubMedia[0]!;
        representativeMedia = {
          id: firstMedia.mediaId,
          kind: firstMedia.kind,
          storageKey: firstMedia.storageKey,
        };
        break;
      }
    }

    const item: CalendarPlannedItem = {
      groupKey,
      contentItemId: first.contentItemId,
      publishingHistoryGroupId: first.publishingHistoryGroupId,
      scheduledFor: first.scheduledFor,
      timeLabel: formatTimeLabel(first.scheduledFor, workspaceTimezone),
      originalTimeLabel: computeOriginalTimeLabel(groupRows, workspaceTimezone),
      bodyPreview: first.bodySnapshot ?? null,
      destinations,
      representativeMedia,
    };

    const existing = plannedItemsByDate.get(dateStr) ?? [];
    existing.push(item);
    plannedItemsByDate.set(dateStr, existing);
  }

  // Build days array — include all 7 days of the week
  const days: CalendarDay[] = [];
  const weekStartParts = getZonedDateParts(weekStart, workspaceTimezone);

  for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
    // Advance by workspace-local calendar day, not fixed 86_400_000 ms, so
    // week columns stay aligned when the zone has DST or other non-24h days.
    const midDay = wallClockToUtc(
      workspaceTimezone,
      weekStartParts.year,
      weekStartParts.month,
      weekStartParts.day + dayOffset,
      12,
      0,
      0,
    );
    const dateStr = formatDateString(midDay, workspaceTimezone);
    const items = plannedItemsByDate.get(dateStr) ?? [];

    days.push({
      date: dateStr,
      dayLabel: formatDayLabel(midDay, workspaceTimezone),
      plannedItems: items,
    });
  }

  return {
    weekStart,
    weekEnd,
    timezone: workspaceTimezone,
    days,
  };
}

// ---------------------------------------------------------------------------
// DB query function
// ---------------------------------------------------------------------------

export async function getCalendarWeekPublications(params: {
  workspaceId: number;
  workspaceTimezone: string;
  weekOffset?: number;
}): Promise<CalendarWeek> {
  const { workspaceId, workspaceTimezone, weekOffset = 0 } = params;
  const db = getDb();

  const { weekStart, weekEnd, exclusiveWeekEnd } = getCalendarWeekRange(
    workspaceTimezone,
    weekOffset,
  );

  // Query scheduled publications within the week range
  const rows = await db
    .select({
      publicationId: publications.id,
      contentItemId: contentItems.id,
      publishingHistoryGroupId: publications.publishingHistoryGroupId,
      scheduledFor: publications.scheduledFor,
      scheduledTimezone: publications.scheduledTimezone,
      bodySnapshot: publications.bodySnapshot,
      platform: variants.platform,
      accountLabel: connectedAccounts.userLabel,
    })
    .from(publications)
    .innerJoin(variants, eq(variants.id, publications.variantId))
    .innerJoin(contentItems, eq(contentItems.id, variants.contentItemId))
    .innerJoin(
      connectedAccounts,
      eq(connectedAccounts.id, publications.connectedAccountId),
    )
    .where(
      and(
        eq(connectedAccounts.workspaceId, workspaceId),
        eq(publications.status, "scheduled"),
        gte(publications.scheduledFor, weekStart),
        lt(publications.scheduledFor, exclusiveWeekEnd),
      ),
    )
    .orderBy(asc(publications.scheduledFor), asc(publications.id));

  // Query media for these publications
  const publicationIds = rows.map((r) => r.publicationId);
  let mediaRows: CalendarMediaRow[] = [];

  if (publicationIds.length > 0) {
    mediaRows = await db
      .select({
        publicationId: publicationMedia.publicationId,
        mediaId: publicationMedia.id,
        kind: publicationMedia.kind,
        storageKey: publicationMedia.storageKey,
        sortOrder: publicationMedia.sortOrder,
      })
      .from(publicationMedia)
      .where(inArray(publicationMedia.publicationId, publicationIds))
      .orderBy(
        asc(publicationMedia.publicationId),
        asc(publicationMedia.sortOrder),
      );
  }

  return groupCalendarPublications({
    rows,
    mediaRows,
    workspaceTimezone,
    weekStart,
    weekEnd,
  });
}
