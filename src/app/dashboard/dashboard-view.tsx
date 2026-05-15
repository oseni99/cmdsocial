"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import type { CSSProperties } from "react";

import type { FirstRunGuidance } from "@/lib/onboarding/first-run";
import type { WorkspaceRole } from "@/lib/workspaces/settings";

type WorkspaceIdentityProps = {
  name: string;
  accentToken: string;
  logoMediaAssetId: number | null;
  initials: string;
  accentTheme: {
    badgeBackground: string;
    badgeBorder: string;
    badgeForeground: string;
    surfaceBackground: string;
    surfaceBorder: string;
  };
};

type DashboardMetricCard = {
  label: string;
  value: number;
  indicator: "green" | "orange" | "red";
  subtext: string;
};

type DashboardChartDay = {
  label: string;
  fullLabel: string;
  scheduled: number;
  published: number;
};

type DashboardQueueItem = {
  id: string;
  title: string;
  timeLabel: string;
  status: "ready" | "needs_review";
  platforms: Array<
    "linkedin" | "x" | "instagram" | "facebook" | "threads" | "tiktok" | "youtube"
  >;
};

type DashboardPlatformHealth = {
  platform: "linkedin" | "x" | "instagram" | "facebook" | "threads" | "tiktok" | "youtube";
  label: string;
  subtitle: string;
  status: "connected" | "needs_attention" | "not_connected";
};

type DashboardActionRequiredItem = {
  id: string;
  href: string;
  title: string;
  copy: string;
  ctaLabel: string;
};

type DashboardActivityItem = {
  id: string;
  kind: "published" | "ready" | "connected" | "attention";
  title: string;
  subtext: string;
  relative: string;
};

function DashboardPlatformIcon({
  platform,
}: {
  platform: DashboardPlatformHealth["platform"];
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
            <linearGradient id="dashboard-ig-gradient" x1="3" x2="17" y1="17" y2="3">
              <stop offset="0%" stopColor="#F58529" />
              <stop offset="45%" stopColor="#DD2A7B" />
              <stop offset="100%" stopColor="#515BD4" />
            </linearGradient>
          </defs>
          <rect fill="url(#dashboard-ig-gradient)" height="14" rx="4" width="14" x="3" y="3" />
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
            fill="#111111"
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

function MetricCard({
  indicator,
  label,
  subtext,
  value,
}: DashboardMetricCard) {
  return (
    <article className="metric-card dashboard-metric-card">
      <div className="metric-card__top dashboard-metric-card__top">
        <p className="metric-card__label dashboard-metric-card__label">{label}</p>
        <span
          aria-hidden="true"
          className={`dashboard-metric-card__indicator dashboard-metric-card__indicator--${indicator}`}
        />
      </div>
      <p className="metric-card__value dashboard-metric-card__value">{value}</p>
      <p className="metric-card__subtext dashboard-metric-card__subtext">{subtext}</p>
    </article>
  );
}

function DashboardChart({ days }: { days: DashboardChartDay[] }) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const chartData = useMemo(() => {
    const width = 640;
    const height = 160;
    const padding = { top: 16, right: 32, bottom: 32, left: 32 };
    const innerWidth = width - padding.left - padding.right;
    const innerHeight = height - padding.top - padding.bottom;
    const rawMax = Math.max(
      ...days.map((day) => Math.max(day.published, day.scheduled)),
    );
    const maxValue = Math.max(4, rawMax + 1);

    const groupWidth = innerWidth / days.length;
    const barWidth = Math.min(18, groupWidth * 0.22);
    const barGap = 3;
    const pairWidth = barWidth * 2 + barGap;
    const barRadius = 3;
    const baseline = padding.top + innerHeight;

    const gridLines: number[] = [];
    const step = maxValue <= 5 ? 1 : Math.ceil(maxValue / 4);
    for (let v = step; v < maxValue; v += step) {
      gridLines.push(baseline - (v / maxValue) * innerHeight);
    }

    const bars = days.map((day, index) => {
      const groupCenter = padding.left + groupWidth * index + groupWidth / 2;
      const publishedX = groupCenter - pairWidth / 2;
      const scheduledX = publishedX + barWidth + barGap;

      const publishedHeight = (day.published / maxValue) * innerHeight;
      const scheduledHeight = (day.scheduled / maxValue) * innerHeight;

      return {
        groupCenter,
        published: {
          x: publishedX,
          y: baseline - publishedHeight,
          width: barWidth,
          height: publishedHeight,
        },
        scheduled: {
          x: scheduledX,
          y: baseline - scheduledHeight,
          width: barWidth,
          height: scheduledHeight,
        },
      };
    });

    return { bars, barRadius, baseline, gridLines, height, width };
  }, [days]);

  const activeDay = activeIndex !== null ? days[activeIndex] : null;
  const totalActivity = days.reduce((sum, day) => sum + day.published + day.scheduled, 0);

  if (totalActivity === 0) {
    return (
      <div className="dashboard-chart">
        <div className="dashboard-chart__header">
          <div>
            <p className="section__eyebrow">Last 7 days</p>
            <h2 className="section__title dashboard-chart__title">Publishing activity</h2>
          </div>
        </div>
        <div className="dashboard-chart__empty">
          <span className="dashboard-chart__empty-icon" aria-hidden="true">
            <svg fill="none" viewBox="0 0 20 20">
              <rect height="5" rx="1.5" width="3" x="4" y="11" stroke="currentColor" strokeWidth="1.4" />
              <rect height="9" rx="1.5" width="3" x="8.5" y="7" stroke="currentColor" strokeWidth="1.4" />
              <rect height="12" rx="1.5" width="3" x="13" y="4" stroke="currentColor" strokeWidth="1.4" />
            </svg>
          </span>
          <p className="dashboard-chart__empty-title">No publishing activity yet</p>
          <p className="dashboard-chart__empty-copy">
            Published and scheduled posts will appear here as your week builds up.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="dashboard-chart">
      <div className="dashboard-chart__header">
        <div>
          <p className="section__eyebrow">Last 7 days</p>
          <h2 className="section__title dashboard-chart__title">Publishing activity</h2>
        </div>
        <div className="dashboard-chart__totals">
          <div>
            <span className="dashboard-chart__legend dashboard-chart__legend--published" />
            <p className="dashboard-chart__metric-label">Published</p>
            <p className="dashboard-chart__metric-value">
              {days.reduce((sum, day) => sum + day.published, 0)}
            </p>
          </div>
          <div>
            <span className="dashboard-chart__legend dashboard-chart__legend--scheduled" />
            <p className="dashboard-chart__metric-label">Scheduled</p>
            <p className="dashboard-chart__metric-value">
              {days.reduce((sum, day) => sum + day.scheduled, 0)}
            </p>
          </div>
        </div>
      </div>

      <div className="dashboard-chart__frame">
        <svg
          aria-label="Publishing chart"
          className="dashboard-chart__svg"
          viewBox={`0 0 ${chartData.width} ${chartData.height}`}
        >
          {chartData.gridLines.map((y) => (
            <line
              key={y}
              x1={32}
              x2={chartData.width - 32}
              y1={y}
              y2={y}
              stroke="rgba(0,0,0,0.05)"
              strokeWidth="1"
            />
          ))}

          {days.map((day, index) => {
            const bar = chartData.bars[index];

            return (
              <g
                key={day.fullLabel}
                onMouseEnter={() => setActiveIndex(index)}
                onMouseLeave={() => setActiveIndex((current) => (current === index ? null : current))}
              >
                <rect
                  fill="transparent"
                  height={chartData.height}
                  width={chartData.width / days.length}
                  x={bar.groupCenter - chartData.width / days.length / 2}
                  y={0}
                />

                {bar.published.height > 0 ? (
                  <rect
                    fill="#0d0d0d"
                    height={bar.published.height}
                    rx={chartData.barRadius}
                    width={bar.published.width}
                    x={bar.published.x}
                    y={bar.published.y}
                  />
                ) : (
                  <line
                    stroke="rgba(0, 0, 0, 0.08)"
                    strokeDasharray="3 3"
                    strokeWidth="1"
                    x1={bar.published.x}
                    x2={bar.published.x + bar.published.width}
                    y1={chartData.baseline - 1}
                    y2={chartData.baseline - 1}
                  />
                )}

                {bar.scheduled.height > 0 ? (
                  <rect
                    fill="#0d766e"
                    height={bar.scheduled.height}
                    rx={chartData.barRadius}
                    width={bar.scheduled.width}
                    x={bar.scheduled.x}
                    y={bar.scheduled.y}
                  />
                ) : (
                  <line
                    stroke="rgba(13, 118, 110, 0.1)"
                    strokeDasharray="3 3"
                    strokeWidth="1"
                    x1={bar.scheduled.x}
                    x2={bar.scheduled.x + bar.scheduled.width}
                    y1={chartData.baseline - 1}
                    y2={chartData.baseline - 1}
                  />
                )}

                <text
                  className="dashboard-chart__axis-label"
                  textAnchor="middle"
                  x={bar.groupCenter}
                  y={chartData.height - 6}
                >
                  {day.label}
                </text>
              </g>
            );
          })}
        </svg>

        {activeDay && activeIndex !== null ? (
          <div
            className="dashboard-chart__tooltip"
            style={{
              left: `${((chartData.bars[activeIndex].groupCenter / chartData.width) * 100).toFixed(2)}%`,
              top: `${((Math.min(
                chartData.bars[activeIndex].published.y,
                chartData.bars[activeIndex].scheduled.y,
              ) / chartData.height) * 100).toFixed(2)}%`,
            }}
          >
            <p className="dashboard-chart__tooltip-title">{activeDay.fullLabel}</p>
            <p>{activeDay.published} Published</p>
            <p>{activeDay.scheduled} Scheduled</p>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function ActivityIcon({ kind }: { kind: DashboardActivityItem["kind"] }) {
  if (kind === "published") {
    return (
      <svg fill="none" viewBox="0 0 20 20">
        <path d="M10 3.8V16.2M10 3.8L6.8 7M10 3.8L13.2 7" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.6" />
      </svg>
    );
  }

  if (kind === "ready") {
    return (
      <svg fill="none" viewBox="0 0 20 20">
        <circle cx="10" cy="10" r="6.2" stroke="currentColor" strokeWidth="1.6" />
        <path d="M7.3 10.1L9.1 11.9L12.9 8.1" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.6" />
      </svg>
    );
  }

  if (kind === "connected") {
    return (
      <svg fill="none" viewBox="0 0 20 20">
        <path d="M6.4 10.2L8.7 12.5L13.8 7.5" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.6" />
      </svg>
    );
  }

  return (
    <svg fill="none" viewBox="0 0 20 20">
      <path d="M10 4L15.2 14H4.8L10 4Z" stroke="currentColor" strokeLinejoin="round" strokeWidth="1.6" />
    </svg>
  );
}

function DashboardPlatformHealthWidget({
  platformHealth,
}: {
  platformHealth: DashboardPlatformHealth[];
}) {
  const [showAll, setShowAll] = useState(false);

  const activePlatforms = platformHealth.filter(
    (p) => p.status === "connected" || p.status === "needs_attention",
  );
  const disconnectedCount = platformHealth.length - activePlatforms.length;
  const visiblePlatforms = showAll ? platformHealth : activePlatforms;

  return (
    <section className="panel dashboard-widget">
      <div className="section-header dashboard-widget__header">
        <div className="section-header__copy">
          <p className="section-header__eyebrow">Platform health</p>
          <h2 className="section-header__title dashboard-widget__title">Connected channels</h2>
        </div>
        {activePlatforms.length > 0 ? (
          <Link className="dashboard-widget__header-link" href="/connections">
            Manage
          </Link>
        ) : null}
      </div>
      <div className="dashboard-widget__list">
        {visiblePlatforms.length > 0 ? (
          visiblePlatforms.map((platform) => {
            const content = (
              <article className="dashboard-platform-row">
                <span className="dashboard-platform-row__logo" aria-hidden="true">
                  <DashboardPlatformIcon platform={platform.platform} />
                </span>
                <div className="dashboard-platform-row__body">
                  <p className="dashboard-platform-row__title">{platform.label}</p>
                  <p className="dashboard-platform-row__copy">{platform.subtitle}</p>
                </div>
                <span
                  className={`status-pill ${
                    platform.status === "connected"
                      ? "status-pill--connected"
                      : platform.status === "needs_attention"
                        ? "status-pill--needs_attention"
                        : "status-pill--not_connected"
                  }`}
                >
                  {platform.status === "connected"
                    ? "Connected"
                    : platform.status === "needs_attention"
                      ? "Needs attention"
                      : "Not connected"}
                </span>
              </article>
            );

            return platform.status === "needs_attention" ? (
              <Link href="/connections" key={platform.platform}>
                {content}
              </Link>
            ) : (
              <div key={platform.platform}>{content}</div>
            );
          })
        ) : (
          <div className="dashboard-widget__empty">
            <span className="dashboard-widget__empty-icon" aria-hidden="true">
              <svg fill="none" viewBox="0 0 20 20">
                <path
                  d="M5 10H15M10 5V15"
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeWidth="1.6"
                />
              </svg>
            </span>
            <p className="dashboard-widget__empty-copy">No platforms connected yet.</p>
            <Link className="button--ghost dashboard-widget__empty-button" href="/connections">
              Connect a channel
            </Link>
          </div>
        )}

        {!showAll && disconnectedCount > 0 ? (
          <button
            className="dashboard-platform-health__toggle"
            onClick={() => setShowAll(true)}
            type="button"
          >
            {disconnectedCount} more channel{disconnectedCount === 1 ? "" : "s"} available
          </button>
        ) : null}

        {showAll && disconnectedCount > 0 ? (
          <button
            className="dashboard-platform-health__toggle"
            onClick={() => setShowAll(false)}
            type="button"
          >
            Show less
          </button>
        ) : null}
      </div>
    </section>
  );
}

export function DashboardView({
  actionRequired,
  chartDays,
  currentDate,
  firstRunGuidance,
  greeting,
  hero,
  metricCards,
  onboarding,
  platformHealth,
  queueItems,
  queueSummary,
  recentActivity,
  role,
  workspaceIdentity,
}: {
  actionRequired: DashboardActionRequiredItem[];
  chartDays: DashboardChartDay[];
  currentDate: string;
  firstRunGuidance: FirstRunGuidance | null;
  greeting: string;
  workspaceIdentity: WorkspaceIdentityProps;
  hero: {
    primaryAction: { href: string; label: string };
    secondaryAction: { href: string; label: string };
    subtitle: string;
  };
  metricCards: DashboardMetricCard[];
  onboarding: {
    canDismiss: boolean;
    completionPercent: number;
    items: Array<{
      id: string;
      label: string;
      complete: boolean;
      href: string;
    }>;
    primaryAction: { href: string; label: string };
    subtitle: string;
    title: string;
  };
  platformHealth: DashboardPlatformHealth[];
  queueItems: DashboardQueueItem[];
  queueSummary: {
    draftsWaiting: number;
    scheduledToday: number;
    userName: string;
  };
  recentActivity: DashboardActivityItem[];
  role: WorkspaceRole;
}) {
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);

  const showOnboarding =
    !onboardingDismissed &&
    onboarding.items.length > 0 &&
    onboarding.completionPercent < 100;

  const completedCount = onboarding.items.filter((item) => item.complete).length;

  const onboardingSection = showOnboarding ? (
    <section className="panel dashboard-onboarding">
      <div className="dashboard-onboarding__top">
        <div className="section-header__copy dashboard-onboarding__copy">
          <p className="section-header__eyebrow">Getting started</p>
          <h2 className="section-header__title dashboard-onboarding__title">{onboarding.title}</h2>
          <p className="section-header__subtitle dashboard-onboarding__subtitle">
            {onboarding.subtitle}
          </p>
        </div>
        <div className="dashboard-onboarding__actions">
          <span className="dashboard-onboarding__counter">
            {completedCount} of {onboarding.items.length} complete
          </span>
          <Link className="button" href={onboarding.primaryAction.href}>
            {onboarding.primaryAction.label}
          </Link>
          {onboarding.canDismiss ? (
            <button
              aria-label="Dismiss onboarding"
              className="dashboard-onboarding__dismiss"
              onClick={() => setOnboardingDismissed(true)}
              type="button"
            >
              ×
            </button>
          ) : null}
        </div>
      </div>
      <div className="dashboard-onboarding__steps">
        {onboarding.items.map((item, index) => (
          <Link className="dashboard-onboarding__step" href={item.href} key={item.id}>
            <span
              className={`dashboard-onboarding__step-check ${
                item.complete ? "dashboard-onboarding__step-check--complete" : ""
              }`}
            >
              {item.complete ? "✓" : index + 1}
            </span>
            <span className="dashboard-onboarding__step-label">{item.label}</span>
          </Link>
        ))}
      </div>
    </section>
  ) : null;

  const identityStyle = {
    "--workspace-accent-badge-background": workspaceIdentity.accentTheme.badgeBackground,
    "--workspace-accent-badge-border": workspaceIdentity.accentTheme.badgeBorder,
    "--workspace-accent-badge-foreground": workspaceIdentity.accentTheme.badgeForeground,
    "--workspace-accent-surface-border": workspaceIdentity.accentTheme.surfaceBorder,
  } as CSSProperties;

  if (showOnboarding) {
    return (
      <main>
        <div className="shell workspace-page dashboard-shell">
          <header className="dashboard-welcome" style={identityStyle}>
            <div className="dashboard-welcome__copy">
              <div className="dashboard-welcome__identity">
                <span className="workspace-action-identity" style={identityStyle}>
                  {workspaceIdentity.logoMediaAssetId ? (
                    <img
                      alt=""
                      aria-hidden="true"
                      className="workspace-action-identity__logo"
                      src={`/api/media/${workspaceIdentity.logoMediaAssetId}`}
                    />
                  ) : (
                    <span aria-hidden="true" className="workspace-action-identity__badge">
                      {workspaceIdentity.initials}
                    </span>
                  )}
                  <span className="workspace-action-identity__copy">
                    <span className="workspace-action-identity__name">{workspaceIdentity.name}</span>
                  </span>
                </span>
              </div>
              <span className="dashboard-welcome__date">{currentDate}</span>
              <h1 className="dashboard-welcome__title">
                {greeting}, {queueSummary.userName}
              </h1>
            </div>
          </header>

          {onboardingSection}

          {actionRequired.length > 0 ? (
            <section className="panel dashboard-widget">
              <div className="section-header dashboard-widget__header">
                <div className="section-header__copy">
                  <p className="section-header__eyebrow">Action required</p>
                  <h2 className="section-header__title dashboard-widget__title">
                    What needs attention now
                  </h2>
                </div>
                <Link className="dashboard-widget__header-link" href="/notifications">
                  Open {actionRequired.length} open item{actionRequired.length === 1 ? "" : "s"}
                </Link>
              </div>
              <div className="dashboard-widget__list">
                {actionRequired.map((item) => (
                  <Link className="dashboard-action-item" href={item.href} key={item.id}>
                    <span
                      aria-hidden="true"
                      className="dashboard-feed__icon dashboard-feed__icon--attention"
                    >
                      <ActivityIcon kind="attention" />
                    </span>
                    <div className="dashboard-feed__body">
                      <p className="dashboard-feed__item-title">{item.title}</p>
                      <p className="dashboard-feed__item-copy">{item.copy}</p>
                      <span className="dashboard-action-item__cta">{item.ctaLabel}</span>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      </main>
    );
  }

  return (
    <main>
      <div className="shell workspace-page dashboard-shell">
        <div className="dashboard-hero-unit">
          <header className="dashboard-welcome" style={identityStyle}>
            <div className="dashboard-welcome__copy">
              <div className="dashboard-welcome__identity">
                <span className="workspace-action-identity" style={identityStyle}>
                  {workspaceIdentity.logoMediaAssetId ? (
                    <img
                      alt=""
                      aria-hidden="true"
                      className="workspace-action-identity__logo"
                      src={`/api/media/${workspaceIdentity.logoMediaAssetId}`}
                    />
                  ) : (
                    <span aria-hidden="true" className="workspace-action-identity__badge">
                      {workspaceIdentity.initials}
                    </span>
                  )}
                  <span className="workspace-action-identity__copy">
                    <span className="workspace-action-identity__name">{workspaceIdentity.name}</span>
                  </span>
                </span>
              </div>
              <span className="dashboard-welcome__date">{currentDate}</span>
              <h1 className="dashboard-welcome__title">
                {greeting}, {queueSummary.userName}
              </h1>
            </div>
            <div className="dashboard-welcome__actions">
              <Link className="button" href={hero.primaryAction.href}>
                {hero.primaryAction.label}
              </Link>
              <Link className="button--ghost" href={hero.secondaryAction.href}>
                {hero.secondaryAction.label}
              </Link>
            </div>
          </header>

          <div className="dashboard-stat-strip">
            {metricCards.map((card) => (
              <span className="dashboard-stat-strip__item" key={card.label}>
                <span className="dashboard-stat-strip__value">{card.value}</span> {card.label.toLowerCase()}
              </span>
            ))}
          </div>
        </div>

        <section className="dashboard-grid">
          <div className="dashboard-grid__primary">
            <DashboardChart days={chartDays} />

            <section className="panel dashboard-feed">
              <div className="section-header dashboard-feed__header">
                <div className="section-header__copy">
                  <p className="section-header__eyebrow">Recent activity</p>
                  <h2 className="section-header__title dashboard-feed__title">What changed in your workspace</h2>
                </div>
              </div>
              <div className="dashboard-feed__list">
                {recentActivity.map((item) => (
                  <article
                    className={`dashboard-feed__item ${item.kind === "attention" ? "dashboard-feed__item--attention" : ""}`}
                    key={item.id}
                  >
                    <span
                      aria-hidden="true"
                      className={`dashboard-feed__icon dashboard-feed__icon--${item.kind}`}
                    >
                      <ActivityIcon kind={item.kind} />
                    </span>
                    <div className="dashboard-feed__body">
                      <p className="dashboard-feed__item-title">{item.title}</p>
                      <p className="dashboard-feed__item-copy">{item.subtext}</p>
                    </div>
                    <span className="dashboard-feed__time">{item.relative}</span>
                  </article>
                ))}
              </div>
            </section>
          </div>

          <aside className="dashboard-grid__secondary">
            <section className="panel dashboard-widget">
              <div className="section-header dashboard-widget__header">
                <div className="section-header__copy">
                  <p className="section-header__eyebrow">Action required</p>
                  <h2 className="section-header__title dashboard-widget__title">
                    What needs attention now
                  </h2>
                </div>
                <Link className="dashboard-widget__header-link" href="/notifications">
                  {actionRequired.length > 0
                    ? `Open ${actionRequired.length} open item${actionRequired.length === 1 ? "" : "s"}`
                    : "Open notifications"}
                </Link>
              </div>
              <div className="dashboard-widget__list">
                {actionRequired.length > 0 ? (
                  actionRequired.map((item) => (
                    <Link className="dashboard-action-item" href={item.href} key={item.id}>
                      <span
                        aria-hidden="true"
                        className="dashboard-feed__icon dashboard-feed__icon--attention"
                      >
                        <ActivityIcon kind="attention" />
                      </span>
                      <div className="dashboard-feed__body">
                        <p className="dashboard-feed__item-title">{item.title}</p>
                        <p className="dashboard-feed__item-copy">{item.copy}</p>
                        <span className="dashboard-action-item__cta">{item.ctaLabel}</span>
                      </div>
                    </Link>
                  ))
                ) : (
                  <div className="dashboard-widget__empty">
                    <span className="dashboard-widget__empty-icon" aria-hidden="true">
                      <svg fill="none" viewBox="0 0 20 20">
                        <path
                          d="M7.3 10.1L9.1 11.9L12.9 8.1"
                          stroke="currentColor"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="1.6"
                        />
                        <circle cx="10" cy="10" r="6.2" stroke="currentColor" strokeWidth="1.6" />
                      </svg>
                    </span>
                    <p className="dashboard-widget__empty-copy">
                      Nothing needs attention right now.
                    </p>
                  </div>
                )}
              </div>
            </section>

            <section className="panel dashboard-widget">
              <div className="section-header dashboard-widget__header">
                <div className="section-header__copy">
                  <p className="section-header__eyebrow">Scheduled queue</p>
                  <h2 className="section-header__title dashboard-widget__title">What is coming up next</h2>
                </div>
              </div>
              <div className="dashboard-widget__list">
                {queueItems.length > 0 ? (
                  queueItems.map((item) => (
                    <article className="dashboard-queue-item" key={item.id}>
                      <div className="dashboard-queue-item__top">
                        <span
                          className={`status-pill ${
                            item.status === "ready"
                              ? "status-pill--ready"
                              : "status-pill--needs_attention"
                          }`}
                        >
                          {item.status === "ready" ? "Ready" : "Needs review"}
                        </span>
                        <span className="dashboard-queue-item__time">{item.timeLabel}</span>
                      </div>
                      <p className="dashboard-queue-item__title">{item.title}</p>
                      <div className="dashboard-queue-item__platforms">
                        {item.platforms.map((platform) => (
                          <span
                            className={`dashboard-platform-token dashboard-platform-token--${platform}`}
                            key={`${item.id}-${platform}`}
                          >
                            <DashboardPlatformIcon platform={platform} />
                          </span>
                        ))}
                      </div>
                    </article>
                  ))
                ) : (
                  <div className="dashboard-widget__empty">
                    <span className="dashboard-widget__empty-icon" aria-hidden="true">
                      <svg fill="none" viewBox="0 0 20 20">
                        <rect height="11" rx="2" stroke="currentColor" strokeWidth="1.5" width="12.5" x="3.75" y="5.75" />
                        <path d="M6.75 3.75V7M13.25 3.75V7M3.75 8.25H16.25" stroke="currentColor" strokeLinecap="round" strokeWidth="1.5" />
                      </svg>
                    </span>
                    <p className="dashboard-widget__empty-copy">No posts scheduled for today.</p>
                    <Link className="button--ghost dashboard-widget__empty-button" href="/content">
                      {role === "viewer" ? "Browse content" : "Create a post"}
                    </Link>
                  </div>
                )}
              </div>
            </section>

            <DashboardPlatformHealthWidget platformHealth={platformHealth} />
          </aside>
        </section>
      </div>
    </main>
  );
}
