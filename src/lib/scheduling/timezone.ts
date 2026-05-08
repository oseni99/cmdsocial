import { normalizeWorkspaceTimezone } from "@/lib/workspaces/settings";

export type ScheduleWallClockResult =
  | {
      ok: true;
      scheduledFor: Date;
      timezone: string;
    }
  | {
      ok: false;
      error:
        | "missing_schedule"
        | "invalid_date"
        | "invalid_time"
        | "invalid_timezone"
        | "nonexistent_time";
    };

type WallClockParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
};

export type ScheduledTimeLabels = {
  primary: string;
  secondary: string | null;
};

function parsePublishDate(value: string): Pick<WallClockParts, "year" | "month" | "day"> | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());

  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const roundTrip = new Date(Date.UTC(year, month - 1, day));

  if (
    roundTrip.getUTCFullYear() !== year ||
    roundTrip.getUTCMonth() + 1 !== month ||
    roundTrip.getUTCDate() !== day
  ) {
    return null;
  }

  return { year, month, day };
}

function parsePublishTime(value: string): Pick<WallClockParts, "hour" | "minute"> | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value.trim());

  if (!match) {
    return null;
  }

  const hour = Number(match[1]);
  const minute = Number(match[2]);

  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return null;
  }

  return { hour, minute };
}

function getZonedParts(date: Date, timezone: string): WallClockParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));

  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
  };
}

function partsToUtcMs(parts: WallClockParts) {
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
}

function sameWallClockParts(left: WallClockParts, right: WallClockParts) {
  return (
    left.year === right.year &&
    left.month === right.month &&
    left.day === right.day &&
    left.hour === right.hour &&
    left.minute === right.minute
  );
}

export function convertWorkspaceWallClockToUtc(params: {
  publishDate: string;
  publishTime: string;
  timezone: string;
}): ScheduleWallClockResult {
  const publishDate = params.publishDate.trim();
  const publishTime = params.publishTime.trim();
  const timezone = normalizeWorkspaceTimezone(params.timezone);

  if (!publishDate || !publishTime) {
    return { ok: false, error: "missing_schedule" };
  }

  if (timezone !== params.timezone.trim()) {
    return { ok: false, error: "invalid_timezone" };
  }

  const dateParts = parsePublishDate(publishDate);

  if (!dateParts) {
    return { ok: false, error: "invalid_date" };
  }

  const timeParts = parsePublishTime(publishTime);

  if (!timeParts) {
    return { ok: false, error: "invalid_time" };
  }

  const targetParts = { ...dateParts, ...timeParts };
  let utcMs = partsToUtcMs(targetParts);

  for (let index = 0; index < 4; index += 1) {
    const zonedParts = getZonedParts(new Date(utcMs), timezone);
    const deltaMs = partsToUtcMs(targetParts) - partsToUtcMs(zonedParts);

    if (deltaMs === 0) {
      break;
    }

    utcMs += deltaMs;
  }

  const scheduledFor = new Date(utcMs);

  if (!sameWallClockParts(getZonedParts(scheduledFor, timezone), targetParts)) {
    return { ok: false, error: "nonexistent_time" };
  }

  return {
    ok: true,
    scheduledFor,
    timezone,
  };
}

export function getShortTimezoneLabel(timezone: string, date: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    timeZoneName: "short",
  }).formatToParts(date);

  return parts.find((part) => part.type === "timeZoneName")?.value ?? timezone;
}

function formatInTimezone(date: Date, timezone: string, options?: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: timezone,
    ...options,
  }).format(date);
}

export function getScheduledTimeLabels(params: {
  date: Date;
  scheduledTimezone: string;
  localTimezone?: string | null;
}): ScheduledTimeLabels {
  const scheduledTimezone = normalizeWorkspaceTimezone(params.scheduledTimezone);
  const localTimezone = params.localTimezone
    ? normalizeWorkspaceTimezone(params.localTimezone)
    : null;
  const timezoneLabel = getShortTimezoneLabel(scheduledTimezone, params.date);
  const primary = `${formatInTimezone(params.date, scheduledTimezone)} ${timezoneLabel}`;

  if (!localTimezone || localTimezone === scheduledTimezone) {
    return {
      primary,
      secondary: "Workspace time",
    };
  }

  const localLabel = getShortTimezoneLabel(localTimezone, params.date);

  return {
    primary,
    secondary: `Local: ${formatInTimezone(params.date, localTimezone)} ${localLabel}`,
  };
}
