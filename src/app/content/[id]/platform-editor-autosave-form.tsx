"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import type { YouTubePlaylistOption } from "@/lib/connections/youtube-api";
import type { YouTubePrivacyStatus } from "@/lib/content/variant-settings";

import {
  autosaveVariant,
  cloneVariantIntoPlatform,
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

type CloneSourceOption = {
  platform: EditorPlatform;
  label: string;
};

type AvailableAccount = {
  id: number;
  accountLabel: string;
  platformHandle: string | null;
};

type PlatformEditorAutosaveFormProps = {
  contentItemId: number;
  activePlatform: EditorPlatform;
  activePlatformLabel: string;
  activeVariantId: number | null;
  initialTitle: string;
  initialBody: string;
  initialTikTokPhotoMusicMode: "recommended" | "none";
  initialYouTubePrivacyStatus: YouTubePrivacyStatus;
  initialYouTubePlaylistId: string;
  initialYouTubePlaylistConnectedAccountId: number | null;
  availableAccounts: AvailableAccount[];
  cloneSourceOptions: CloneSourceOption[];
  initialSelectedConnectedAccountIds: number[];
  platformOptions: PlatformOption[];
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
};

type SaveState = "saved" | "unsaved" | "saving" | "error";
type ScheduleAllOverrides = Partial<Record<EditorPlatform, boolean>>;
type TikTokPhotoMusicMode = "recommended" | "none";

const AUTOSAVE_DELAY_MS = 900;
const SCHEDULE_DATE_RANGE_MONTHS = 12;

type ScheduleSelectOption = {
  value: string;
  label: string;
};

type SchedulePopoverSelectProps = {
  label: string;
  placeholder: string;
  value: string;
  options: ScheduleSelectOption[];
  onChange: (value: string) => void;
};

type ScheduleDatePopoverProps = {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
};

function buildScheduledForValue(date: string, time: string) {
  const normalizedDate = date.trim();
  const normalizedTime = time.trim();

  if (!normalizedDate || !normalizedTime) {
    return "";
  }

  return `${normalizedDate}T${normalizedTime}`;
}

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
    if (selectedDate) {
      setViewMonth(selectedDate);
    }
  }, [selectedDate]);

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
          {open ? "▴" : "▾"}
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

function buildScheduleTimeOptions() {
  const options: ScheduleSelectOption[] = [];

  for (let hour = 0; hour < 24; hour += 1) {
    for (let minute = 0; minute < 60; minute += 15) {
      const value = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
      const label = new Intl.DateTimeFormat("en-US", {
        hour: "numeric",
        minute: "2-digit",
      }).format(new Date(`2026-01-01T${value}:00`));

      options.push({ value, label });
    }
  }

  return options;
}

function SchedulePopoverSelect({
  label,
  placeholder,
  value,
  options,
  onChange,
}: SchedulePopoverSelectProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const selectedOption = options.find((option) => option.value === value) ?? null;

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
        <span>{selectedOption?.label ?? placeholder}</span>
        <span aria-hidden="true" className="schedule-popover__chevron">
          {open ? "▴" : "▾"}
        </span>
      </button>
      {open ? (
        <div className="schedule-popover__menu" role="listbox">
          {options.map((option) => (
            <button
              aria-selected={option.value === value}
              className={`schedule-popover__option ${
                option.value === value ? "schedule-popover__option--active" : ""
              }`}
              key={option.value}
              onClick={() => {
                onChange(option.value);
                setOpen(false);
              }}
              role="option"
              type="button"
            >
              {option.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function buildSnapshot(
  title: string,
  body: string,
  connectedAccountIds: number[],
  tiktokPhotoMusicMode: TikTokPhotoMusicMode,
  youtubePrivacyStatus: YouTubePrivacyStatus,
  youtubePlaylistId: string,
  youtubePlaylistConnectedAccountId: number | null,
) {
  return JSON.stringify({
    title,
    body,
    connectedAccountIds: [...connectedAccountIds].sort((left, right) => left - right),
    tiktokPhotoMusicMode,
    youtubePrivacyStatus,
    youtubePlaylistId,
    youtubePlaylistConnectedAccountId,
  });
}

function buildPlatformPath(contentItemId: number, platform: EditorPlatform) {
  return `/content/${contentItemId}?platform=${platform}`;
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
  activePlatform,
  activePlatformLabel,
  activeVariantId,
  initialTitle,
  initialBody,
  initialTikTokPhotoMusicMode,
  initialYouTubePrivacyStatus,
  initialYouTubePlaylistId,
  initialYouTubePlaylistConnectedAccountId,
  availableAccounts,
  cloneSourceOptions,
  initialSelectedConnectedAccountIds,
  platformOptions,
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
}: PlatformEditorAutosaveFormProps) {
  const [title, setTitle] = useState(initialTitle);
  const [body, setBody] = useState(initialBody);
  const [variantId, setVariantId] = useState<number | null>(activeVariantId);
  const [selectedConnectedAccountIds, setSelectedConnectedAccountIds] = useState(
    initialSelectedConnectedAccountIds,
  );
  const [tiktokPhotoMusicMode, setTikTokPhotoMusicMode] = useState<TikTokPhotoMusicMode>(
    initialTikTokPhotoMusicMode,
  );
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
      initialSelectedConnectedAccountIds,
      initialTikTokPhotoMusicMode,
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

  const currentSnapshot = useMemo(
    () =>
      buildSnapshot(
        title,
        body,
        selectedConnectedAccountIds,
        tiktokPhotoMusicMode,
        youtubePrivacyStatus,
        youtubePlaylistId,
        youtubePlaylistConnectedAccountId,
      ),
    [
      body,
      selectedConnectedAccountIds,
      tiktokPhotoMusicMode,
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
  const scheduleAllScheduledFor = useMemo(
    () => buildScheduledForValue(scheduleAllDate, scheduleAllTime),
    [scheduleAllDate, scheduleAllTime],
  );
  const platformScheduledFor = useMemo(
    () => buildScheduledForValue(platformScheduleDate, platformScheduleTime),
    [platformScheduleDate, platformScheduleTime],
  );
  const scheduleTimeOptions = useMemo(() => buildScheduleTimeOptions(), []);

  function updateDirtyState(
    nextTitle: string,
    nextBody: string,
    nextConnectedAccountIds: number[],
    nextTikTokPhotoMusicMode: TikTokPhotoMusicMode,
    nextYouTubePrivacyStatus: YouTubePrivacyStatus,
    nextYouTubePlaylistId: string,
    nextYouTubePlaylistConnectedAccountId: number | null,
  ) {
    if (
      buildSnapshot(
        nextTitle,
        nextBody,
        nextConnectedAccountIds,
        nextTikTokPhotoMusicMode,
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
    if (showScheduleAllError) {
      setBulkScheduleOpen(true);
    }
  }, [showScheduleAllError]);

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
        preferredConnectedAccountIds: selectedConnectedAccountIds,
        tiktokPhotoMusicMode,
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
    selectedConnectedAccountIds,
    tiktokPhotoMusicMode,
    title,
    variantId,
    youtubePlaylistConnectedAccountId,
    youtubePlaylistId,
    youtubePrivacyStatus,
  ]);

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
    <form action={upsertVariant} className="platform-editor-stack" id="platform-editor-form">
      <input name="contentItemId" type="hidden" value={contentItemId} />
      <input name="platform" type="hidden" value={activePlatform} />
      <input name="status" type="hidden" value="ready" />
      {variantId ? <input name="variantId" type="hidden" value={variantId} /> : null}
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
            {platform.label}
          </Link>
        ))}
      </div>

      <section className="schedule-all-panel schedule-all-panel--compact">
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
                Pick one time and fan this post out across the channels that are ready.
              </span>
            </span>
            <span className="schedule-all-panel__summary-side">
              <span className="schedule-all-stats">
                <span className="pill pill--muted">Ready {scheduleAllEligiblePlatformCount}</span>
                <span className="pill pill--muted">Posts {scheduleAllEligiblePublicationCount}</span>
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
          <p className="schedule-all-helper">
            {activePlatformLabel} uses the live editor state below. Other channels use their saved
            versions when they exist, or the main post when validation and account choices are clear.
          </p>
          <div className="schedule-all-list">
            {scheduleAllRows.map((row) => (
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
                <span className="schedule-all-choice__body">
                  <span className="schedule-all-choice__top">
                    <span className="schedule-all-choice__label">{row.label}</span>
                    <span
                      className={`schedule-all-choice__badge schedule-all-choice__badge--${row.badgeTone}`}
                    >
                      {row.badgeLabel}
                    </span>
                  </span>
                  <span className="schedule-all-choice__meta">{row.summary}</span>
                  <span className="schedule-all-choice__meta">
                    Preflight: {row.preflightStatus === "pass" ? "Pass" : "Needs fixes"}
                  </span>
                  <span className="schedule-all-preflight">
                    {row.preflightChecks.map((check) => (
                      <span
                        className={`schedule-all-preflight__item ${
                          check.passed
                            ? "schedule-all-preflight__item--pass"
                            : "schedule-all-preflight__item--fail"
                        }`}
                        key={`${row.platform}-${check.label}`}
                      >
                        <span className="schedule-all-preflight__label">
                          {check.passed ? "OK" : "Fix"} {check.label}
                        </span>
                        <span className="schedule-all-preflight__detail">{check.detail}</span>
                      </span>
                    ))}
                  </span>
                </span>
              </label>
            ))}
          </div>
          <div className="schedule-all-footer">
            <div className="schedule-fields">
              <ScheduleDatePopover
                label="Publish date"
                onChange={setScheduleAllDate}
                placeholder="Choose a date"
                value={scheduleAllDate}
              />
              <SchedulePopoverSelect
                label="Publish time"
                onChange={setScheduleAllTime}
                options={scheduleTimeOptions}
                placeholder="Choose a time"
                value={scheduleAllTime}
              />
              <input name="scheduleAllScheduledFor" type="hidden" value={scheduleAllScheduledFor} />
            </div>
            <div className="schedule-all-actions">
              <p className="table__subcopy">
                Exact duplicates are ignored. Use the sticky action bar to schedule the ready channels.
              </p>
            </div>
          </div>
          {showScheduleAllError ? (
            <p className="form-feedback form-feedback--error">{scheduleAllErrorMessage}</p>
          ) : null}
          </div>
        </div>
      </section>

      <article className="product-surface platform-card platform-card--active">
        <div className="platform-card__header">
          <div className="section-header__copy">
            <p className="section-header__eyebrow">{activePlatformLabel}</p>
            <h3 className="section-header__title platform-card__title">{activePlatformLabel} version</h3>
          </div>
        </div>
        <div className="compact-form form-stack platform-card__body">
          {cloneSourceOptions.length > 0 ? (
            <div className="attempt-panel">
              <p className="attempt-panel__title">Start from another version</p>
              <label className="field">
                <span className="field__label">Saved source version</span>
                <select
                  className="field__input"
                  defaultValue={cloneSourceOptions[0].platform}
                  name="sourcePlatform"
                >
                  {cloneSourceOptions.map((option) => (
                    <option key={option.platform} value={option.platform}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <p className="table__subcopy">
                Copies the saved text only into {activePlatformLabel} and saves the destination as
                draft. Remembered {activePlatformLabel} accounts stay as they are.
              </p>
              <button className="button--ghost" formAction={cloneVariantIntoPlatform} type="submit">
                Clone into {activePlatformLabel}
              </button>
            </div>
          ) : null}
          {activePlatform === "youtube" ? (
            <label className="field">
              <span className="field__label">YouTube title</span>
              <input
                className="field__input"
                name="title"
                onChange={(event) => {
                  const nextTitle = event.target.value;
                  setTitle(nextTitle);
                  updateDirtyState(
                    nextTitle,
                    body,
                    selectedConnectedAccountIds,
                    tiktokPhotoMusicMode,
                    youtubePrivacyStatus,
                    youtubePlaylistId,
                    youtubePlaylistConnectedAccountId,
                  );
                }}
                type="text"
                value={title}
              />
              <span className="table__subcopy">
                Leave this blank only if you want YouTube to fall back to the content title or
                description.
              </span>
            </label>
          ) : null}
          <label className="field">
            <span className="field__label">
              {activePlatform === "youtube" ? "YouTube description" : `${activePlatformLabel} version`}
            </span>
            <textarea
              className="field__textarea"
              name="body"
              onChange={(event) => {
                const nextBody = event.target.value;
                setBody(nextBody);
                updateDirtyState(
                  title,
                  nextBody,
                  selectedConnectedAccountIds,
                  tiktokPhotoMusicMode,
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
                  setTikTokPhotoMusicMode(nextMode);
                  updateDirtyState(
                    title,
                    body,
                    selectedConnectedAccountIds,
                    nextMode,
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
                Applies to TikTok photo posts only. Video direct posts still use the audio in the
                uploaded file.
              </span>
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
                  setYouTubePrivacyStatus(nextPrivacyStatus);
                  updateDirtyState(
                    title,
                    body,
                    selectedConnectedAccountIds,
                    tiktokPhotoMusicMode,
                    nextPrivacyStatus,
                    youtubePlaylistId,
                    youtubePlaylistConnectedAccountId,
                  );
                }}
                value={youtubePrivacyStatus}
              >
                <option value="private">Private</option>
                <option value="unlisted">Unlisted</option>
                <option value="public">Public</option>
              </select>
              <span className="table__subcopy">
                Use private as the safe default while the Google project is still in testing or
                unverified review states.
              </span>
            </label>
          ) : null}
          {activePlatform === "youtube" ? (
            <div className="field">
              <span className="field__label">YouTube playlist</span>
              {activeYouTubePlaylistAccountId == null ? (
                <span className="table__subcopy">
                  Select exactly one YouTube channel below before choosing a playlist for this
                  upload.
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
                      setYouTubePlaylistId(nextPlaylistId);
                      setYouTubePlaylistConnectedAccountId(nextPlaylistConnectedAccountId);
                      updateDirtyState(
                        title,
                        body,
                        selectedConnectedAccountIds,
                        tiktokPhotoMusicMode,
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
                    The uploaded video will be added after processing succeeds on the selected
                    channel.
                  </span>
                </>
              )}
            </div>
          ) : null}
        </div>

        <div className="attempt-panel schedule-panel">
          <p className="attempt-panel__title">Schedule post</p>
          <div className="field">
            <span className="field__label">Connected accounts</span>
            <div className="account-checklist">
              {availableAccounts.length > 0 ? (
                availableAccounts.map((account) => {
                  const inputId = `account-${activePlatform}-${account.id}`;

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
                          const nextYouTubePlaylistAccountId =
                            activePlatform === "youtube" && nextConnectedAccountIds.length === 1
                              ? nextConnectedAccountIds[0] ?? null
                              : null;
                          const shouldKeepPlaylist =
                            nextYouTubePlaylistAccountId != null
                            && youtubePlaylistConnectedAccountId === nextYouTubePlaylistAccountId;
                          const nextYouTubePlaylistId = shouldKeepPlaylist ? youtubePlaylistId : "";
                          setSelectedConnectedAccountIds(nextConnectedAccountIds);
                          setYouTubePlaylistConnectedAccountId(
                            shouldKeepPlaylist ? youtubePlaylistConnectedAccountId : nextYouTubePlaylistAccountId,
                          );
                          setYouTubePlaylistId(nextYouTubePlaylistId);
                          updateDirtyState(
                            title,
                            body,
                            nextConnectedAccountIds,
                            tiktokPhotoMusicMode,
                            youtubePrivacyStatus,
                            nextYouTubePlaylistId,
                            shouldKeepPlaylist ? youtubePlaylistConnectedAccountId : nextYouTubePlaylistAccountId,
                          );
                        }}
                        type="checkbox"
                        value={account.id}
                      />
                      <span className="account-choice__body">
                        <span className="account-choice__label">{account.accountLabel}</span>
                        {account.platformHandle ? (
                          <span className="account-choice__meta">{account.platformHandle}</span>
                        ) : null}
                      </span>
                    </label>
                  );
                })
              ) : (
                <p className="table__subcopy">
                  Add a connected {activePlatformLabel} account before scheduling from this panel.
                </p>
              )}
            </div>
            {availableAccounts.length > 0 ? (
              <p className="table__subcopy">
                Checked accounts stay remembered for this {activePlatformLabel} version.
              </p>
            ) : null}
          </div>
          <div className="schedule-fields">
            <ScheduleDatePopover
              label="Publish date"
              onChange={setPlatformScheduleDate}
              placeholder="Choose a date"
              value={platformScheduleDate}
            />
            <SchedulePopoverSelect
              label="Publish time"
              onChange={setPlatformScheduleTime}
              options={scheduleTimeOptions}
              placeholder="Choose a time"
              value={platformScheduleTime}
            />
            <input name="variantScheduledFor" type="hidden" value={platformScheduledFor} />
          </div>
          {showScheduleError ? (
            <p className="form-feedback form-feedback--error">{scheduleErrorMessage}</p>
          ) : null}
          <button
            className="button"
            disabled={availableAccounts.length === 0}
            formAction={scheduleVariantPublication}
            type="submit"
          >
            Schedule post
          </button>
        </div>
      </article>
    </form>
  );
}
