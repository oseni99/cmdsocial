import Link from "next/link";
import { redirect } from "next/navigation";

import { CalendarWeekView } from "./calendar-week-view";
import { getCurrentSession } from "@/lib/auth/session";
import { requireCurrentUserWorkspaceAccess } from "@/lib/db/workspace";
import { buildSignedPublicationMediaPath } from "@/lib/media/publication-media";
import {
  getCalendarWeekPublications,
  parseCalendarWeekOffset,
} from "@/lib/publishing/calendar-read-model";
import { canWriteWorkspace } from "@/lib/workspaces/settings";
import { getSingleSearchParam, type RouteSearchParams } from "@/lib/navigation/search-params";

export const dynamic = "force-dynamic";

type CalendarPageProps = {
  searchParams?: Promise<RouteSearchParams>;
};

function getWeekSummary(days: { plannedItems: { scheduledFor: Date }[] }[]) {
  let plannedCount = 0;
  let nextScheduled: Date | null = null;
  const now = new Date();

  for (const day of days) {
    plannedCount += day.plannedItems.length;

    for (const item of day.plannedItems) {
      if (item.scheduledFor > now) {
        if (!nextScheduled || item.scheduledFor < nextScheduled) {
          nextScheduled = item.scheduledFor;
        }
      }
    }
  }

  return { plannedCount, nextScheduled };
}

function formatNextScheduled(date: Date, timezone: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export default async function CalendarPage({ searchParams }: CalendarPageProps) {
  const session = await getCurrentSession();

  if (!session) {
    redirect("/login");
  }

  const workspace = await requireCurrentUserWorkspaceAccess();
  const resolvedParams = (await searchParams) ?? {};
  const weekParam = getSingleSearchParam(resolvedParams, "week");
  const weekOffset = parseCalendarWeekOffset(weekParam);

  const calendarWeek = await getCalendarWeekPublications({
    workspaceId: workspace.id,
    workspaceTimezone: workspace.timezone,
    weekOffset,
  });

  const canWrite = canWriteWorkspace(workspace.role);
  const { plannedCount, nextScheduled } = getWeekSummary(calendarWeek.days);

  const weekLabel = new Intl.DateTimeFormat("en-US", {
    timeZone: workspace.timezone,
    month: "long",
    day: "numeric",
  }).format(calendarWeek.weekStart);

  const weekEndLabel = new Intl.DateTimeFormat("en-US", {
    timeZone: workspace.timezone,
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(calendarWeek.weekEnd);

  return (
    <main>
      <div className="shell workspace-page calendar-page">
        <section className="calendar-header">
          <div className="calendar-header__copy">
            <p className="calendar-header__eyebrow">Calendar</p>
            <h1 className="calendar-header__title">
              {weekLabel} – {weekEndLabel}
            </h1>
            <p className="calendar-header__summary">
              {plannedCount === 0
                ? "No posts scheduled this week"
                : `${plannedCount} post${plannedCount === 1 ? "" : "s"} planned`}
              {nextScheduled
                ? ` · Next: ${formatNextScheduled(nextScheduled, workspace.timezone)}`
                : null}
            </p>
          </div>
          <div className="calendar-header__nav">
            {weekOffset > 0 ? (
              <Link
                className="calendar-header__nav-btn"
                href={weekOffset === 1 ? "/calendar" : `/calendar?week=${weekOffset - 1}`}
              >
                <svg aria-hidden="true" fill="none" viewBox="0 0 16 16" width="16" height="16">
                  <path
                    d="M10 3.25L5.25 8L10 12.75"
                    stroke="currentColor"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="1.5"
                  />
                </svg>
                <span className="sr-only">Previous week</span>
              </Link>
            ) : (
              <span className="calendar-header__nav-btn calendar-header__nav-btn--disabled" aria-disabled="true">
                <svg aria-hidden="true" fill="none" viewBox="0 0 16 16" width="16" height="16">
                  <path
                    d="M10 3.25L5.25 8L10 12.75"
                    stroke="currentColor"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="1.5"
                  />
                </svg>
              </span>
            )}
            {weekOffset > 0 ? (
              <Link className="calendar-header__today-btn" href="/calendar">
                Today
              </Link>
            ) : (
              <span className="calendar-header__today-btn calendar-header__today-btn--current">
                This week
              </span>
            )}
            <Link
              className="calendar-header__nav-btn"
              href={`/calendar?week=${weekOffset + 1}`}
            >
              <svg aria-hidden="true" fill="none" viewBox="0 0 16 16" width="16" height="16">
                <path
                  d="M6 3.25L10.75 8L6 12.75"
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="1.5"
                />
              </svg>
              <span className="sr-only">Next week</span>
            </Link>
          </div>
          {canWrite ? (
            <Link className="calendar-header__create-btn" href="/content">
              Create content
            </Link>
          ) : null}
        </section>

        <CalendarWeekView
          days={calendarWeek.days.map((day) => ({
            date: day.date,
            dayLabel: day.dayLabel,
            plannedItems: day.plannedItems.map((item) => ({
              groupKey: item.groupKey,
              contentItemId: item.contentItemId,
              scheduledForIso: item.scheduledFor.toISOString(),
              publishingHistoryGroupId: item.publishingHistoryGroupId,
              timeLabel: item.timeLabel,
              originalTimeLabel: item.originalTimeLabel,
              bodyPreview: item.bodyPreview,
              destinations: item.destinations,
              mediaUrl: item.representativeMedia
                ? buildSignedPublicationMediaPath(item.representativeMedia.id)
                : null,
              mediaKind: item.representativeMedia?.kind ?? null,
            })),
          }))}
          canWrite={canWrite}
          timezone={workspace.timezone}
        />
      </div>
    </main>
  );
}
