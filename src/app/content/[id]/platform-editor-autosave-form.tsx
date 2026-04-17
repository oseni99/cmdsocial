"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  autosaveVariant,
  cloneVariantIntoPlatform,
  scheduleAllPublications,
  scheduleVariantPublication,
  upsertVariant,
} from "./actions";

type EditorPlatform = "x" | "linkedin" | "instagram" | "facebook" | "threads" | "tiktok";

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
  initialBody: string;
  initialTikTokPhotoMusicMode: "recommended" | "none";
  availableAccounts: AvailableAccount[];
  cloneSourceOptions: CloneSourceOption[];
  initialSelectedConnectedAccountIds: number[];
  platformOptions: PlatformOption[];
  scheduleAllRows: ScheduleAllRow[];
  scheduleAllEligiblePlatformCount: number;
  scheduleAllEligiblePublicationCount: number;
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

function buildSnapshot(
  body: string,
  connectedAccountIds: number[],
  tiktokPhotoMusicMode: TikTokPhotoMusicMode,
) {
  return JSON.stringify({
    body,
    connectedAccountIds: [...connectedAccountIds].sort((left, right) => left - right),
    tiktokPhotoMusicMode,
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
  initialBody,
  initialTikTokPhotoMusicMode,
  availableAccounts,
  cloneSourceOptions,
  initialSelectedConnectedAccountIds,
  platformOptions,
  scheduleAllRows,
  scheduleAllEligiblePlatformCount,
  scheduleAllEligiblePublicationCount,
  showVariantError,
  variantErrorMessage,
  showScheduleError,
  scheduleErrorMessage,
  showScheduleAllError,
  scheduleAllErrorMessage,
}: PlatformEditorAutosaveFormProps) {
  const [body, setBody] = useState(initialBody);
  const [variantId, setVariantId] = useState<number | null>(activeVariantId);
  const [selectedConnectedAccountIds, setSelectedConnectedAccountIds] = useState(
    initialSelectedConnectedAccountIds,
  );
  const [tiktokPhotoMusicMode, setTikTokPhotoMusicMode] = useState<TikTokPhotoMusicMode>(
    initialTikTokPhotoMusicMode,
  );
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [autosaveMessage, setAutosaveMessage] = useState("Version saved");
  const latestRequestIdRef = useRef(0);
  const lastSavedSnapshotRef = useRef(
    buildSnapshot(initialBody, initialSelectedConnectedAccountIds, initialTikTokPhotoMusicMode),
  );
  const scheduleAllStorageKey = buildScheduleAllOverridesStorageKey(contentItemId);
  const [scheduleAllOverrides, setScheduleAllOverrides] = useState<ScheduleAllOverrides>(() =>
    readScheduleAllOverrides(scheduleAllStorageKey, scheduleAllRows),
  );

  const currentSnapshot = useMemo(
    () => buildSnapshot(body, selectedConnectedAccountIds, tiktokPhotoMusicMode),
    [body, selectedConnectedAccountIds, tiktokPhotoMusicMode],
  );
  const scheduleAllIncludedPlatforms = useMemo(
    () => new Set(resolveScheduleAllIncludedPlatforms(scheduleAllRows, scheduleAllOverrides)),
    [scheduleAllOverrides, scheduleAllRows],
  );

  function updateDirtyState(
    nextBody: string,
    nextConnectedAccountIds: number[],
    nextTikTokPhotoMusicMode: TikTokPhotoMusicMode,
  ) {
    if (
      buildSnapshot(nextBody, nextConnectedAccountIds, nextTikTokPhotoMusicMode)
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
        body,
        preferredConnectedAccountIds: selectedConnectedAccountIds,
        tiktokPhotoMusicMode,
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
          setAutosaveMessage("Autosave paused. Use Save version to try again.");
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
    variantId,
  ]);

  return (
    <form className="platform-editor-stack">
      <input name="contentItemId" type="hidden" value={contentItemId} />
      <input name="platform" type="hidden" value={activePlatform} />
      <input name="status" type="hidden" value="ready" />
      {variantId ? <input name="variantId" type="hidden" value={variantId} /> : null}
      <div className="attempt-panel schedule-all-panel">
        <div className="schedule-all-header">
          <div>
            <p className="attempt-panel__title">Bulk schedule</p>
            <p className="table__subcopy">
              Pick the platforms to include, choose one time, and let the app fan out the
              publications for you.
            </p>
          </div>
          <div className="schedule-all-stats">
            <span className="pill pill--muted">Ready {scheduleAllEligiblePlatformCount}</span>
            <span className="pill pill--muted">Publishing {scheduleAllEligiblePublicationCount}</span>
            <span className="pill pill--muted">Same time</span>
          </div>
        </div>
        <p className="schedule-all-helper">
          The active platform uses the editor state below. Other platforms use their saved custom
          versions when they exist, or auto-create from the base content when validation passes
          and the account choice is clear.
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
          <label className="field">
            <span className="field__label">Publish time</span>
            <input className="field__input" name="scheduledFor" type="datetime-local" />
          </label>
          <div className="schedule-all-actions">
            <p className="table__subcopy">Exact duplicates for the same time are ignored.</p>
            <button className="button" formAction={scheduleAllPublications} type="submit">
              Schedule all
            </button>
          </div>
        </div>
        {showScheduleAllError ? (
          <p className="form-feedback form-feedback--error">{scheduleAllErrorMessage}</p>
        ) : null}
      </div>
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

      <article className="card platform-card platform-card--active">
        <div className="platform-card__header">
          <div>
            <p className="section__eyebrow">{activePlatformLabel}</p>
            <h3 className="card__title">{activePlatformLabel} version</h3>
          </div>
        </div>
        <div className="compact-form form-stack">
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
          <label className="field">
            <span className="field__label">{activePlatformLabel} version</span>
            <textarea
              className="field__textarea"
              name="body"
              onChange={(event) => {
                const nextBody = event.target.value;
                setBody(nextBody);
                updateDirtyState(nextBody, selectedConnectedAccountIds, tiktokPhotoMusicMode);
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
                  updateDirtyState(body, selectedConnectedAccountIds, nextMode);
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
          <button className="button--ghost" formAction={upsertVariant} type="submit">
            Save version
          </button>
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
                          setSelectedConnectedAccountIds(nextConnectedAccountIds);
                          updateDirtyState(body, nextConnectedAccountIds, tiktokPhotoMusicMode);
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
          <label className="field">
            <span className="field__label">Publish time</span>
            <input className="field__input" name="scheduledFor" type="datetime-local" />
          </label>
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
