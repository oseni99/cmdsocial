"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";

import {
  type WorkspaceAccentToken,
  getWorkspaceAccentTheme,
  getWorkspaceInitials,
} from "@/lib/workspaces/settings";
import { getScheduledTimeLabels } from "@/lib/scheduling/timezone";

function getBulkBarWorkspaceIdentityStyle(accentToken: WorkspaceAccentToken) {
  const theme = getWorkspaceAccentTheme(accentToken);
  return {
    "--workspace-accent-badge-background": theme.badgeBackground,
    "--workspace-accent-badge-border": theme.badgeBorder,
    "--workspace-accent-badge-foreground": theme.badgeForeground,
    "--workspace-accent-surface-background": theme.surfaceBackground,
    "--workspace-accent-surface-border": theme.surfaceBorder,
  } as CSSProperties;
}

type PublishingPlatform =
  | "linkedin"
  | "x"
  | "instagram"
  | "facebook"
  | "threads"
  | "tiktok"
  | "youtube";

type PublishingHistoryStatus =
  | "scheduled"
  | "publishing"
  | "published"
  | "failed"
  | "reconnect_needed"
  | "canceled";

type PublishingHistoryTab =
  | "all"
  | "scheduled"
  | "sending"
  | "published"
  | "failed"
  | "paused";

type PublishingHistorySort = "recent" | "oldest";

type PublishingHistoryRow = {
  id: string;
  publicationIds: number[];
  title: string;
  snippet: string | null;
  statusDetail: string | null;
  status: PublishingHistoryStatus;
  timeIso: string;
  scheduledTimezone: string;
  owner: string;
  platforms: PublishingPlatform[];
  openHref: string;
  secondaryHref: string | null;
  secondaryLabel: string | null;
};

type PublishingTabDefinition = {
  id: PublishingHistoryTab;
  label: string;
  count: number;
};

function buildHistoryUrl(params: {
  status?: PublishingHistoryTab;
  q?: string;
  sort?: PublishingHistorySort;
  page?: number;
}) {
  const searchParams = new URLSearchParams();

  if (params.status && params.status !== "all") {
    searchParams.set("status", params.status);
  }

  const q = params.q?.trim();

  if (q) {
    searchParams.set("q", q);
  }

  if (params.sort && params.sort !== "recent") {
    searchParams.set("sort", params.sort);
  }

  if (params.page && params.page > 1) {
    searchParams.set("page", String(params.page));
  }

  const query = searchParams.toString();
  return query ? `/publishing?${query}` : "/publishing";
}

function getStatusLabel(status: PublishingHistoryStatus) {
  switch (status) {
    case "scheduled":
      return "Scheduled";
    case "publishing":
      return "Sending";
    case "published":
      return "Published";
    case "failed":
      return "Failed";
    case "reconnect_needed":
      return "Reconnect";
    case "canceled":
      return "Paused";
  }
}

function getShortTimezoneLabel(timezone: string, date: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    timeZoneName: "short",
  }).formatToParts(date);

  return parts.find((part) => part.type === "timeZoneName")?.value ?? timezone;
}

function getLongTimezoneLabel(timezone: string, date: Date) {
  const parts = timezone.split("/");
  const city = parts[parts.length - 1]?.replace(/_/g, " ") ?? timezone;
  const offset = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    timeZoneName: "shortOffset",
  })
    .formatToParts(date)
    .find((part) => part.type === "timeZoneName")
    ?.value;

  return [offset, city].filter(Boolean).join(" ");
}

function PlatformIcon({ platform }: { platform: PublishingPlatform }) {
  switch (platform) {
    case "x":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <path
            d="M14.98 3.2H17.48L12.01 9.45L18.44 18H13.66L9.72 12.82L5.15 18H2.64L8.5 11.33L2.34 3.2H7.25L10.82 7.95L14.98 3.2Z"
            fill="currentColor"
          />
        </svg>
      );
    case "linkedin":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <rect fill="currentColor" height="14" rx="2.6" width="14" x="3" y="3" />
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
            <linearGradient id="publishing-ig-gradient" x1="3" x2="17" y1="17" y2="3">
              <stop offset="0%" stopColor="#F58529" />
              <stop offset="45%" stopColor="#DD2A7B" />
              <stop offset="100%" stopColor="#515BD4" />
            </linearGradient>
          </defs>
          <rect fill="url(#publishing-ig-gradient)" height="14" rx="4" width="14" x="3" y="3" />
          <rect height="8" rx="2.5" stroke="#fff" strokeWidth="1.4" width="8" x="6" y="6" />
          <circle cx="10" cy="10" r="1.9" stroke="#fff" strokeWidth="1.4" />
          <circle cx="13.5" cy="6.5" fill="#fff" r=".8" />
        </svg>
      );
    case "facebook":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <circle cx="10" cy="10" fill="currentColor" r="7" />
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
            fill="currentColor"
          />
        </svg>
      );
    case "tiktok":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <path
            d="M11.58 5.12C12.1 6.05 13.01 6.7 14.15 6.89V8.64C13.25 8.58 12.34 8.3 11.58 7.8V11.87C11.58 13.99 9.98 15.59 7.92 15.59C5.87 15.59 4.27 13.99 4.27 11.94C4.27 9.99 5.72 8.48 7.64 8.29V10.16C6.82 10.34 6.23 11.04 6.23 11.94C6.23 12.95 6.99 13.71 7.92 13.71C8.94 13.71 9.63 13.01 9.63 11.94V4.17H11.58V5.12Z"
            fill="currentColor"
          />
        </svg>
      );
    case "youtube":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <path
            d="M17.13 6.31C16.78 5.37 16.05 4.63 15.11 4.29C13.41 3.67 10.67 3.67 10.67 3.67C10.67 3.67 7.92 3.67 6.22 4.29C5.28 4.63 4.55 5.37 4.2 6.31C3.58 8.01 3.58 10 3.58 10C3.58 10 3.58 11.99 4.2 13.69C4.55 14.63 5.28 15.37 6.22 15.71C7.92 16.33 10.67 16.33 10.67 16.33C10.67 16.33 13.41 16.33 15.11 15.71C16.05 15.37 16.78 14.63 17.13 13.69C17.75 11.99 17.75 10 17.75 10C17.75 10 17.75 8.01 17.13 6.31Z"
            fill="currentColor"
          />
          <path d="M9.49 12.57L12.96 10L9.49 7.43V12.57Z" fill="#fff" />
        </svg>
      );
  }
}

export function PublishingTimezoneToggle({
  scheduledForIso,
  targetTimezone,
}: {
  scheduledForIso: string;
  targetTimezone: string;
}) {
  const [mode, setMode] = useState<"target" | "local">("target");

  const scheduledFor = useMemo(() => new Date(scheduledForIso), [scheduledForIso]);
  const localTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const activeTimezone = mode === "target" ? targetTimezone : localTimezone;

  const displayTime = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: activeTimezone,
  }).format(scheduledFor);

  const displayLabel =
    mode === "target"
      ? `Workspace time · ${getLongTimezoneLabel(targetTimezone, scheduledFor)}`
      : `Your local time · ${getShortTimezoneLabel(localTimezone, scheduledFor)}`;

  return (
    <div className="publishing-timezone-toggle">
      <p className="publishing-timezone-toggle__time">{displayTime}</p>
      <button
        className="publishing-timezone-toggle__button"
        onClick={() => setMode((current) => (current === "target" ? "local" : "target"))}
        type="button"
      >
        {displayLabel}
      </button>
    </div>
  );
}

export function PublishingHistoryTable({
  bulkDeleteAction,
  bulkPauseAction,
  bulkRescheduleAction,
  activeTab,
  activeSort,
  currentPage = 1,
  totalPages = 1,
  query,
  readOnly = false,
  rows,
  tabs,
  workspaceAccentToken,
  workspaceLogoMediaAssetId,
  workspaceName,
  workspaceTimezone,
}: {
  bulkDeleteAction?: (formData: FormData) => Promise<void>;
  bulkPauseAction?: (formData: FormData) => Promise<void>;
  bulkRescheduleAction?: (formData: FormData) => Promise<void>;
  activeTab: PublishingHistoryTab;
  activeSort: PublishingHistorySort;
  currentPage?: number;
  totalPages?: number;
  query: string;
  readOnly?: boolean;
  rows: PublishingHistoryRow[];
  tabs: PublishingTabDefinition[];
  workspaceAccentToken: WorkspaceAccentToken | null;
  workspaceLogoMediaAssetId: number | null;
  workspaceName: string;
  workspaceTimezone: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [search, setSearch] = useState(query);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [selectedRowIds, setSelectedRowIds] = useState<string[]>([]);
  const visibleRowIds = rows.map((row) => row.id);
  const allVisibleSelected =
    visibleRowIds.length > 0 && visibleRowIds.every((id) => selectedRowIds.includes(id));
  const selectedRows = rows.filter((row) => selectedRowIds.includes(row.id));
  const selectedPublicationIds = selectedRows.flatMap((row) => row.publicationIds);

  const pushUrl = useCallback(
    (url: string) => {
      startTransition(() => router.push(url));
    },
    [router, startTransition],
  );

  const pushSearch = useCallback(
    (value: string) => {
      pushUrl(buildHistoryUrl({ status: activeTab, q: value, sort: activeSort }));
    },
    [activeTab, activeSort, pushUrl],
  );

  const scheduleSearch = useCallback(
    (value: string) => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }

      debounceRef.current = setTimeout(() => pushSearch(value), 300);
    },
    [pushSearch],
  );

  useEffect(() => {
    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setSearch(query);
  }, [query]);

  const handleSearchChange = (value: string) => {
    setSearch(value);

    if (!value.trim()) {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }

      pushSearch(value);
      return;
    }

    scheduleSearch(value);
  };

  const handleSearchSubmit = (event: React.FormEvent) => {
    event.preventDefault();

    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }

    pushSearch(search);
  };

  const toggleSelection = (id: string) => {
    setSelectedRowIds((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
    );
  };

  const toggleAllVisible = () => {
    setSelectedRowIds((current) => {
      if (allVisibleSelected) {
        return current.filter((id) => !visibleRowIds.includes(id));
      }

      return Array.from(new Set([...current, ...visibleRowIds]));
    });
  };

  return (
    <section className="publishing-history">
      <div className="publishing-history__header">
        <div>
          <p className="section__eyebrow">Publishing history</p>
          <h2 className="section__title">Every scheduled, sent, and blocked post</h2>
        </div>
      </div>

      <div className="publishing-history__toolbar">
        <div className="publishing-history__tabs" role="tablist" aria-label="Publishing tabs">
          {tabs.map((tab) => (
            <button
              aria-selected={activeTab === tab.id}
              className={`publishing-history__tab ${
                activeTab === tab.id ? "publishing-history__tab--active" : ""
              }`}
              key={tab.id}
              onClick={() => pushUrl(buildHistoryUrl({ status: tab.id, q: search, sort: activeSort }))}
              role="tab"
              type="button"
            >
              {tab.label} <span className="publishing-history__tab-count">{tab.count}</span>
            </button>
          ))}
        </div>

        <div className="publishing-history__controls">
          <form className="publishing-history__search-form" onSubmit={handleSearchSubmit}>
            <label className="publishing-search">
              <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
                <path
                  d="M13.8 13.8L17 17M15.4 9.2C15.4 12.6242 12.6242 15.4 9.2 15.4C5.77584 15.4 3 12.6242 3 9.2C3 5.77584 5.77584 3 9.2 3C12.6242 3 15.4 5.77584 15.4 9.2Z"
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="1.5"
                />
              </svg>
              <input
                onChange={(event) => handleSearchChange(event.target.value)}
                placeholder="Search posts..."
                type="search"
                value={search}
              />
            </label>
          </form>
          <button className="button--ghost publishing-history__ghost" type="button">
            Filters
          </button>
          <button
            className="button--ghost publishing-history__ghost"
            onClick={() => pushUrl(buildHistoryUrl({ status: activeTab, q: search, sort: activeSort === "recent" ? "oldest" : "recent" }))}
            type="button"
          >
            Sort: {activeSort === "recent" ? "Recent" : "Oldest"}
          </button>
        </div>
      </div>

      <div
        className="publishing-history__table-shell"
        style={isPending ? { opacity: 0.6, pointerEvents: "none" } : undefined}
      >
        <table className="publishing-history__table">
          <thead>
            <tr>
              {!readOnly ? (
                <th className="publishing-history__checkbox-cell" scope="col">
                  <input
                    aria-label="Select all visible posts"
                    checked={allVisibleSelected}
                    onChange={toggleAllVisible}
                    type="checkbox"
                  />
                </th>
              ) : null}
              <th scope="col">Post</th>
              <th scope="col">Status</th>
              <th scope="col">Time</th>
              <th scope="col">Platforms</th>
              <th scope="col">Owner</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td className="publishing-history__empty" colSpan={readOnly ? 6 : 7}>
                  No posts match this view yet.
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.id}>
                  {!readOnly ? (
                    <td className="publishing-history__checkbox-cell">
                      <input
                        aria-label={`Select ${row.title}`}
                        checked={selectedRowIds.includes(row.id)}
                        onChange={() => toggleSelection(row.id)}
                        type="checkbox"
                      />
                    </td>
                  ) : null}
                  <td>
                    <div className="publishing-history__post">
                      <p className="publishing-history__post-title">{row.title}</p>
                      {row.snippet && row.snippet !== row.title ? (
                        <p className="publishing-history__post-copy">{row.snippet}</p>
                      ) : null}
                      {row.statusDetail ? (
                        <p className="publishing-history__post-copy">{row.statusDetail}</p>
                      ) : null}
                    </div>
                  </td>
                  <td>
                    <span
                      className={`publishing-table-status publishing-table-status--${row.status}`}
                    >
                      {getStatusLabel(row.status)}
                    </span>
                  </td>
                  <td className="publishing-history__time">
                    {(() => {
                      const labels = getScheduledTimeLabels({
                        date: new Date(row.timeIso),
                        scheduledTimezone: row.scheduledTimezone || workspaceTimezone,
                        localTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                      });

                      return (
                        <div>
                          <span>{labels.primary}</span>
                          {labels.secondary ? (
                            <p className="publishing-history__time-context">{labels.secondary}</p>
                          ) : null}
                        </div>
                      );
                    })()}
                  </td>
                  <td>
                    <div className="publishing-history__platforms">
                      {row.platforms.map((platform) => (
                        <span
                          className={`publishing-platform-badge publishing-platform-badge--${platform}`}
                          key={`${row.id}-${platform}`}
                        >
                          <PlatformIcon platform={platform} />
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="publishing-history__owner">{row.owner}</td>
                  <td>
                    <div className="publishing-history__actions">
                      <Link className="publishing-history__action-link" href={row.openHref}>
                        Open
                      </Link>
                      {row.secondaryHref && row.secondaryLabel ? (
                        <Link className="publishing-history__link" href={row.secondaryHref}>
                          {row.secondaryLabel}
                        </Link>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 ? (
        <div className="publishing-history__pagination">
          <button
            className="button--ghost"
            disabled={currentPage <= 1}
            onClick={() =>
              pushUrl(
                buildHistoryUrl({
                  status: activeTab,
                  q: search,
                  sort: activeSort,
                  page: currentPage - 1,
                }),
              )
            }
            type="button"
          >
            Previous
          </button>
          <span className="publishing-history__page-indicator">
            Page {currentPage} of {totalPages}
          </span>
          <button
            className="button--ghost"
            disabled={currentPage >= totalPages}
            onClick={() =>
              pushUrl(
                buildHistoryUrl({
                  status: activeTab,
                  q: search,
                  sort: activeSort,
                  page: currentPage + 1,
                }),
              )
            }
            type="button"
          >
            Next
          </button>
        </div>
      ) : null}

      <div
        aria-hidden={selectedRowIds.length === 0}
        className={`publishing-bulk-bar ${
          selectedRowIds.length > 0 ? "publishing-bulk-bar--visible" : ""
        }`}
      >
        {!readOnly && bulkPauseAction && bulkRescheduleAction && bulkDeleteAction ? (
          <>
            <div className="publishing-bulk-bar__summary">
              <span>
                {selectedRowIds.length} selected
              </span>
              {workspaceAccentToken ? (
                <span
                  className="workspace-action-identity workspace-action-identity--compact"
                  style={getBulkBarWorkspaceIdentityStyle(workspaceAccentToken)}
                >
                  {workspaceLogoMediaAssetId ? (
                    <img
                      alt=""
                      aria-hidden="true"
                      className="workspace-action-identity__logo"
                      src={`/api/media/${workspaceLogoMediaAssetId}`}
                    />
                  ) : (
                    <span aria-hidden="true" className="workspace-action-identity__badge">
                      {getWorkspaceInitials(workspaceName)}
                    </span>
                  )}
                  <span className="workspace-action-identity__copy">
                    <span className="workspace-action-identity__label">Workspace</span>
                    <span className="workspace-action-identity__name">{workspaceName}</span>
                  </span>
                </span>
              ) : null}
            </div>
            <form action={bulkPauseAction} className="publishing-bulk-bar__form">
              {selectedPublicationIds.map((id) => (
                <input key={`pause-${id}`} name="publicationIds" type="hidden" value={id} />
              ))}
              <button className="button--ghost" type="submit">
                Pause selected
              </button>
            </form>
            <form action={bulkRescheduleAction} className="publishing-bulk-bar__form">
              {selectedPublicationIds.map((id) => (
                <input key={`reschedule-${id}`} name="publicationIds" type="hidden" value={id} />
              ))}
              <input
                className="publishing-bulk-bar__datetime"
                aria-label="Publish date"
                name="publishDate"
                required
                type="date"
              />
              <input
                className="publishing-bulk-bar__datetime"
                aria-label="Publish time"
                name="publishTime"
                required
                type="time"
              />
              <input name="publishTimezone" type="hidden" value={workspaceTimezone} />
              <button className="button" type="submit">
                Reschedule
              </button>
            </form>
            <form action={bulkDeleteAction} className="publishing-bulk-bar__form">
              {selectedPublicationIds.map((id) => (
                <input key={`delete-${id}`} name="publicationIds" type="hidden" value={id} />
              ))}
              <button className="button--ghost publishing-bulk-bar__danger" type="submit">
                Delete
              </button>
            </form>
          </>
        ) : null}
      </div>
    </section>
  );
}
