import type { ReactNode } from "react";
import Link from "next/link";

import { renameConnectedAccount } from "./actions";
import { getConnectionsWorkspaceState } from "@/lib/connections/service";
import { getContentWorkspaceState } from "@/lib/db/workspace";
import { getFirstRunGuidance } from "@/lib/onboarding/first-run";
import { canManageWorkspaceConnections } from "@/lib/workspaces/settings";
import {
  getInstagramConnectStartUrl,
} from "@/lib/connections/instagram-oauth";
import {
  getLinkedInConnectStartUrl,
} from "@/lib/connections/linkedin-oauth";
import {
  getMetaConnectStartUrl,
} from "@/lib/connections/meta-oauth";
import {
  getThreadsConnectStartUrl,
} from "@/lib/connections/threads-oauth";
import {
  getTikTokConnectStartUrl,
} from "@/lib/connections/tiktok-oauth";
import {
  getYouTubeConnectStartUrl,
} from "@/lib/connections/youtube-oauth";
import {
  getXConnectStartUrl,
} from "@/lib/connections/x-oauth";

export const dynamic = "force-dynamic";

const connectionSignals = [
  "All accounts in one workspace",
  "Catch reconnect issues early",
  "Stay ready before publish day",
];

type ConnectionsPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function formatDate(date: Date | null) {
  if (!date) {
    return "Not set";
  }

  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function getSingleParam(
  searchParams: Record<string, string | string[] | undefined>,
  key: string,
) {
  const value = searchParams[key];

  if (Array.isArray(value)) {
    return value[0];
  }

  return value;
}

function getPlatformCardSentence(
  platform: "x" | "linkedin" | "instagram" | "facebook" | "threads" | "tiktok" | "youtube",
) {
  switch (platform) {
    case "x":
      return "Connect your X account to publish directly to your timeline.";
    case "linkedin":
      return "Connect your LinkedIn account so your workspace can publish company or profile posts.";
    case "instagram":
      return "Connect your Instagram professional account to prepare direct publishing.";
    case "facebook":
      return "Connect the Facebook Pages your team publishes to from this workspace.";
    case "threads":
      return "Connect your Threads account to keep short-form publishing ready.";
    case "tiktok":
      return "Connect your TikTok creator account so video publishing is ready when you need it.";
    case "youtube":
      return "Connect your YouTube channel to prepare direct video publishing from the same workspace.";
    default:
      return "Connect this platform to make it available for publishing.";
  }
}

function getPlatformCardSubtitle(
  platform: "x" | "linkedin" | "instagram" | "facebook" | "threads" | "tiktok" | "youtube",
) {
  switch (platform) {
    case "x":
      return "Post directly to timeline";
    case "linkedin":
      return "Share updates to your audience";
    case "instagram":
      return "Prepare direct visual publishing";
    case "facebook":
      return "Manage Page publishing access";
    case "threads":
      return "Keep short-form posting ready";
    case "tiktok":
      return "Prepare creator video publishing";
    case "youtube":
      return "Connect channels for video uploads";
    default:
      return "Publishing connection";
  }
}

function getPlatformIcon(
  platform: "x" | "linkedin" | "instagram" | "facebook" | "threads" | "tiktok" | "youtube",
): ReactNode {
  switch (platform) {
    case "x":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 24 24">
          <path
            d="M18.9 3H21.92L15.31 10.56L23.08 21H16.99L12.22 14.67L6.69 21H3.67L10.74 12.91L3.28 3H9.53L13.84 8.8L18.9 3ZM17.84 19.2H19.51L8.62 4.7H6.82L17.84 19.2Z"
            fill="#111827"
          />
        </svg>
      );
    case "linkedin":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 24 24">
          <path
            d="M19 3H5C3.9 3 3 3.9 3 5V19C3 20.1 3.9 21 5 21H19C20.1 21 21 20.1 21 19V5C21 3.9 20.1 3 19 3Z"
            fill="#0A66C2"
          />
          <path
            d="M8.33 10.01H6.22V16.8H8.33V10.01ZM7.28 7C6.6 7 6 7.57 6 8.28C6 8.98 6.59 9.56 7.27 9.56H7.29C7.98 9.56 8.57 8.98 8.57 8.28C8.56 7.57 7.98 7 7.28 7ZM18 12.66C18 10.57 16.89 9.59 15.41 9.59C14.22 9.59 13.69 10.25 13.39 10.71V10.01H11.28C11.31 10.47 11.28 16.8 11.28 16.8H13.39V13.01C13.39 12.81 13.4 12.61 13.47 12.47C13.64 12.07 14.03 11.65 14.69 11.65C15.55 11.65 15.9 12.31 15.9 13.28V16.8H18V12.66Z"
            fill="#fff"
          />
        </svg>
      );
    case "instagram":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 24 24">
          <defs>
            <linearGradient id="ig-gradient" x1="4" x2="20" y1="20" y2="4">
              <stop offset="0%" stopColor="#F58529" />
              <stop offset="45%" stopColor="#DD2A7B" />
              <stop offset="100%" stopColor="#515BD4" />
            </linearGradient>
          </defs>
          <rect fill="url(#ig-gradient)" height="17" rx="5" width="17" x="3.5" y="3.5" />
          <rect height="10.6" rx="3.4" stroke="#fff" strokeWidth="1.8" width="10.6" x="6.7" y="6.7" />
          <circle cx="12" cy="12" fill="none" r="2.55" stroke="#fff" strokeWidth="1.8" />
          <circle cx="16.55" cy="7.45" fill="#fff" r="1.15" />
        </svg>
      );
    case "facebook":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 24 24">
          <circle cx="12" cy="12" fill="#1877F2" r="9" />
          <path
            d="M13.2 17V12.2H15.1L15.4 10.1H13.2V8.8C13.2 8.2 13.5 7.8 14.4 7.8H15.5V5.9C15.3 5.9 14.8 5.8 14 5.8C12.3 5.8 11.2 6.8 11.2 8.8V10.1H9.5V12.2H11.2V17"
            fill="#fff"
          />
        </svg>
      );
    case "threads":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 24 24">
          <path
            d="M16.8 10.11C16.62 8.18 15.51 6.68 13.93 5.91C12.52 5.23 10.81 5.12 9.2 5.63C6.57 6.46 4.85 8.81 4.85 11.61C4.85 14.8 7.21 17.34 10.42 17.34H10.45C13.12 17.34 15.26 16.14 16.19 14.1C16.89 12.58 16.96 10.86 16.8 10.11ZM10.53 15.33H10.51C8.47 15.33 6.98 13.78 6.98 11.63C6.98 9.71 8.1 8.1 9.84 7.56C10.89 7.23 12 7.3 12.94 7.75C13.84 8.19 14.5 9.05 14.68 10.19C14.48 10.12 14.26 10.06 14.01 10.02C13.58 8.93 12.48 8.18 11.09 8.18C9.33 8.18 7.99 9.49 7.99 11.23C7.99 12.9 9.19 14.18 10.77 14.18C11.74 14.18 12.61 13.66 13.15 12.84C13.58 12.92 13.93 13.07 14.17 13.26C13.54 14.54 12.22 15.33 10.53 15.33ZM11.02 12.28C10.55 12.28 10.18 11.85 10.18 11.28C10.18 10.69 10.57 10.18 11.22 10.18C11.88 10.18 12.26 10.62 12.33 11.26C12.3 11.86 11.75 12.28 11.02 12.28Z"
            fill="#111827"
          />
        </svg>
      );
    case "tiktok":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 24 24">
          <path
            d="M14.42 6.34C15.03 7.43 16.08 8.2 17.4 8.42V10.47C16.35 10.4 15.31 10.08 14.42 9.5V14.27C14.42 16.76 12.54 18.64 10.12 18.64C7.7 18.64 5.82 16.76 5.82 14.34C5.82 12.05 7.52 10.28 9.78 10.07V12.26C8.82 12.48 8.12 13.3 8.12 14.34C8.12 15.54 9.01 16.43 10.12 16.43C11.31 16.43 12.12 15.61 12.12 14.34V5.36H14.42V6.34Z"
            fill="#25F4EE"
            opacity="0.95"
          />
          <path
            d="M13.86 5.62C14.46 6.72 15.52 7.49 16.84 7.71V9.76C15.79 9.69 14.74 9.36 13.86 8.78V13.56C13.86 16.05 11.97 17.92 9.56 17.92C7.14 17.92 5.26 16.05 5.26 13.63C5.26 11.34 6.96 9.57 9.22 9.35V11.55C8.25 11.77 7.56 12.58 7.56 13.63C7.56 14.82 8.45 15.72 9.56 15.72C10.75 15.72 11.56 14.9 11.56 13.63V4.64H13.86V5.62Z"
            fill="#FE2C55"
            opacity="0.9"
          />
          <path
            d="M13.7 5.96C14.31 7.05 15.36 7.82 16.68 8.04V10.09C15.63 10.02 14.59 9.69 13.7 9.11V13.88C13.7 16.37 11.82 18.25 9.4 18.25C6.98 18.25 5.1 16.37 5.1 13.95C5.1 11.66 6.8 9.89 9.06 9.67V11.87C8.1 12.08 7.4 12.9 7.4 13.95C7.4 15.14 8.29 16.04 9.4 16.04C10.59 16.04 11.4 15.22 11.4 13.95V4.96H13.7V5.96Z"
            fill="#111827"
          />
        </svg>
      );
    case "youtube":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 24 24">
          <path
            d="M20.56 7.17C20.1 5.93 19.12 4.95 17.88 4.49C15.64 3.67 12 3.67 12 3.67C12 3.67 8.36 3.67 6.12 4.49C4.88 4.95 3.9 5.93 3.44 7.17C2.62 9.41 2.62 12 2.62 12C2.62 12 2.62 14.59 3.44 16.83C3.9 18.07 4.88 19.05 6.12 19.51C8.36 20.33 12 20.33 12 20.33C12 20.33 15.64 20.33 17.88 19.51C19.12 19.05 20.1 18.07 20.56 16.83C21.38 14.59 21.38 12 21.38 12C21.38 12 21.38 9.41 20.56 7.17Z"
            fill="#FF0000"
          />
          <path d="M10.53 15.41L15.57 12L10.53 8.59V15.41Z" fill="#fff" />
        </svg>
      );
    default:
      return (
        <svg fill="none" height="18" viewBox="0 0 24 24" width="18">
          <circle cx="12" cy="12" r="7.5" stroke="currentColor" strokeWidth="1.8" />
        </svg>
      );
  }
}

function getAccountsToggleLabel(count: number) {
  return count === 1 ? "View connected account" : `Show ${count} linked accounts`;
}

function getAccountInitials(label: string) {
  const parts = label
    .split(/[\s_-]+/)
    .filter(Boolean)
    .slice(0, 2);

  if (parts.length === 0) {
    return "AC";
  }

  return parts.map((part) => part[0]?.toUpperCase() ?? "").join("");
}

function getAccountPreviewMeta(params: {
  platformHandle: string | null;
  platformDisplayName: string | null;
  platformAccountId: string;
}) {
  return params.platformHandle ?? params.platformDisplayName ?? params.platformAccountId;
}

function getAccountHealthLabel(params: {
  status: "active" | "reconnect_needed" | "disconnected" | "error";
  authorizationStatus: "active" | "expired" | "revoked" | "error";
  tokenExpiresAt: Date | null;
}) {
  if (params.status === "active" && params.authorizationStatus === "active") {
    return "LIVE";
  }

  if (params.authorizationStatus === "expired") {
    return "Expired";
  }

  if (params.authorizationStatus === "revoked" || params.authorizationStatus === "error") {
    return "Reconnect";
  }

  if (params.status === "reconnect_needed" || params.status === "error") {
    return "Needs attention";
  }

  if (params.status === "disconnected") {
    return "Disconnected";
  }

  if (params.tokenExpiresAt) {
    const diff = params.tokenExpiresAt.getTime() - Date.now();
    const hours = Math.round(diff / (1000 * 60 * 60));

    if (hours > 0 && hours <= 48) {
      return `Expires in ${hours}h`;
    }
  }

  return "Connected";
}

function getEmptyStateSentence(
  platform: "x" | "linkedin" | "instagram" | "facebook" | "threads" | "tiktok" | "youtube",
) {
  switch (platform) {
    case "facebook":
      return "No Facebook Pages are linked yet.";
    case "instagram":
      return "No Instagram professional accounts are linked yet.";
    case "threads":
      return "No Threads profiles are linked yet.";
    case "tiktok":
      return "No TikTok creator accounts are linked yet.";
    case "youtube":
      return "No YouTube channels are linked yet.";
    default:
      return "No linked accounts yet for this platform.";
  }
}

function getReconnectHref(params: {
  platform: "x" | "linkedin" | "instagram" | "facebook" | "threads" | "tiktok" | "youtube";
  xConnectStartUrl: string;
  linkedInConnectStartUrl: string;
  instagramConnectStartUrl: string;
  metaConnectStartUrl: string;
  threadsConnectStartUrl: string;
  tikTokConnectStartUrl: string;
  youtubeConnectStartUrl: string;
}) {
  if (params.platform === "x") {
    return params.xConnectStartUrl;
  }

  if (params.platform === "linkedin") {
    return params.linkedInConnectStartUrl;
  }

  if (params.platform === "instagram") {
    return params.instagramConnectStartUrl;
  }

  if (params.platform === "threads") {
    return params.threadsConnectStartUrl;
  }

  if (params.platform === "tiktok") {
    return params.tikTokConnectStartUrl;
  }

  if (params.platform === "youtube") {
    return params.youtubeConnectStartUrl;
  }

  return params.metaConnectStartUrl;
}

function getReconnectGuidance(params: {
  platform: "x" | "linkedin" | "instagram" | "facebook" | "threads" | "tiktok" | "youtube";
  accountLabel: string;
  accountStatus: "active" | "reconnect_needed" | "disconnected" | "error";
  authorizationStatus: "active" | "expired" | "revoked" | "error";
}) {
  if (params.authorizationStatus === "expired") {
    return `${params.accountLabel} needs a fresh ${params.platform} login because the authorization expired. Reconnect it now, then retry or reschedule the blocked publication from Publishing.`;
  }

  if (
    params.authorizationStatus === "revoked" ||
    params.authorizationStatus === "error"
  ) {
    return `${params.accountLabel} lost its ${params.platform} authorization. Run the reconnect flow again before this account can publish.`;
  }

  if (params.accountStatus === "reconnect_needed") {
    return `${params.accountLabel} is marked for reconnection, so publishing stays paused until you refresh this ${params.platform} account.`;
  }

  if (params.accountStatus === "error" || params.accountStatus === "disconnected") {
    return `${params.accountLabel} is no longer in a healthy publishing state. Reconnect it now before using it again.`;
  }

  return `${params.accountLabel} was opened from Publishing so you can check its health and reconnect it if needed.`;
}

export default async function ConnectionsPage({ searchParams }: ConnectionsPageProps) {
  const resolvedSearchParams = (await searchParams) ?? {};
  const state = await getConnectionsWorkspaceState();
  const contentState = state.status === "ready" ? await getContentWorkspaceState() : null;
  const feedback = getSingleParam(resolvedSearchParams, "feedback");
  const message = getSingleParam(resolvedSearchParams, "message");
  const focusAccountId = Number(getSingleParam(resolvedSearchParams, "focusAccountId"));
  const activeForm = getSingleParam(resolvedSearchParams, "form");
  const xConnectStartUrl = getXConnectStartUrl();
  const linkedInConnectStartUrl = getLinkedInConnectStartUrl();
  const instagramConnectStartUrl = getInstagramConnectStartUrl();
  const metaConnectStartUrl = getMetaConnectStartUrl("facebook");
  const threadsConnectStartUrl = getThreadsConnectStartUrl();
  const tikTokConnectStartUrl = getTikTokConnectStartUrl();
  const youtubeConnectStartUrl = getYouTubeConnectStartUrl();
  const focusedAccount =
    state.status === "ready" && Number.isInteger(focusAccountId) && focusAccountId > 0
      ? state.items.find((account) => account.id === focusAccountId) ?? null
      : null;
  const canManageConnections =
    state.status === "ready" ? canManageWorkspaceConnections(state.workspace.role) : false;
  const connectedPlatformCount =
    state.status === "ready"
      ? state.platformCards.filter((card) => card.accounts.length > 0).length
      : 0;
  const firstRunGuidance =
    state.status === "ready" && contentState?.status === "ready"
      ? getFirstRunGuidance({
          contentCount: contentState.items.length,
          connectionCount: state.summary.totalConnections,
        })
      : null;

  return (
    <main>
      <div className="shell workspace-page connections-page-shell">
        <section className="product-hero connections-hero">
          <div className="product-hero__content connections-hero__content">
            <div className="product-hero__copy connections-hero__copy">
              <p className="product-eyebrow">Connections</p>
              <h1 className="product-title connections-hero__title">
                Keep the right accounts connected before it&apos;s time to post.
              </h1>
              <p className="product-subtitle connections-hero__subtitle">
                Keep every publishing account in one place, catch reconnect issues before they block a post, and give your team one clear view of what is ready right now.
              </p>
              <div className="connections-hero__signals" aria-label="Connection highlights">
                {connectionSignals.map((signal) => (
                  <span className="soft-pill soft-pill--neutral connections-hero__tag" key={signal}>
                    {signal}
                  </span>
                ))}
              </div>
            </div>
            <div className="product-hero__metrics connections-hero__metrics">
              <article className="metric-card connections-hero__metric">
                <div className="metric-card__top">
                  <p className="metric-card__label">Channels</p>
                </div>
                <p className="metric-card__value connections-hero__metric-value">
                  {state.status === "ready" ? state.platformCards.length : 7}
                </p>
                <p className="metric-card__subtext connections-hero__metric-copy">Available</p>
              </article>
              <article className="metric-card connections-hero__metric">
                <div className="metric-card__top">
                  <p className="metric-card__label">Connected</p>
                </div>
                <p className="metric-card__value connections-hero__metric-value">
                  {state.status === "ready" ? state.summary.totalConnections : 0}
                </p>
                <p className="metric-card__subtext connections-hero__metric-copy">Linked</p>
              </article>
            </div>
          </div>
        </section>

        {message ? (
          <section
            className={`panel feedback-banner ${
              feedback === "error" ? "feedback-banner--error" : "feedback-banner--success"
            }`}
          >
            <p className="feedback-banner__title">
              {feedback === "error" ? "Connection needs attention" : "Connection updated"}
            </p>
            <p className="feedback-banner__copy">{message}</p>
          </section>
        ) : null}

        {focusedAccount ? (
          <section className="panel feedback-banner feedback-banner--error">
            <p className="feedback-banner__title">Reconnect this account</p>
            <p className="feedback-banner__copy">
              {getReconnectGuidance({
                platform: focusedAccount.platform,
                accountLabel: focusedAccount.accountLabel,
                accountStatus: focusedAccount.status,
                authorizationStatus: focusedAccount.authorizationStatus,
              })}
            </p>
            <div className="action-row">
              <Link
                className="button"
                href={getReconnectHref({
                  platform: focusedAccount.platform,
                  xConnectStartUrl,
                  linkedInConnectStartUrl,
                  instagramConnectStartUrl,
                  metaConnectStartUrl,
                  threadsConnectStartUrl,
                  tikTokConnectStartUrl,
                  youtubeConnectStartUrl,
                })}
              >
                Reconnect {focusedAccount.accountLabel}
              </Link>
              <Link className="button--ghost" href="/publishing?status=reconnect_needed">
                Back to reconnect-needed posts
              </Link>
            </div>
          </section>
        ) : null}

        {state.status === "ready" && state.summary.totalConnections === 0 && firstRunGuidance ? (
          <section className="panel feedback-banner">
            <p className="feedback-banner__title">{firstRunGuidance.title}</p>
            <p className="feedback-banner__copy">{firstRunGuidance.copy}</p>
            <div className="action-row">
              <Link className="button" href={firstRunGuidance.primaryAction.href}>
                {firstRunGuidance.primaryAction.label}
              </Link>
              {firstRunGuidance.secondaryAction ? (
                <Link className="button--ghost" href={firstRunGuidance.secondaryAction.href}>
                  {firstRunGuidance.secondaryAction.label}
                </Link>
              ) : null}
            </div>
          </section>
        ) : null}

        <section className="panel section trust-surface connections-shell">
          <article className="connections-platforms">
            <div className="section-header connections-platforms__header">
              <div className="section-header__copy">
                <p className="section-header__eyebrow">Platforms</p>
                <h2 className="section-header__title connections-platforms__title">
                  Review each platform and the accounts connected to it.
                </h2>
              </div>
              <p className="soft-pill soft-pill--neutral connections-platforms__counter">
                {connectedPlatformCount} / {state.status === "ready" ? state.platformCards.length : 7} channels connected
              </p>
            </div>
            {!canManageConnections ? (
              <div className="empty-state empty-state--subtle connections-owner-note">
                <p className="table__copy">
                  Members can review connected accounts here, but only workspace owners can connect, reconnect, or relabel the shared accounts the team publishes through.
                </p>
              </div>
            ) : null}
            {state.status !== "ready" ? (
              <div className="empty-state">
                <p className="table__copy">{state.message}</p>
              </div>
            ) : (
              <div className="platform-grid platform-grid--connections">
                {state.platformCards.map((card) => (
                  <article className="card platform-card platform-card--connection" key={card.platform}>
                    <div className="platform-card__header platform-card__header--connection">
                      <div className="platform-card__identity">
                        <span
                          className={`platform-card__logo platform-card__logo--${card.platform}`}
                          aria-hidden="true"
                        >
                          {getPlatformIcon(card.platform)}
                        </span>
                        <div>
                          <h3 className="card__title">{card.label}</h3>
                          <p className="platform-card__subtitle">
                            {getPlatformCardSubtitle(card.platform)}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`platform-card__state ${
                          card.accounts.length > 0
                            ? "platform-card__state--connected"
                            : "platform-card__state--disconnected"
                        }`}
                      >
                        {card.accounts.length > 0 ? "Connected" : "Not connected"}
                      </span>
                    </div>
                    <p className="platform-card__description">{getPlatformCardSentence(card.platform)}</p>
                    <div className="platform-card__linked-box">
                      <span className="platform-card__linked-label">
                        {card.accounts.length} LINKED ACCOUNT{card.accounts.length === 1 ? "" : "S"}
                      </span>
                    </div>
                    {card.accounts.length > 0 ? (
                      <>
                        <div className="platform-card__accounts-preview">
                          {card.accounts.slice(0, 2).map((account) => (
                            <div className="platform-card__account-row" key={account.id}>
                              <div className="platform-card__account-main">
                                <span className="platform-card__account-avatar" aria-hidden="true">
                                  {getAccountInitials(account.accountLabel)}
                                </span>
                                <div className="platform-card__account-copy">
                                  <p className="platform-card__account-name">{account.accountLabel}</p>
                                  <p className="platform-card__account-meta">
                                    {getAccountPreviewMeta({
                                      platformHandle: account.platformHandle,
                                      platformDisplayName: account.platformDisplayName,
                                      platformAccountId: account.platformAccountId,
                                    })}
                                  </p>
                                </div>
                              </div>
                              <span className="platform-card__account-badge">
                                {getAccountHealthLabel({
                                  status: account.status,
                                  authorizationStatus: account.authorizationStatus,
                                  tokenExpiresAt: account.tokenExpiresAt,
                                })}
                              </span>
                            </div>
                          ))}
                        </div>
                        {card.accounts.length > 2 ? (
                          <details className="platform-card__accounts-overlay">
                            <summary className="platform-card__accounts-summary">
                              <span>{getAccountsToggleLabel(card.accounts.length)}</span>
                              <span aria-hidden="true" className="platform-card__accounts-chevron">
                                <svg fill="none" height="16" viewBox="0 0 20 20" width="16">
                                  <path
                                    d="M5 7.5L10 12.5L15 7.5"
                                    stroke="currentColor"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth="1.75"
                                  />
                                </svg>
                              </span>
                            </summary>
                            <div className="platform-card__accounts-popover">
                              <div className="platform-card__accounts-popover-header">
                                <div>
                                  <p className="platform-card__accounts-popover-title">
                                    Linked accounts
                                  </p>
                                  <p className="platform-card__accounts-popover-copy">
                                    Review every account connected to {card.label}.
                                  </p>
                                </div>
                              </div>
                              <div className="platform-card__accounts-list">
                                {card.accounts.map((account) => (
                                  <div className="platform-card__account-row platform-card__account-row--overlay" key={account.id}>
                                    <div className="platform-card__account-main">
                                      <span className="platform-card__account-avatar" aria-hidden="true">
                                        {getAccountInitials(account.accountLabel)}
                                      </span>
                                      <div className="platform-card__account-copy">
                                        <p className="platform-card__account-name">{account.accountLabel}</p>
                                        <p className="platform-card__account-meta">
                                          {getAccountPreviewMeta({
                                            platformHandle: account.platformHandle,
                                            platformDisplayName: account.platformDisplayName,
                                            platformAccountId: account.platformAccountId,
                                          })}
                                        </p>
                                      </div>
                                    </div>
                                    <div className="platform-card__account-actions">
                                      <span className="platform-card__account-badge">
                                        {getAccountHealthLabel({
                                          status: account.status,
                                          authorizationStatus: account.authorizationStatus,
                                          tokenExpiresAt: account.tokenExpiresAt,
                                        })}
                                      </span>
                                      <button
                                        aria-disabled="true"
                                        className="platform-card__account-remove"
                                        title="Disconnect controls are coming next."
                                        type="button"
                                      >
                                        <span aria-hidden="true">×</span>
                                      </button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          </details>
                        ) : null}
                      </>
                    ) : (
                      <div className="empty-state empty-state--subtle platform-card__empty-state">
                        <p className="table__copy">{getEmptyStateSentence(card.platform)}</p>
                      </div>
                    )}
                    <div className="platform-card__footer platform-card__footer--connection">
                      <div className="platform-card__actions">
                        {card.actionDisabled ? (
                          <span aria-disabled="true" className="button--disabled platform-card__button">
                            + Connect {card.label}
                          </span>
                        ) : canManageConnections ? (
                          <Link
                            className="button platform-card__button"
                            href={
                              card.platform === "x"
                                ? xConnectStartUrl
                                : card.platform === "linkedin"
                                  ? linkedInConnectStartUrl
                                  : card.platform === "instagram"
                                    ? instagramConnectStartUrl
                                    : card.platform === "threads"
                                      ? threadsConnectStartUrl
                                      : card.platform === "tiktok"
                                        ? tikTokConnectStartUrl
                                        : card.platform === "youtube"
                                          ? youtubeConnectStartUrl
                                          : card.platform === "facebook"
                                            ? metaConnectStartUrl
                                            : (card.actionHref ?? "/connections")
                            }
                          >
                            + Connect {card.label}
                          </Link>
                        ) : (
                          <span aria-disabled="true" className="button--disabled platform-card__button">
                            + Connect {card.label}
                          </span>
                        )}
                        <Link className="platform-card__icon-button" href="/publishing" aria-label={`Open ${card.label} publishing history`}>
                          <svg fill="none" height="16" viewBox="0 0 16 16" width="16">
                            <path
                              d="M8 3.333V8L11 9.667M14 8A6 6 0 1 1 8 2a5.97 5.97 0 0 1 4.243 1.757"
                              stroke="currentColor"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth="1.5"
                            />
                          </svg>
                        </Link>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </article>
        </section>
      </div>
    </main>
  );
}
