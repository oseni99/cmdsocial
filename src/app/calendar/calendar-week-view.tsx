"use client";

import Link from "next/link";
import { useState } from "react";

type Destination = {
  publicationId: number;
  platform: string;
  accountLabel: string;
};

type PlannedItemData = {
  groupKey: string;
  contentItemId: number;
  publishingHistoryGroupId: string | null;
  scheduledForIso: string;
  timeLabel: string;
  originalTimeLabel: string | null;
  bodyPreview: string | null;
  destinations: Destination[];
  mediaUrl: string | null;
  mediaKind: string | null;
};

type DayData = {
  date: string;
  dayLabel: string;
  plannedItems: PlannedItemData[];
};

type CalendarWeekViewProps = {
  days: DayData[];
  canWrite: boolean;
  timezone: string;
};

const MAX_VISIBLE_DESTINATIONS = 2;

function getPlatformLabel(platform: string) {
  switch (platform) {
    case "x":
      return "X";
    case "linkedin":
      return "LinkedIn";
    case "instagram":
      return "Instagram";
    case "facebook":
      return "Facebook";
    case "threads":
      return "Threads";
    case "tiktok":
      return "TikTok";
    case "youtube":
      return "YouTube";
    default:
      return platform;
  }
}

function PlatformDot({ platform }: { platform: string }) {
  return (
    <span
      aria-hidden="true"
      className={`calendar-card__platform-dot calendar-card__platform-dot--${platform}`}
    />
  );
}

function getShortDayLabel(dayLabel: string) {
  const match = dayLabel.match(/^(\w+)/);
  return match ? match[1]!.slice(0, 3) : dayLabel.slice(0, 3);
}

function getDayNumber(date: string) {
  const parts = date.split("-");
  return Number(parts[2]);
}

function isToday(date: string) {
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return date === todayStr;
}

function CalendarCard({
  item,
  canWrite,
}: {
  item: PlannedItemData;
  canWrite: boolean;
}) {
  const groupDetailHref = item.publishingHistoryGroupId
    ? `/history/publication/group?contentItemId=${item.contentItemId}&publishingHistoryGroupId=${encodeURIComponent(item.publishingHistoryGroupId)}`
    : `/history/publication/group?contentItemId=${item.contentItemId}&scheduledFor=${encodeURIComponent(item.scheduledForIso)}`;
  const contentHref = `/content/${item.contentItemId}`;
  const visibleDestinations = item.destinations.slice(0, MAX_VISIBLE_DESTINATIONS);
  const overflowCount = item.destinations.length - MAX_VISIBLE_DESTINATIONS;

  return (
    <article className="calendar-card">
      {item.mediaUrl ? (
        <div className="calendar-card__thumb">
          {item.mediaKind === "video" ? (
            <video
              className="calendar-card__thumb-asset"
              preload="metadata"
              src={item.mediaUrl}
            />
          ) : (
            <img
              alt=""
              className="calendar-card__thumb-asset"
              src={item.mediaUrl}
            />
          )}
        </div>
      ) : null}

      {item.bodyPreview ? (
        <p className="calendar-card__body">
          {item.bodyPreview.length > 120
            ? `${item.bodyPreview.slice(0, 117).trimEnd()}…`
            : item.bodyPreview}
        </p>
      ) : null}

      <div className="calendar-card__destinations">
        {visibleDestinations.map((dest) => (
          <span className="calendar-card__dest" key={dest.publicationId}>
            <PlatformDot platform={dest.platform} />
            <span className="calendar-card__dest-label">
              {getPlatformLabel(dest.platform)} · {dest.accountLabel}
            </span>
          </span>
        ))}
        {overflowCount > 0 ? (
          <span className="calendar-card__dest calendar-card__dest--more">
            +{overflowCount} more
          </span>
        ) : null}
      </div>

      {item.originalTimeLabel ? (
        <p className="calendar-card__original-time">{item.originalTimeLabel}</p>
      ) : null}

      <div className="calendar-card__actions">
        <Link className="calendar-card__action calendar-card__action--primary" href={groupDetailHref}>
          View details
        </Link>
        <Link className="calendar-card__action" href={contentHref}>
          {canWrite ? "Edit content" : "Open content"}
        </Link>
      </div>
    </article>
  );
}

function TimeGroup({
  timeLabel,
  items,
  canWrite,
}: {
  timeLabel: string;
  items: PlannedItemData[];
  canWrite: boolean;
}) {
  return (
    <div className="calendar-time-group">
      <p className="calendar-time-group__label">{timeLabel}</p>
      <div className="calendar-time-group__cards">
        {items.map((item) => (
          <CalendarCard canWrite={canWrite} item={item} key={item.groupKey} />
        ))}
      </div>
    </div>
  );
}

function groupByTime(items: PlannedItemData[]) {
  const groups: { timeLabel: string; items: PlannedItemData[] }[] = [];

  for (const item of items) {
    const last = groups[groups.length - 1];

    if (last && last.timeLabel === item.timeLabel) {
      last.items.push(item);
    } else {
      groups.push({ timeLabel: item.timeLabel, items: [item] });
    }
  }

  return groups;
}

function DayColumn({
  day,
  canWrite,
}: {
  day: DayData;
  canWrite: boolean;
}) {
  const today = isToday(day.date);
  const timeGroups = groupByTime(day.plannedItems);

  return (
    <div className={`calendar-day${today ? " calendar-day--today" : ""}`}>
      <div className="calendar-day__header">
        <span className="calendar-day__weekday">{getShortDayLabel(day.dayLabel)}</span>
        <span className={`calendar-day__number${today ? " calendar-day__number--today" : ""}`}>
          {getDayNumber(day.date)}
        </span>
      </div>
      <div className="calendar-day__content">
        {timeGroups.length === 0 ? (
          <p className="calendar-day__empty">—</p>
        ) : (
          timeGroups.map((group) => (
            <TimeGroup
              canWrite={canWrite}
              items={group.items}
              key={group.timeLabel}
              timeLabel={group.timeLabel}
            />
          ))
        )}
      </div>
    </div>
  );
}

export function CalendarWeekView({ days, canWrite, timezone }: CalendarWeekViewProps) {
  const [selectedDayIndex, setSelectedDayIndex] = useState(() => {
    const todayIndex = days.findIndex((d) => isToday(d.date));
    return todayIndex >= 0 ? todayIndex : 0;
  });

  const selectedDay = days[selectedDayIndex]!;
  const timeGroups = groupByTime(selectedDay.plannedItems);

  return (
    <>
      {/* Desktop: 7-column week grid */}
      <section className="calendar-week-grid" aria-label={`Week calendar for ${timezone}`}>
        {days.map((day) => (
          <DayColumn canWrite={canWrite} day={day} key={day.date} />
        ))}
      </section>

      {/* Mobile: day tab strip + agenda */}
      <section className="calendar-mobile" aria-label={`Week calendar for ${timezone}`}>
        <div className="calendar-mobile__tabs" role="tablist" aria-label="Days of the week">
          {days.map((day, index) => {
            const today = isToday(day.date);
            const isSelected = index === selectedDayIndex;
            const hasItems = day.plannedItems.length > 0;

            return (
              <button
                aria-selected={isSelected}
                className={`calendar-mobile__tab${isSelected ? " calendar-mobile__tab--selected" : ""}${today ? " calendar-mobile__tab--today" : ""}`}
                key={day.date}
                onClick={() => setSelectedDayIndex(index)}
                role="tab"
                type="button"
              >
                <span className="calendar-mobile__tab-day">{getShortDayLabel(day.dayLabel)}</span>
                <span className={`calendar-mobile__tab-number${today ? " calendar-mobile__tab-number--today" : ""}`}>
                  {getDayNumber(day.date)}
                </span>
                {hasItems ? (
                  <span className="calendar-mobile__tab-dot" aria-hidden="true" />
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="calendar-mobile__agenda" role="tabpanel">
          <h2 className="calendar-mobile__agenda-title">{selectedDay.dayLabel}</h2>
          {timeGroups.length === 0 ? (
            <p className="calendar-mobile__agenda-empty">
              {canWrite ? "Nothing scheduled — create content to get started." : "Nothing scheduled for this day."}
            </p>
          ) : (
            timeGroups.map((group) => (
              <TimeGroup
                canWrite={canWrite}
                items={group.items}
                key={group.timeLabel}
                timeLabel={group.timeLabel}
              />
            ))
          )}
        </div>
      </section>
    </>
  );
}
