"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";

import { ChannelTabBar, useChannelTabs } from "./channel-tabs";

import type { YouTubePlaylistOption } from "@/lib/connections/youtube-api";
import type {
  VariantReviewState,
  YouTubePrivacyStatus,
} from "@/lib/content/variant-settings";
import {
  getWorkspaceAccentTheme,
  getWorkspaceInitials,
  type WorkspaceAccentToken,
} from "@/lib/workspaces/settings";
import { getShortTimezoneLabel } from "@/lib/scheduling/timezone";

import {
  autosaveVariant,
  scheduleVariantPublication,
  upsertVariant,
} from "./actions";

type EditorPlatform = "x" | "linkedin" | "instagram" | "facebook" | "threads" | "tiktok" | "youtube";

type PlatformOption = {
  platform: EditorPlatform;
  label: string;
};

type ScheduleAllRow = {
  platform: EditorPlatform;
  label: string;
  defaultIncluded: boolean;
  badgeLabel: string;
  badgeTone: string;
  summary: string;
  preflightStatus: "pass" | "fail";
  preflightChecks: Array<{
    label: string;
    passed: boolean;
    detail: string;
  }>;
};

type AvailableAccount = {
  id: number;
  accountLabel: string;
  platformHandle: string | null;
};

type PlatformEditorAutosaveFormProps = {
  contentItemId: number;
  workspaceName: string;
  workspaceTimezone: string;
  workspaceAccentToken: WorkspaceAccentToken;
  workspaceLogoMediaAssetId: number | null;
  activePlatform: EditorPlatform;
  activePlatformLabel: string;
  activeVariantId: number | null;
  initialTitle: string;
  initialBody: string;
  initialReviewState: VariantReviewState;
  initialTikTokPhotoMusicMode: "recommended" | "none";
  initialTikTokPrivacyLevel: string;
  initialTikTokCommentsEnabled: boolean;
  tiktokCreatorInfoLoadStates: Record<
    string,
    {
      options: readonly string[];
      commentDisabled: boolean;
      error: string | null;
    }
  >;
  initialYouTubePrivacyStatus: YouTubePrivacyStatus;
  initialYouTubePlaylistId: string;
  initialYouTubePlaylistConnectedAccountId: number | null;
  availableAccounts: AvailableAccount[];
  initialSelectedConnectedAccountIds: number[];
  platformOptions: PlatformOption[];
  scheduleAllAction: (formData: FormData) => Promise<void>;
  scheduleAllRows: ScheduleAllRow[];
  scheduleAllEligiblePlatformCount: number;
  scheduleAllEligiblePublicationCount: number;
  youtubePlaylistLoadStates: Record<
    string,
    {
      options: readonly YouTubePlaylistOption[];
      error: string | null;
    }
  >;
  showVariantError: boolean;
  variantErrorMessage: string | undefined;
  showScheduleError: boolean;
  scheduleErrorMessage: string | undefined;
  showScheduleAllError: boolean;
  scheduleAllErrorMessage: string | undefined;
  canApprove: boolean;
  requireReviewApproval: boolean;
  unavailableAccountCount: number;
  mediaPanel?: ReactNode;
  historyPanel?: ReactNode;
  reviewNotesPanel?: ReactNode;
};

export type SaveState = "saved" | "unsaved" | "saving" | "error";
type ScheduleAllOverrides = Partial<Record<EditorPlatform, boolean>>;
type TikTokPhotoMusicMode = "recommended" | "none";

type PlatformEditorReviewContextValue = {
  reviewState: VariantReviewState;
  saveState: SaveState;
};

const PlatformEditorReviewContext = createContext<PlatformEditorReviewContextValue | null>(null);

export function usePlatformEditorReviewState() {
  return useContext(PlatformEditorReviewContext);
}

const AUTOSAVE_DELAY_MS = 900;
const SCHEDULE_DATE_RANGE_MONTHS = 12;

export function getSchedulingAccountGuidance(params: {
  activePlatform: EditorPlatform;
  selectedConnectedAccountCount: number;
}) {
  if (params.activePlatform === "x" && params.selectedConnectedAccountCount > 1) {
    return "Only one X account can be scheduled from this version. X may reject identical cross-account posts under its automation and spam rules, so choose one account or make distinct X versions.";
  }

  return null;
}

type ScheduleDatePopoverProps = {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  onOpenChange?: (open: boolean) => void;
};

function formatScheduleDateLabel(value: string) {
  const date = new Date(`${value}T00:00:00`);

  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(date);
}

function formatScheduleLongDateLabel(date: Date) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function toScheduleDateValue(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseScheduleDateValue(value: string) {
  if (!value) {
    return null;
  }

  const parsed = new Date(`${value}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function startOfScheduleDay(date: Date) {
  const normalized = new Date(date);
  normalized.setHours(0, 0, 0, 0);
  return normalized;
}

function addScheduleDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function addScheduleMonths(date: Date, months: number) {
  const next = new Date(date);
  next.setMonth(next.getMonth() + months);
  return next;
}

function getWorkspaceIdentityStyle(accentToken: WorkspaceAccentToken) {
  const theme = getWorkspaceAccentTheme(accentToken);

  return {
    "--workspace-accent-badge-background": theme.badgeBackground,
    "--workspace-accent-badge-border": theme.badgeBorder,
    "--workspace-accent-badge-foreground": theme.badgeForeground,
    "--workspace-accent-surface-background": theme.surfaceBackground,
    "--workspace-accent-surface-border": theme.surfaceBorder,
  } as CSSProperties;
}

function WorkspaceSchedulingIdentity({
  accentToken,
  logoMediaAssetId,
  name,
}: {
  accentToken: WorkspaceAccentToken;
  logoMediaAssetId: number | null;
  name: string;
}) {
  return (
    <span className="workspace-action-identity" style={getWorkspaceIdentityStyle(accentToken)}>
      {logoMediaAssetId ? (
        <img
          alt=""
          aria-hidden="true"
          className="workspace-action-identity__logo"
          src={`/api/media/${logoMediaAssetId}`}
        />
      ) : (
        <span aria-hidden="true" className="workspace-action-identity__badge">
          {getWorkspaceInitials(name)}
        </span>
      )}
      <span className="workspace-action-identity__copy">
        <span className="workspace-action-identity__label">Workspace</span>
        <span className="workspace-action-identity__name">{name}</span>
      </span>
    </span>
  );
}

function getPrimaryBlockingReason(row: ScheduleAllRow): string {
  const accountCheck = row.preflightChecks.find((c) => c.label === "Account readiness");
  if (accountCheck && !accountCheck.passed) return "No account connected";

  const rulesCheck = row.preflightChecks.find((c) => c.label === "Content and media rules");
  if (rulesCheck && !rulesCheck.passed) return "Content needs fixes";

  const approvalCheck = row.preflightChecks.find((c) => c.label === "Approval policy");
  if (approvalCheck && !approvalCheck.passed) return "Needs approval";

  const queueCheck = row.preflightChecks.find((c) => c.label === "Live queue conflicts");
  if (queueCheck && !queueCheck.passed) return "Already queued";

  const safeguardCheck = row.preflightChecks.find((c) => c.label === "Platform safeguards");
  if (safeguardCheck && !safeguardCheck.passed) return "Platform limit reached";

  return "Needs attention";
}

function endOfScheduleMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0);
}

function areSameScheduleDay(left: Date, right: Date) {
  return (
    left.getFullYear() === right.getFullYear()
    && left.getMonth() === right.getMonth()
    && left.getDate() === right.getDate()
  );
}

function formatScheduleMonthLabel(date: Date) {
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
  }).format(date);
}

function buildCalendarDays(viewMonth: Date) {
  const firstOfMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth(), 1);
  const start = addScheduleDays(firstOfMonth, -firstOfMonth.getDay());
  const days: Date[] = [];

  for (let index = 0; index < 42; index += 1) {
    days.push(addScheduleDays(start, index));
  }

  return days;
}

function ScheduleDatePopover({
  label,
  placeholder,
  value,
  onChange,
  onOpenChange,
}: ScheduleDatePopoverProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const today = useMemo(() => startOfScheduleDay(new Date()), []);
  const maxDate = useMemo(
    () => endOfScheduleMonth(addScheduleMonths(today, SCHEDULE_DATE_RANGE_MONTHS)),
    [today],
  );
  const selectedDate = useMemo(() => parseScheduleDateValue(value), [value]);
  const [viewMonth, setViewMonth] = useState<Date>(() => selectedDate ?? today);
  const calendarDays = useMemo(() => buildCalendarDays(viewMonth), [viewMonth]);
  const monthBackDisabled = useMemo(
    () => viewMonth.getFullYear() === today.getFullYear() && viewMonth.getMonth() === today.getMonth(),
    [today, viewMonth],
  );
  const monthForwardDisabled = useMemo(
    () => viewMonth.getFullYear() === maxDate.getFullYear() && viewMonth.getMonth() === maxDate.getMonth(),
    [maxDate, viewMonth],
  );

  useEffect(() => {
    onOpenChange?.(open);
  }, [onOpenChange, open]);

  useEffect(() => {
    if (!open) {
      return;
    }

    function handlePointerDown(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleEscape);

    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [open]);

  return (
    <div className="field schedule-popover" ref={containerRef}>
      <span className="field__label">{label}</span>
      <button
        aria-expanded={open}
        className={`schedule-popover__trigger ${value ? "" : "schedule-popover__trigger--placeholder"}`}
        onClick={() => setOpen((current) => !current)}
        type="button"
        >
        <span>{selectedDate ? formatScheduleDateLabel(value) : placeholder}</span>
        <span aria-hidden="true" className="schedule-popover__chevron">
          <ChevronDownIcon />
        </span>
      </button>
      {open ? (
        <div className="schedule-popover__menu schedule-popover__menu--calendar">
          <div className="schedule-calendar__header">
            <button
              className="schedule-calendar__nav"
              disabled={monthBackDisabled}
              onClick={() => setViewMonth((current) => addScheduleMonths(current, -1))}
              type="button"
            >
              ‹
            </button>
            <span className="schedule-calendar__month">{formatScheduleMonthLabel(viewMonth)}</span>
            <button
              className="schedule-calendar__nav"
              disabled={monthForwardDisabled}
              onClick={() => setViewMonth((current) => addScheduleMonths(current, 1))}
              type="button"
            >
              ›
            </button>
          </div>
          <div className="schedule-calendar__range">
            <span>From {formatScheduleLongDateLabel(today)}</span>
            <span>Until {formatScheduleLongDateLabel(maxDate)}</span>
          </div>
          <div className="schedule-calendar__weekdays" aria-hidden="true">
            {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((day) => (
              <span key={day}>{day}</span>
            ))}
          </div>
          <div className="schedule-calendar__grid">
            {calendarDays.map((day) => {
              const disabled = day < today || day > maxDate;
              const inMonth = day.getMonth() === viewMonth.getMonth();
              const selected = selectedDate ? areSameScheduleDay(day, selectedDate) : false;

              return (
                <button
                  className={`schedule-calendar__day ${
                    !inMonth ? "schedule-calendar__day--outside" : ""
                  } ${selected ? "schedule-calendar__day--selected" : ""}`}
                  disabled={disabled}
                  key={day.toISOString()}
                  onClick={() => {
                    onChange(toScheduleDateValue(day));
                    setOpen(false);
                  }}
                  type="button"
                >
                  {day.getDate()}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function parseTimeValue(value: string): { hour: number; minute: number; period: "AM" | "PM" } {
  const match = /^(\d{2}):(\d{2})$/.exec(value);

  if (!match) {
    return { hour: 12, minute: 0, period: "AM" };
  }

  const h24 = Number(match[1]);
  const minute = Number(match[2]);
  const period: "AM" | "PM" = h24 >= 12 ? "PM" : "AM";
  const hour = h24 === 0 ? 12 : h24 > 12 ? h24 - 12 : h24;

  return { hour, minute, period };
}

function toTimeValue(hour: number, minute: number, period: "AM" | "PM") {
  let h24 = hour === 12 ? 0 : hour;

  if (period === "PM") {
    h24 += 12;
  }

  return `${String(h24).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function ScheduleTimePicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const parsed = parseTimeValue(value);
  const hasValue = /^\d{2}:\d{2}$/.test(value);

  return (
    <div className="field schedule-time-picker">
      <span className="field__label">{label}</span>
      <div className="schedule-time-picker__row">
        <select
          aria-label="Hour"
          className="schedule-time-picker__select"
          value={hasValue ? String(parsed.hour) : ""}
          onChange={(event) => {
            const hour = Number(event.target.value);
            onChange(toTimeValue(hour, parsed.minute, parsed.period));
          }}
        >
          {!hasValue && <option value="">–</option>}
          {Array.from({ length: 12 }, (_, index) => index + 1).map((hour) => (
            <option key={hour} value={hour}>{hour}</option>
          ))}
        </select>
        <span className="schedule-time-picker__colon" aria-hidden="true">:</span>
        <select
          aria-label="Minute"
          className="schedule-time-picker__select"
          value={hasValue ? String(parsed.minute) : ""}
          onChange={(event) => {
            const minute = Number(event.target.value);
            onChange(toTimeValue(parsed.hour, minute, parsed.period));
          }}
        >
          {!hasValue && <option value="">––</option>}
          {Array.from({ length: 60 }, (_, index) => index).map((minute) => (
            <option key={minute} value={minute}>{String(minute).padStart(2, "0")}</option>
          ))}
        </select>
        <select
          aria-label="AM or PM"
          className="schedule-time-picker__select schedule-time-picker__select--period"
          value={hasValue ? parsed.period : ""}
          onChange={(event) => {
            const period = event.target.value as "AM" | "PM";
            onChange(toTimeValue(parsed.hour, parsed.minute, period));
          }}
        >
          {!hasValue && <option value="">–</option>}
          <option value="AM">AM</option>
          <option value="PM">PM</option>
        </select>
      </div>
    </div>
  );
}

function buildSnapshot(
  title: string,
  body: string,
  reviewState: VariantReviewState,
  connectedAccountIds: number[],
  tiktokPhotoMusicMode: TikTokPhotoMusicMode,
  tiktokPrivacyLevel: string,
  tiktokCommentsEnabled: boolean,
  youtubePrivacyStatus: YouTubePrivacyStatus,
  youtubePlaylistId: string,
  youtubePlaylistConnectedAccountId: number | null,
) {
  return JSON.stringify({
    title,
    body,
    reviewState,
    connectedAccountIds: [...connectedAccountIds].sort((left, right) => left - right),
    tiktokPhotoMusicMode,
    tiktokPrivacyLevel,
    tiktokCommentsEnabled,
    youtubePrivacyStatus,
    youtubePlaylistId,
    youtubePlaylistConnectedAccountId,
  });
}

function buildPlatformPath(contentItemId: number, platform: EditorPlatform) {
  return `/content/${contentItemId}?platform=${platform}`;
}

function formatTikTokPrivacyLabel(value: string): string {
  switch (value) {
    case "PUBLIC_TO_EVERYONE": return "Public";
    case "MUTUAL_FOLLOW_FRIENDS": return "Friends";
    case "FOLLOWER_OF_CREATOR": return "Followers";
    case "SELF_ONLY": return "Only me";
    default: return value.replace(/_/g, " ").toLowerCase();
  }
}

function getCompactAccountHandle(account: AvailableAccount) {
  return account.platformHandle?.trim() || account.accountLabel;
}

function getEditedReviewState(currentReviewState: VariantReviewState): VariantReviewState {
  return currentReviewState === "draft" ? currentReviewState : "draft";
}

function getCompactAccountAvatar(account: AvailableAccount) {
  const source = getCompactAccountHandle(account).replace(/^@/, "").trim();
  return source.charAt(0).toUpperCase() || "?";
}

function PlatformLogo({
  platform,
}: {
  platform: EditorPlatform;
}) {
  switch (platform) {
    case "x":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <path
            d="M14.98 3.2H17.48L12.01 9.45L18.44 18H13.66L9.72 12.82L5.15 18H2.64L8.5 11.33L2.34 3.2H7.25L10.82 7.95L14.98 3.2Z"
            fill="#111111"
          />
        </svg>
      );
    case "linkedin":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <rect fill="#0A66C2" height="14" rx="2.6" width="14" x="3" y="3" />
          <path
            d="M7.2 8.2V13M10 13V9.8C10 8.95 10.46 8.4 11.28 8.4C12.08 8.4 12.5 8.94 12.5 9.8V13M7.2 6.8C7.2 7.19 6.89 7.5 6.5 7.5C6.11 7.5 5.8 7.19 5.8 6.8C5.8 6.41 6.11 6.1 6.5 6.1C6.89 6.1 7.2 6.41 7.2 6.8Z"
            stroke="#fff"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.3"
          />
        </svg>
      );
    case "instagram":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <defs>
            <linearGradient id="edit-post-instagram-gradient" x1="3" x2="17" y1="17" y2="3">
              <stop offset="0%" stopColor="#F58529" />
              <stop offset="45%" stopColor="#DD2A7B" />
              <stop offset="100%" stopColor="#515BD4" />
            </linearGradient>
          </defs>
          <rect
            fill="url(#edit-post-instagram-gradient)"
            height="14"
            rx="4"
            width="14"
            x="3"
            y="3"
          />
          <rect height="8" rx="2.5" stroke="#fff" strokeWidth="1.4" width="8" x="6" y="6" />
          <circle cx="10" cy="10" r="1.9" stroke="#fff" strokeWidth="1.4" />
          <circle cx="13.5" cy="6.5" fill="#fff" r=".8" />
        </svg>
      );
    case "facebook":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <circle cx="10" cy="10" fill="#1877F2" r="7" />
          <path
            d="M10.85 14V10.42H12.28L12.5 8.83H10.85V7.85C10.85 7.39 11.07 7.07 11.82 7.07H12.67V5.62C12.51 5.6 12.08 5.56 11.46 5.56C10.03 5.56 9.12 6.4 9.12 8.08V8.83H7.84V10.42H9.12V14"
            fill="#fff"
          />
        </svg>
      );
    case "threads":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <path
            d="M13.86 8.45C13.72 6.9 12.82 5.71 11.52 5.08C10.36 4.52 8.95 4.44 7.62 4.86C5.45 5.54 4.02 7.49 4.02 9.81C4.02 12.45 5.98 14.55 8.62 14.55H8.65C10.84 14.55 12.6 13.56 13.37 11.88C13.94 10.62 14 9.2 13.86 8.45ZM8.72 12.88H8.7C7.02 12.88 5.79 11.61 5.79 9.85C5.79 8.27 6.72 6.95 8.15 6.5C9.02 6.22 9.93 6.28 10.7 6.65C11.44 7.01 11.98 7.71 12.13 8.65C11.97 8.59 11.79 8.55 11.59 8.52C11.24 7.62 10.34 7 9.19 7C7.75 7 6.66 8.08 6.66 9.5C6.66 10.87 7.65 11.92 8.94 11.92C9.73 11.92 10.44 11.49 10.88 10.82C11.23 10.89 11.51 11.01 11.71 11.17C11.19 12.22 10.1 12.88 8.72 12.88Z"
            fill="#111111"
          />
        </svg>
      );
    case "tiktok":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <path
            d="M11.58 5.12C12.1 6.05 13.01 6.7 14.15 6.89V8.64C13.25 8.58 12.34 8.3 11.58 7.8V11.87C11.58 13.99 9.98 15.59 7.92 15.59C5.87 15.59 4.27 13.99 4.27 11.94C4.27 9.99 5.72 8.48 7.64 8.29V10.16C6.82 10.34 6.23 11.04 6.23 11.94C6.23 12.95 6.99 13.71 7.92 13.71C8.94 13.71 9.63 13.01 9.63 11.94V4.17H11.58V5.12Z"
            fill="#111111"
          />
          <path
            d="M11.02 5.62C11.54 6.55 12.46 7.2 13.59 7.39V9.14C12.69 9.08 11.78 8.8 11.02 8.3V12.36C11.02 14.49 9.43 16.08 7.36 16.08C5.31 16.08 3.72 14.49 3.72 12.44C3.72 10.49 5.16 8.98 7.09 8.79V10.65C6.26 10.84 5.68 11.54 5.68 12.44C5.68 13.45 6.43 14.21 7.36 14.21C8.39 14.21 9.08 13.5 9.08 12.44V4.67H11.02V5.62Z"
            fill="#25F4EE"
            opacity="0.78"
          />
          <path
            d="M12.08 4.66C12.6 5.59 13.52 6.24 14.65 6.43V8.18C13.75 8.12 12.84 7.84 12.08 7.34V11.4C12.08 13.53 10.48 15.13 8.42 15.13C6.37 15.13 4.78 13.53 4.78 11.48C4.78 9.53 6.22 8.03 8.15 7.83V9.7C7.32 9.88 6.74 10.58 6.74 11.48C6.74 12.49 7.49 13.25 8.42 13.25C9.45 13.25 10.14 12.55 10.14 11.48V3.71H12.08V4.66Z"
            fill="#FE2C55"
            opacity="0.78"
          />
        </svg>
      );
    case "youtube":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <path
            d="M17.13 6.31C16.78 5.37 16.05 4.63 15.11 4.29C13.41 3.67 10.67 3.67 10.67 3.67C10.67 3.67 7.92 3.67 6.22 4.29C5.28 4.63 4.55 5.37 4.2 6.31C3.58 8.01 3.58 10 3.58 10C3.58 10 3.58 11.99 4.2 13.69C4.55 14.63 5.28 15.37 6.22 15.71C7.92 16.33 10.67 16.33 10.67 16.33C10.67 16.33 13.41 16.33 15.11 15.71C16.05 15.37 16.78 14.63 17.13 13.69C17.75 11.99 17.75 10 17.75 10C17.75 10 17.75 8.01 17.13 6.31Z"
            fill="#FF0000"
          />
          <path d="M9.49 12.57L12.96 10L9.49 7.43V12.57Z" fill="#fff" />
        </svg>
      );
  }
}

function ChevronDownIcon() {
  return (
    <svg aria-hidden="true" fill="none" viewBox="0 0 16 16">
      <path
        d="M4 6.5L8 10L12 6.5"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.5"
      />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg aria-hidden="true" fill="none" viewBox="0 0 14 14">
      <path
        d="M3.2 7.2L5.7 9.7L10.8 4.6"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.6"
      />
    </svg>
  );
}

function AlertIcon() {
  return (
    <svg aria-hidden="true" fill="none" viewBox="0 0 14 14">
      <path
        d="M7 4.1V7.2M7 9.75H7.01M6.16 1.93L1.67 10.01C1.3 10.68 1.79 11.5 2.56 11.5H11.44C12.21 11.5 12.7 10.68 12.33 10.01L7.84 1.93C7.46 1.24 6.54 1.24 6.16 1.93Z"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.25"
      />
    </svg>
  );
}

function getScheduleBadgeClassName(tone: string) {
  switch (tone) {
    case "success":
      return "schedule-all-choice__badge schedule-all-choice__badge--success";
    case "active":
      return "schedule-all-choice__badge schedule-all-choice__badge--active";
    default:
      return "schedule-all-choice__badge schedule-all-choice__badge--muted";
  }
}

export function buildScheduleAllOverridesStorageKey(contentItemId: number) {
  return `content:${contentItemId}:schedule-all-overrides`;
}

export function normalizeScheduleAllOverrides(
  rows: ScheduleAllRow[],
  overrides: ScheduleAllOverrides,
) {
  const rowDefaults = new Map(rows.map((row) => [row.platform, row.defaultIncluded]));
  const normalized: ScheduleAllOverrides = {};

  for (const [platform, included] of Object.entries(overrides) as [EditorPlatform, boolean][]) {
    const defaultIncluded = rowDefaults.get(platform);

    if (typeof defaultIncluded !== "boolean") {
      continue;
    }

    if (included !== defaultIncluded) {
      normalized[platform] = included;
    }
  }

  return normalized;
}


export function resolveScheduleAllIncludedPlatforms(
  rows: ScheduleAllRow[],
  overrides: ScheduleAllOverrides,
) {
  const normalizedOverrides = normalizeScheduleAllOverrides(rows, overrides);

  return rows
    .filter((row) => normalizedOverrides[row.platform] ?? row.defaultIncluded)
    .map((row) => row.platform);
}

function readScheduleAllOverrides(
  storageKey: string,
  rows: ScheduleAllRow[],
): ScheduleAllOverrides {
  if (typeof window === "undefined") {
    return {};
  }

  const rawValue = window.sessionStorage.getItem(storageKey);

  if (!rawValue) {
    return {};
  }

  try {
    const parsed = JSON.parse(rawValue) as ScheduleAllOverrides;
    return normalizeScheduleAllOverrides(rows, parsed);
  } catch {
    return {};
  }
}

export function PlatformEditorAutosaveForm({
  contentItemId,
  workspaceName,
  workspaceTimezone,
  workspaceAccentToken,
  workspaceLogoMediaAssetId,
  activePlatform,
  activePlatformLabel,
  activeVariantId,
  initialTitle,
  initialBody,
  initialReviewState,
  initialTikTokPhotoMusicMode,
  initialTikTokPrivacyLevel,
  initialTikTokCommentsEnabled,
  tiktokCreatorInfoLoadStates,
  initialYouTubePrivacyStatus,
  initialYouTubePlaylistId,
  initialYouTubePlaylistConnectedAccountId,
  availableAccounts,
  initialSelectedConnectedAccountIds,
  platformOptions,
  scheduleAllAction,
  scheduleAllRows,
  scheduleAllEligiblePlatformCount,
  scheduleAllEligiblePublicationCount,
  youtubePlaylistLoadStates,
  showVariantError,
  variantErrorMessage,
  showScheduleError,
  scheduleErrorMessage,
  showScheduleAllError,
  scheduleAllErrorMessage,
  canApprove,
  requireReviewApproval,
  unavailableAccountCount,
  mediaPanel,
  historyPanel,
  reviewNotesPanel,
}: PlatformEditorAutosaveFormProps) {
  const { activeTab, setActiveTab } = useChannelTabs();
  const [title, setTitle] = useState(initialTitle);
  const [body, setBody] = useState(initialBody);
  const [reviewState, setReviewState] = useState<VariantReviewState>(initialReviewState);
  const [variantId, setVariantId] = useState<number | null>(activeVariantId);
  const [selectedConnectedAccountIds, setSelectedConnectedAccountIds] = useState(
    initialSelectedConnectedAccountIds,
  );
  const [tiktokPhotoMusicMode, setTikTokPhotoMusicMode] = useState<TikTokPhotoMusicMode>(
    initialTikTokPhotoMusicMode,
  );
  const [tiktokPrivacyLevel, setTikTokPrivacyLevel] = useState(initialTikTokPrivacyLevel);
  const [tiktokCommentsEnabled, setTikTokCommentsEnabled] = useState(initialTikTokCommentsEnabled);
  const [youtubePrivacyStatus, setYouTubePrivacyStatus] = useState<YouTubePrivacyStatus>(
    initialYouTubePrivacyStatus,
  );
  const [youtubePlaylistId, setYouTubePlaylistId] = useState(initialYouTubePlaylistId);
  const [youtubePlaylistConnectedAccountId, setYouTubePlaylistConnectedAccountId] = useState<
    number | null
  >(initialYouTubePlaylistConnectedAccountId);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [autosaveMessage, setAutosaveMessage] = useState("Version saved");
  const latestRequestIdRef = useRef(0);
  const lastSavedSnapshotRef = useRef(
    buildSnapshot(
      initialTitle,
      initialBody,
      initialReviewState,
      initialSelectedConnectedAccountIds,
      initialTikTokPhotoMusicMode,
      initialTikTokPrivacyLevel,
      initialTikTokCommentsEnabled,
      initialYouTubePrivacyStatus,
      initialYouTubePlaylistId,
      initialYouTubePlaylistConnectedAccountId,
    ),
  );
  const scheduleAllStorageKey = buildScheduleAllOverridesStorageKey(contentItemId);
  const [scheduleAllOverrides, setScheduleAllOverrides] = useState<ScheduleAllOverrides>(() =>
    readScheduleAllOverrides(scheduleAllStorageKey, scheduleAllRows),
  );
  const [scheduleAllDate, setScheduleAllDate] = useState("");
  const [scheduleAllTime, setScheduleAllTime] = useState("");
  const [platformScheduleDate, setPlatformScheduleDate] = useState("");
  const [platformScheduleTime, setPlatformScheduleTime] = useState("");
  const [bulkScheduleOpen, setBulkScheduleOpen] = useState(showScheduleAllError);
  const [bulkDatePopoverOpen, setBulkDatePopoverOpen] = useState(false);
  const bulkScheduleRef = useRef<HTMLElement>(null);

  useEffect(() => {
    function handleScheduleAllOpen() {
      setActiveTab("schedule");
      setBulkScheduleOpen(true);
      requestAnimationFrame(() => {
        bulkScheduleRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    }
    window.addEventListener("schedule-all-open", handleScheduleAllOpen);
    return () => window.removeEventListener("schedule-all-open", handleScheduleAllOpen);
  }, [setActiveTab]);

  const currentSnapshot = useMemo(
    () =>
      buildSnapshot(
        title,
        body,
        reviewState,
        selectedConnectedAccountIds,
        tiktokPhotoMusicMode,
        tiktokPrivacyLevel,
        tiktokCommentsEnabled,
        youtubePrivacyStatus,
        youtubePlaylistId,
        youtubePlaylistConnectedAccountId,
      ),
    [
      body,
      reviewState,
      selectedConnectedAccountIds,
      tiktokCommentsEnabled,
      tiktokPhotoMusicMode,
      tiktokPrivacyLevel,
      title,
      youtubePlaylistConnectedAccountId,
      youtubePlaylistId,
      youtubePrivacyStatus,
    ],
  );
  const scheduleAllIncludedPlatforms = useMemo(
    () => new Set(resolveScheduleAllIncludedPlatforms(scheduleAllRows, scheduleAllOverrides)),
    [scheduleAllOverrides, scheduleAllRows],
  );

  const schedulingAccountGuidance = getSchedulingAccountGuidance({
    activePlatform,
    selectedConnectedAccountCount: selectedConnectedAccountIds.length,
  });

  const readyRows = scheduleAllRows.filter((row) => row.preflightStatus === "pass");
  const blockedRows = scheduleAllRows.filter((row) => row.preflightStatus === "fail");
  const readyPlatformNames = readyRows.map((r) => r.label).join(", ");

  const [blockedDetailOpen, setBlockedDetailOpen] = useState(false);

  const blockedByReason = useMemo(() => {
    const groups = new Map<string, ScheduleAllRow[]>();
    for (const row of blockedRows) {
      const reason = getPrimaryBlockingReason(row);
      const existing = groups.get(reason) ?? [];
      existing.push(row);
      groups.set(reason, existing);
    }
    return Array.from(groups.entries()).map(([reason, platforms]) => ({
      reason,
      platforms,
    }));
  }, [blockedRows]);

  function updateDirtyState(
    nextTitle: string,
    nextBody: string,
    nextReviewState: VariantReviewState,
    nextConnectedAccountIds: number[],
    nextTikTokPhotoMusicMode: TikTokPhotoMusicMode,
    nextTikTokPrivacyLevel: string,
    nextTikTokCommentsEnabled: boolean,
    nextYouTubePrivacyStatus: YouTubePrivacyStatus,
    nextYouTubePlaylistId: string,
    nextYouTubePlaylistConnectedAccountId: number | null,
  ) {
    if (
      buildSnapshot(
        nextTitle,
        nextBody,
        nextReviewState,
        nextConnectedAccountIds,
        nextTikTokPhotoMusicMode,
        nextTikTokPrivacyLevel,
        nextTikTokCommentsEnabled,
        nextYouTubePrivacyStatus,
        nextYouTubePlaylistId,
        nextYouTubePlaylistConnectedAccountId,
      )
      === lastSavedSnapshotRef.current
    ) {
      setSaveState("saved");
      setAutosaveMessage("Version saved");
      return;
    }

    setSaveState("unsaved");
    setAutosaveMessage("Version changes not saved yet");
  }

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const normalizedOverrides = normalizeScheduleAllOverrides(scheduleAllRows, scheduleAllOverrides);

    if (Object.keys(normalizedOverrides).length === 0) {
      window.sessionStorage.removeItem(scheduleAllStorageKey);
      return;
    }

    window.sessionStorage.setItem(scheduleAllStorageKey, JSON.stringify(normalizedOverrides));
  }, [scheduleAllOverrides, scheduleAllRows, scheduleAllStorageKey]);

  useEffect(() => {
    if (currentSnapshot === lastSavedSnapshotRef.current) {
      return;
    }

    const timeout = window.setTimeout(() => {
      const requestId = latestRequestIdRef.current + 1;
      latestRequestIdRef.current = requestId;
      setSaveState("saving");
      setAutosaveMessage("Saving version...");

      void autosaveVariant({
        contentItemId,
        variantId,
        platform: activePlatform,
        title,
        body,
        reviewState,
        preferredConnectedAccountIds: selectedConnectedAccountIds,
        tiktokPhotoMusicMode,
        tiktokPrivacyLevel,
        tiktokCommentsEnabled,
        youtubePrivacyStatus,
        youtubePlaylistId,
        youtubePlaylistConnectedAccountId,
      })
        .then((result) => {
          if (latestRequestIdRef.current !== requestId) {
            return;
          }

          if (result.status === "error") {
            setSaveState("error");
            setAutosaveMessage(result.message);
            return;
          }

          lastSavedSnapshotRef.current = currentSnapshot;
          setVariantId(result.variantId);
          setSaveState("saved");
          setAutosaveMessage(
            result.validationIssues.length > 0
              ? "Saved. Review validation guidance below."
              : "Saved just now",
          );
        })
        .catch(() => {
          if (latestRequestIdRef.current !== requestId) {
            return;
          }

          setSaveState("error");
          setAutosaveMessage("Autosave paused. Keep editing and try again.");
        });
    }, AUTOSAVE_DELAY_MS);

    return () => window.clearTimeout(timeout);
  }, [
    activePlatform,
    body,
    contentItemId,
    currentSnapshot,
    reviewState,
    selectedConnectedAccountIds,
    tiktokPhotoMusicMode,
    title,
    variantId,
    youtubePlaylistConnectedAccountId,
    youtubePlaylistId,
    youtubePrivacyStatus,
  ]);

  const tiktokAvailablePrivacyOptions = useMemo(() => {
    if (activePlatform !== "tiktok") return [];
    const selectedStates = selectedConnectedAccountIds
      .map((id) => tiktokCreatorInfoLoadStates[String(id)])
      .filter(Boolean);
    if (selectedStates.length === 0) return [];
    if (selectedStates.some((s) => s.error)) return [];
    const optionSets = selectedStates.map((s) => new Set(s.options));
    const first = optionSets[0];
    if (!first) return [];
    return [...first].filter((opt) => optionSets.every((set) => set.has(opt)));
  }, [activePlatform, selectedConnectedAccountIds, tiktokCreatorInfoLoadStates]);

  const tiktokCommentDisabledByAccount = useMemo(() => {
    if (activePlatform !== "tiktok") return false;
    return selectedConnectedAccountIds.some((id) => {
      const state = tiktokCreatorInfoLoadStates[String(id)];
      return state?.commentDisabled === true;
    });
  }, [activePlatform, selectedConnectedAccountIds, tiktokCreatorInfoLoadStates]);

  const tiktokCreatorInfoError = useMemo(() => {
    if (activePlatform !== "tiktok") return null;
    const errorState = selectedConnectedAccountIds
      .map((id) => tiktokCreatorInfoLoadStates[String(id)])
      .find((s) => s?.error);
    return errorState?.error ?? null;
  }, [activePlatform, selectedConnectedAccountIds, tiktokCreatorInfoLoadStates]);

  const tiktokCreatorInfoLoading = useMemo(() => {
    if (activePlatform !== "tiktok") return false;
    if (selectedConnectedAccountIds.length === 0) return false;
    return selectedConnectedAccountIds.some((id) => !tiktokCreatorInfoLoadStates[String(id)]);
  }, [activePlatform, selectedConnectedAccountIds, tiktokCreatorInfoLoadStates]);

  const activeYouTubePlaylistAccountId =
    activePlatform === "youtube" && selectedConnectedAccountIds.length === 1
      ? selectedConnectedAccountIds[0] ?? null
      : null;
  const activeYouTubePlaylistLoadState =
    activeYouTubePlaylistAccountId != null
      ? youtubePlaylistLoadStates[activeYouTubePlaylistAccountId] ?? {
          options: [],
          error: null,
        }
      : null;

  return (
    <div className="platform-editor-stack" data-active-tab={activeTab}>
    <form action={upsertVariant} className="platform-editor-stack" id="platform-editor-form">
      <input name="contentItemId" type="hidden" value={contentItemId} />
      <input name="platform" type="hidden" value={activePlatform} />
      <input name="reviewState" type="hidden" value={reviewState} />
      <input name="status" type="hidden" value="ready" />
      {variantId ? <input name="variantId" type="hidden" value={variantId} /> : null}
      <input name="tiktokPrivacyLevel" type="hidden" value={tiktokPrivacyLevel} />
      <input name="tiktokCommentsEnabled" type="hidden" value={tiktokCommentsEnabled ? "on" : "off"} />
      <div className="platform-tabs" role="tablist" aria-label="Platform versions">
        {platformOptions.map((platform) => (
          <Link
            aria-current={platform.platform === activePlatform ? "page" : undefined}
            className={`platform-tab ${
              platform.platform === activePlatform ? "platform-tab--active" : ""
            }`}
            href={buildPlatformPath(contentItemId, platform.platform)}
            key={platform.platform}
          >
            <span aria-hidden="true" className="platform-tab__logo">
              <PlatformLogo platform={platform.platform} />
            </span>
            {platform.label}
          </Link>
        ))}
      </div>

      <ChannelTabBar activeTab={activeTab} onTabChange={setActiveTab} />

      <div data-channel-tab="edit">
      <article className="product-surface platform-card platform-card--active">
        <div className="form-stack platform-card__body">
          <label className="field workflow-field">
            <span className="field__label">Workflow</span>
            <select
              className="field__input workflow-select"
              data-state={reviewState}
              onChange={(event) => {
                const nextReviewState =
                  event.target.value === "approved"
                    ? "approved"
                    : event.target.value === "ready_for_review"
                      ? "ready_for_review"
                      : event.target.value === "changes_requested"
                        ? "changes_requested"
                        : "draft";
                setReviewState(nextReviewState);
                updateDirtyState(
                  title,
                  body,
                  nextReviewState,
                  selectedConnectedAccountIds,
                  tiktokPhotoMusicMode,
                  tiktokPrivacyLevel,
                  tiktokCommentsEnabled,
                  youtubePrivacyStatus,
                  youtubePlaylistId,
                  youtubePlaylistConnectedAccountId,
                );
              }}
              value={reviewState}
            >
              <option value="draft">Draft</option>
              <option value="ready_for_review">Ready for review</option>
              {reviewState === "changes_requested" ? (
                <option disabled value="changes_requested">Changes requested</option>
              ) : null}
              {canApprove || reviewState === "approved" ? (
                <option disabled={!canApprove} value="approved">
                  Approved
                </option>
              ) : null}
            </select>
          </label>
          {activePlatform === "youtube" ? (
            <label className="field">
              <span className="field__label">YouTube title</span>
              <input
                className="field__input"
                name="title"
                onChange={(event) => {
                  const nextTitle = event.target.value;
                  const nextReviewState = getEditedReviewState(reviewState);
                  setTitle(nextTitle);
                  setReviewState(nextReviewState);
                  updateDirtyState(
                    nextTitle,
                    body,
                    nextReviewState,
                    selectedConnectedAccountIds,
                    tiktokPhotoMusicMode,
                    tiktokPrivacyLevel,
                    tiktokCommentsEnabled,
                    youtubePrivacyStatus,
                    youtubePlaylistId,
                    youtubePlaylistConnectedAccountId,
                  );
                }}
                type="text"
                value={title}
              />
            </label>
          ) : null}
          <label className="field">
            <span className="field__label">
              {activePlatform === "youtube" ? "Description" : "Content"}
            </span>
            <textarea
              className="field__textarea"
              name="body"
              onChange={(event) => {
                const nextBody = event.target.value;
                const nextReviewState = getEditedReviewState(reviewState);
                setBody(nextBody);
                setReviewState(nextReviewState);
                updateDirtyState(
                  title,
                  nextBody,
                  nextReviewState,
                  selectedConnectedAccountIds,
                  tiktokPhotoMusicMode,
                  tiktokPrivacyLevel,
                  tiktokCommentsEnabled,
                  youtubePrivacyStatus,
                  youtubePlaylistId,
                  youtubePlaylistConnectedAccountId,
                );
              }}
              rows={8}
              value={body}
            />
          </label>
          <p
            aria-live="polite"
            className={`autosave-status autosave-status--${saveState}`}
          >
            <span className="autosave-status__dot" aria-hidden="true" />
            {autosaveMessage}
          </p>
          {showVariantError ? (
            <p className="form-feedback form-feedback--error">{variantErrorMessage}</p>
          ) : null}
          {activePlatform === "tiktok" ? (
            <label className="field">
              <span className="field__label">Music for TikTok photo posts</span>
              <select
                className="field__input"
                name="tiktokPhotoMusic"
                onChange={(event) => {
                  const nextMode = event.target.value === "none" ? "none" : "recommended";
                  const nextReviewState = getEditedReviewState(reviewState);
                  setTikTokPhotoMusicMode(nextMode);
                  setReviewState(nextReviewState);
                  updateDirtyState(
                    title,
                    body,
                    nextReviewState,
                    selectedConnectedAccountIds,
                    nextMode,
                    tiktokPrivacyLevel,
                    tiktokCommentsEnabled,
                    youtubePrivacyStatus,
                    youtubePlaylistId,
                    youtubePlaylistConnectedAccountId,
                  );
                }}
                value={tiktokPhotoMusicMode}
              >
                <option value="recommended">Add recommended music</option>
                <option value="none">No music</option>
              </select>
              <span className="table__subcopy">
                Photo posts only. Videos keep their original audio.
              </span>
            </label>
          ) : null}
          {activePlatform === "tiktok" ? (
            <label className="field">
              <span className="field__label">TikTok privacy</span>
              {tiktokCreatorInfoError ? (
                <span className="table__subcopy">{tiktokCreatorInfoError}</span>
              ) : tiktokCreatorInfoLoading || tiktokAvailablePrivacyOptions.length === 0 ? (
                <select className="field__input" disabled>
                  <option>{selectedConnectedAccountIds.length === 0 ? "Select an account first" : "Loading…"}</option>
                </select>
              ) : (
                <select
                  className="field__input"
                  name="tiktokPrivacyLevel"
                  onChange={(event) => {
                    const next = event.target.value;
                    const nextReviewState = getEditedReviewState(reviewState);
                    setTikTokPrivacyLevel(next);
                    setReviewState(nextReviewState);
                    updateDirtyState(
                      title,
                      body,
                      nextReviewState,
                      selectedConnectedAccountIds,
                      tiktokPhotoMusicMode,
                      next,
                      tiktokCommentsEnabled,
                      youtubePrivacyStatus,
                      youtubePlaylistId,
                      youtubePlaylistConnectedAccountId,
                    );
                  }}
                  value={tiktokPrivacyLevel}
                >
                  {tiktokAvailablePrivacyOptions.map((opt) => (
                    <option key={opt} value={opt}>
                      {formatTikTokPrivacyLabel(opt)}
                    </option>
                  ))}
                </select>
              )}
            </label>
          ) : null}
          {activePlatform === "tiktok" && !tiktokCommentDisabledByAccount ? (
            <label className="field">
              <span className="field__label">TikTok comments</span>
              <select
                className="field__input"
                name="tiktokCommentsEnabled"
                onChange={(event) => {
                  const next = event.target.value === "on";
                  const nextReviewState = getEditedReviewState(reviewState);
                  setTikTokCommentsEnabled(next);
                  setReviewState(nextReviewState);
                  updateDirtyState(
                    title,
                    body,
                    nextReviewState,
                    selectedConnectedAccountIds,
                    tiktokPhotoMusicMode,
                    tiktokPrivacyLevel,
                    next,
                    youtubePrivacyStatus,
                    youtubePlaylistId,
                    youtubePlaylistConnectedAccountId,
                  );
                }}
                value={tiktokCommentsEnabled ? "on" : "off"}
              >
                <option value="on">Allow comments</option>
                <option value="off">Disable comments</option>
              </select>
            </label>
          ) : null}
          {activePlatform === "youtube" ? (
            <label className="field">
              <span className="field__label">YouTube privacy</span>
              <select
                className="field__input"
                name="youtubePrivacyStatus"
                onChange={(event) => {
                  const nextPrivacyStatus =
                    event.target.value === "public"
                      ? "public"
                      : event.target.value === "unlisted"
                        ? "unlisted"
                        : "private";
                  const nextReviewState = getEditedReviewState(reviewState);
                  setYouTubePrivacyStatus(nextPrivacyStatus);
                  setReviewState(nextReviewState);
                  updateDirtyState(
                    title,
                    body,
                    nextReviewState,
                    selectedConnectedAccountIds,
                    tiktokPhotoMusicMode,
                    tiktokPrivacyLevel,
                    tiktokCommentsEnabled,
                    nextPrivacyStatus,
                    youtubePlaylistId,
                    youtubePlaylistConnectedAccountId,
                  );
                }}
                value={youtubePrivacyStatus}
              >
                <option value="private">Private — Only you can see this video</option>
                <option value="unlisted">Unlisted — Anyone with the link can watch, but it won&apos;t appear in search</option>
                <option value="public">Public — Visible to everyone on YouTube</option>
              </select>
            </label>
          ) : null}
          {activePlatform === "youtube" ? (
            <div className="field">
              <span className="field__label">YouTube playlist</span>
              {activeYouTubePlaylistAccountId == null ? (
                <span className="table__subcopy">
                  Select one YouTube channel below first.
                </span>
              ) : activeYouTubePlaylistLoadState?.error ? (
                <span className="table__subcopy">{activeYouTubePlaylistLoadState.error}</span>
              ) : (
                <>
                  <input
                    name="youtubePlaylistConnectedAccountId"
                    type="hidden"
                    value={youtubePlaylistConnectedAccountId ?? ""}
                  />
                  <select
                    className="field__input"
                    name="youtubePlaylistId"
                    onChange={(event) => {
                      const nextPlaylistId = event.target.value;
                      const nextPlaylistConnectedAccountId = nextPlaylistId
                        ? activeYouTubePlaylistAccountId
                        : null;
                      const nextReviewState = getEditedReviewState(reviewState);
                      setYouTubePlaylistId(nextPlaylistId);
                      setReviewState(nextReviewState);
                      setYouTubePlaylistConnectedAccountId(nextPlaylistConnectedAccountId);
                      updateDirtyState(
                        title,
                        body,
                        nextReviewState,
                        selectedConnectedAccountIds,
                        tiktokPhotoMusicMode,
                        tiktokPrivacyLevel,
                        tiktokCommentsEnabled,
                        youtubePrivacyStatus,
                        nextPlaylistId,
                        nextPlaylistConnectedAccountId,
                      );
                    }}
                    value={
                      youtubePlaylistConnectedAccountId === activeYouTubePlaylistAccountId
                        ? youtubePlaylistId
                        : ""
                    }
                  >
                    <option value="">No playlist</option>
                    {activeYouTubePlaylistLoadState?.options.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.title}
                      </option>
                    ))}
                  </select>
                  <span className="table__subcopy">
                    Video is added to the playlist after processing.
                  </span>
                </>
              )}
            </div>
          ) : null}
        </div>
        {reviewNotesPanel ? (
          <section className="content-workbench__section review-notes-panel">
            <p className="editor-section-title">Review notes</p>
            <PlatformEditorReviewContext.Provider value={{ reviewState, saveState }}>
              {reviewNotesPanel}
            </PlatformEditorReviewContext.Provider>
          </section>
        ) : null}
      </article>
      </div>

      <div data-channel-tab="schedule">
      <article className="product-surface platform-card platform-card--active">
        <section className="schedule-panel">
          <div className="schedule-panel__header">
            <p className="editor-section-title">Schedule post</p>
            <WorkspaceSchedulingIdentity
              accentToken={workspaceAccentToken}
              logoMediaAssetId={workspaceLogoMediaAssetId}
              name={workspaceName}
            />
          </div>
          <div className="field">
            <span className="field__label">Connected accounts</span>
            <div className="account-checklist">
              {availableAccounts.length > 0 ? (
                availableAccounts.map((account) => {
                  const inputId = `account-${activePlatform}-${account.id}`;
                  const compactHandle = getCompactAccountHandle(account);

                  return (
                    <label className="account-choice" htmlFor={inputId} key={account.id}>
                      <input
                        checked={selectedConnectedAccountIds.includes(account.id)}
                        id={inputId}
                        name="connectedAccountIds"
                        onChange={(event) => {
                          const nextConnectedAccountIds = event.target.checked
                            ? [...selectedConnectedAccountIds, account.id]
                            : selectedConnectedAccountIds.filter((id) => id !== account.id);
                          const nextReviewState = getEditedReviewState(reviewState);
                          const nextYouTubePlaylistAccountId =
                            activePlatform === "youtube" && nextConnectedAccountIds.length === 1
                              ? nextConnectedAccountIds[0] ?? null
                              : null;
                          const shouldKeepPlaylist =
                            nextYouTubePlaylistAccountId != null
                            && youtubePlaylistConnectedAccountId === nextYouTubePlaylistAccountId;
                          const nextYouTubePlaylistId = shouldKeepPlaylist ? youtubePlaylistId : "";
                          setSelectedConnectedAccountIds(nextConnectedAccountIds);
                          setReviewState(nextReviewState);
                          setYouTubePlaylistConnectedAccountId(
                            shouldKeepPlaylist ? youtubePlaylistConnectedAccountId : nextYouTubePlaylistAccountId,
                          );
                          setYouTubePlaylistId(nextYouTubePlaylistId);
                          updateDirtyState(
                            title,
                            body,
                            nextReviewState,
                            nextConnectedAccountIds,
                            tiktokPhotoMusicMode,
                            tiktokPrivacyLevel,
                            tiktokCommentsEnabled,
                            youtubePrivacyStatus,
                            nextYouTubePlaylistId,
                            shouldKeepPlaylist ? youtubePlaylistConnectedAccountId : nextYouTubePlaylistAccountId,
                          );
                        }}
                        type="checkbox"
                        value={account.id}
                      />
                      <span aria-hidden="true" className="account-choice__indicator">
                        <CheckIcon />
                      </span>
                      <span aria-hidden="true" className="account-choice__avatar">
                        {getCompactAccountAvatar(account)}
                      </span>
                      <span className="account-choice__body">
                        <span className="account-choice__label">{compactHandle}</span>
                      </span>
                    </label>
                  );
                })
              ) : (
                <p className="table__subcopy">
                  {unavailableAccountCount > 0
                    ? `${unavailableAccountCount} account${unavailableAccountCount === 1 ? " needs" : "s need"} reconnecting.`
                    : `No ${activePlatformLabel} accounts connected.`}
                </p>
              )}
            </div>
            {unavailableAccountCount > 0 && availableAccounts.length === 0 ? (
              <p className="table__subcopy">
                Some accounts need reconnecting.
              </p>
            ) : null}
            {schedulingAccountGuidance ? (
              <p className="table__subcopy">{schedulingAccountGuidance}</p>
            ) : null}
          </div>
          <div className="schedule-fields">
            <ScheduleDatePopover
              label="Publish date"
              onChange={setPlatformScheduleDate}
              placeholder="Choose a date"
              value={platformScheduleDate}
            />
            <ScheduleTimePicker
              label="Publish time"
              onChange={setPlatformScheduleTime}
              value={platformScheduleTime}
            />
            <input name="variantPublishDate" type="hidden" value={platformScheduleDate} />
            <input name="variantPublishTime" type="hidden" value={platformScheduleTime} />
            <input name="variantPublishTimezone" type="hidden" value={workspaceTimezone} />
            <p className="table__subcopy">Workspace time · {getShortTimezoneLabel(workspaceTimezone, new Date())} ({workspaceTimezone})</p>
          </div>
          {showScheduleError ? (
            <p className="form-feedback form-feedback--error">{scheduleErrorMessage}</p>
          ) : null}
          <button
            className="button"
            disabled={
              availableAccounts.length === 0
              || (requireReviewApproval && reviewState !== "approved")
            }
            formAction={scheduleVariantPublication}
            type="submit"
          >
            {requireReviewApproval && reviewState !== "approved"
              ? "Approve before scheduling"
              : "Schedule post"}
          </button>
        </section>

        <section className="schedule-all-panel schedule-all-panel--compact" ref={bulkScheduleRef}>
          <button
            aria-expanded={bulkScheduleOpen}
            className="schedule-all-panel__toggle"
            onClick={() => setBulkScheduleOpen((current) => !current)}
            type="button"
          >
            <span className="schedule-all-panel__summary">
              <span className="schedule-all-panel__summary-copy">
                <span className="schedule-all-panel__summary-title">Bulk schedule</span>
                <span className="schedule-all-panel__summary-meta">
                  {scheduleAllEligiblePlatformCount === 0
                    ? "Connect accounts and fix issues to unlock."
                    : scheduleAllEligiblePlatformCount === scheduleAllRows.length
                      ? "Every channel is set to go."
                      : `${readyPlatformNames} ${readyRows.length === 1 ? "is" : "are"} ready to schedule.`}
                </span>
              </span>
              <span className="schedule-all-panel__summary-side">
                <span
                  className="schedule-all-panel__ready-count"
                  data-tone={
                    scheduleAllEligiblePlatformCount === 0
                      ? "blocked"
                      : scheduleAllEligiblePlatformCount === scheduleAllRows.length
                        ? "all-ready"
                        : "partial"
                  }
                >
                  {scheduleAllEligiblePlatformCount === scheduleAllRows.length
                    ? `All ${scheduleAllRows.length} ready`
                    : `${scheduleAllEligiblePlatformCount} of ${scheduleAllRows.length} ready`}
                </span>
                <span
                  aria-hidden="true"
                  className={`schedule-all-panel__chevron ${
                    bulkScheduleOpen ? "schedule-all-panel__chevron--open" : ""
                  }`}
                >
                  <svg fill="none" height="18" viewBox="0 0 20 20" width="18">
                    <path
                      d="M5 7.5L10 12.5L15 7.5"
                      stroke="currentColor"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="1.75"
                    />
                  </svg>
                </span>
              </span>
            </span>
          </button>
          <div
            aria-hidden={!bulkScheduleOpen}
            className={`schedule-all-panel__content ${
              bulkScheduleOpen ? "schedule-all-panel__content--open" : ""
            }`}
          >
            <div className="schedule-all-panel__body">
            {readyRows.length > 0 ? (
              <div className="schedule-all-group">
                <p className="schedule-all-group__label">Ready to schedule</p>
                <div className="schedule-all-list">
                  {readyRows.map((row) => (
                    <label className="schedule-all-choice" htmlFor={`include-${row.platform}`} key={row.platform}>
                      <input
                        checked={scheduleAllIncludedPlatforms.has(row.platform)}
                        id={`include-${row.platform}`}
                        name="includedPlatforms"
                        onChange={(event) => {
                          setScheduleAllOverrides((currentOverrides) =>
                            normalizeScheduleAllOverrides(scheduleAllRows, {
                              ...currentOverrides,
                              [row.platform]: event.target.checked,
                            }),
                          );
                        }}
                        type="checkbox"
                        value={row.platform}
                      />
                      <span aria-hidden="true" className="schedule-all-choice__indicator">
                        <CheckIcon />
                      </span>
                      <span className="schedule-all-choice__body">
                        <span className="schedule-all-choice__top">
                          <span className="schedule-all-choice__heading">
                            <span aria-hidden="true" className="schedule-all-choice__logo">
                              <PlatformLogo platform={row.platform} />
                            </span>
                            <span className="schedule-all-choice__label">{row.label}</span>
                          </span>
                          <span className={getScheduleBadgeClassName(row.badgeTone)}>{row.badgeLabel}</span>
                        </span>
                        <span className="schedule-all-choice__meta">{row.summary}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            ) : (
              <div className="schedule-all-empty">
                <p className="schedule-all-empty__text">
                  No channels are ready yet. Connect accounts and fix content issues above.
                </p>
              </div>
            )}

            {blockedRows.length > 0 ? (
              <div className="schedule-all-group schedule-all-group--blocked">
                <button
                  className="schedule-all-group__toggle"
                  onClick={() => setBlockedDetailOpen((v) => !v)}
                  type="button"
                >
                  <span className="schedule-all-group__label schedule-all-group__label--muted">
                    {blockedRows.length} channel{blockedRows.length === 1 ? "" : "s"} blocked
                  </span>
                  <span
                    aria-hidden="true"
                    className={`schedule-all-group__chevron ${blockedDetailOpen ? "schedule-all-group__chevron--open" : ""}`}
                  >
                    <svg fill="none" height="14" viewBox="0 0 20 20" width="14">
                      <path
                        d="M5 7.5L10 12.5L15 7.5"
                        stroke="currentColor"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth="1.75"
                      />
                    </svg>
                  </span>
                </button>
                {blockedDetailOpen ? (
                  <div className="schedule-all-blocked-detail">
                    {blockedByReason.map(({ reason, platforms }) => (
                      <div className="schedule-all-blocked-reason" key={reason}>
                        <span className="schedule-all-blocked-reason__text">{reason}</span>
                        <span className="schedule-all-blocked-reason__platforms">
                          {platforms.map((p) => (
                            <span
                              className="schedule-all-blocked-reason__icon"
                              key={p.platform}
                              title={p.label}
                            >
                              <PlatformLogo platform={p.platform} />
                            </span>
                          ))}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
            <div className="schedule-all-footer">
              <div
                className={`schedule-fields ${
                  bulkDatePopoverOpen ? "schedule-fields--calendar-open" : ""
                }`.trim()}
              >
                <div className="schedule-field">
                  <ScheduleDatePopover
                    label="Publish date"
                    onChange={setScheduleAllDate}
                    onOpenChange={setBulkDatePopoverOpen}
                    placeholder="Choose a date"
                    value={scheduleAllDate}
                  />
                </div>
                <div className="schedule-field">
                  <ScheduleTimePicker
                    label="Publish time"
                    onChange={setScheduleAllTime}
                    value={scheduleAllTime}
                  />
                </div>
                <input name="scheduleAllPublishDate" type="hidden" value={scheduleAllDate} />
                <input name="scheduleAllPublishTime" type="hidden" value={scheduleAllTime} />
                <input name="scheduleAllPublishTimezone" type="hidden" value={workspaceTimezone} />
                <p className="table__subcopy">Workspace time · {getShortTimezoneLabel(workspaceTimezone, new Date())} ({workspaceTimezone})</p>
              </div>
              <p className="schedule-all-footer__note">
                Duplicate schedules are skipped automatically.
              </p>
              <button
                className="button schedule-all-footer__submit"
                disabled={scheduleAllIncludedPlatforms.size === 0}
                formAction={scheduleAllAction}
                type="submit"
              >
                {scheduleAllIncludedPlatforms.size === 0
                  ? "Schedule"
                  : `Schedule ${scheduleAllIncludedPlatforms.size} channel${scheduleAllIncludedPlatforms.size === 1 ? "" : "s"}`}
              </button>
            </div>
            {showScheduleAllError ? (
              <p className="form-feedback form-feedback--error">{scheduleAllErrorMessage}</p>
            ) : null}
            </div>
          </div>
        </section>
      </article>
      </div>
    </form>
      <div data-channel-tab="media">
        {mediaPanel ?? (
          <div className="tab-empty-state">
            <svg className="tab-empty-state__icon" fill="none" viewBox="0 0 24 24">
              <path
                d="M7.5 16.5L10.5 13.5L13 16L16.5 12.5L19.5 15.5M8 20H16C18.21 20 20 18.21 20 16V8C20 5.79 18.21 4 16 4H8C5.79 4 4 5.79 4 8V16C4 18.21 5.79 20 8 20Z"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.5"
              />
            </svg>
            <p className="tab-empty-state__title">No media yet</p>
            <p className="tab-empty-state__copy">Upload media in the left column to get started.</p>
          </div>
        )}
      </div>
      <div data-channel-tab="history">
        {historyPanel ?? (
          <div className="tab-empty-state">
            <svg className="tab-empty-state__icon" fill="none" viewBox="0 0 24 24">
              <path
                d="M12 8V12L15 15M21 12C21 16.97 16.97 21 12 21C7.03 21 3 16.97 3 12C3 7.03 7.03 3 12 3C16.97 3 21 7.03 21 12Z"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.5"
              />
            </svg>
            <p className="tab-empty-state__title">No publications yet</p>
            <p className="tab-empty-state__copy">Schedule a post to see it here.</p>
          </div>
        )}
      </div>
    </div>
  );
}
