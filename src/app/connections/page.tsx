import Link from "next/link";

import { renameConnectedAccount } from "./actions";
import { getConnectionsWorkspaceState } from "@/lib/connections/service";
import { getContentWorkspaceState } from "@/lib/db/workspace";
import { getFirstRunGuidance } from "@/lib/onboarding/first-run";
import { canManageWorkspaceConnections } from "@/lib/workspaces/settings";
import {
  INSTAGRAM_OAUTH_SCOPES,
  getConfiguredInstagramAppUrl,
  getDisplayedInstagramCallbackUrl,
  getInstagramConnectStartUrl,
} from "@/lib/connections/instagram-oauth";
import {
  LINKEDIN_OAUTH_SCOPES,
  getConfiguredLinkedInAppUrl,
  getDisplayedLinkedInCallbackUrl,
  getLinkedInConnectStartUrl,
} from "@/lib/connections/linkedin-oauth";
import {
  META_FACEBOOK_OAUTH_SCOPES,
  META_OAUTH_SCOPES,
  getConfiguredMetaAppUrl,
  getDisplayedMetaCallbackUrl,
  getMetaConnectStartUrl,
} from "@/lib/connections/meta-oauth";
import {
  THREADS_OAUTH_SCOPES,
  getConfiguredThreadsConnectAppUrl,
  getDisplayedThreadsCallbackUrl,
  getThreadsConnectStartUrl,
} from "@/lib/connections/threads-oauth";
import {
  TIKTOK_OAUTH_SCOPES,
  getConfiguredTikTokConnectAppUrl,
  getDisplayedTikTokCallbackUrl,
  getTikTokConnectStartUrl,
} from "@/lib/connections/tiktok-oauth";
import {
  YOUTUBE_OAUTH_SCOPES,
  getConfiguredYouTubeAppUrl,
  getDisplayedYouTubeCallbackUrl,
  getYouTubeConnectStartUrl,
} from "@/lib/connections/youtube-oauth";
import {
  X_OAUTH_SCOPES,
  getConfiguredXAppUrl,
  getDisplayedXCallbackUrl,
  getXConnectStartUrl,
} from "@/lib/connections/x-oauth";

export const dynamic = "force-dynamic";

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

function getAvailabilityLabel(availability: "live" | "planned") {
  return availability === "live" ? "Live now" : "Coming next";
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
  const primaryXConnection = state.status === "ready" ? state.primaryXConnection : null;
  const xAppUrl = getConfiguredXAppUrl();
  const callbackUrl = getDisplayedXCallbackUrl();
  const xConnectStartUrl = getXConnectStartUrl();
  const linkedInAppUrl = getConfiguredLinkedInAppUrl();
  const linkedInCallbackUrl = getDisplayedLinkedInCallbackUrl();
  const linkedInConnectStartUrl = getLinkedInConnectStartUrl();
  const instagramAppUrl = getConfiguredInstagramAppUrl();
  const instagramCallbackUrl = getDisplayedInstagramCallbackUrl();
  const instagramConnectStartUrl = getInstagramConnectStartUrl();
  const metaAppUrl = getConfiguredMetaAppUrl();
  const metaCallbackUrl = getDisplayedMetaCallbackUrl();
  const metaConnectStartUrl = getMetaConnectStartUrl("facebook");
  const threadsAppUrl = getConfiguredThreadsConnectAppUrl();
  const threadsCallbackUrl = getDisplayedThreadsCallbackUrl();
  const threadsConnectStartUrl = getThreadsConnectStartUrl();
  const tikTokAppUrl = getConfiguredTikTokConnectAppUrl();
  const tikTokCallbackUrl = getDisplayedTikTokCallbackUrl();
  const tikTokConnectStartUrl = getTikTokConnectStartUrl();
  const youtubeAppUrl = getConfiguredYouTubeAppUrl();
  const youtubeCallbackUrl = getDisplayedYouTubeCallbackUrl();
  const youtubeConnectStartUrl = getYouTubeConnectStartUrl();
  const focusedAccount =
    state.status === "ready" && Number.isInteger(focusAccountId) && focusAccountId > 0
      ? state.items.find((account) => account.id === focusAccountId) ?? null
      : null;
  const livePlatformCount =
    state.status === "ready"
      ? state.platformCards.filter((card) => card.availability === "live").length
      : 0;
  const plannedPlatformCount =
    state.status === "ready"
      ? state.platformCards.filter((card) => card.availability === "planned").length
      : 0;
  const canManageConnections =
    state.status === "ready" ? canManageWorkspaceConnections(state.workspace.role) : false;
  const firstRunGuidance =
    state.status === "ready" && contentState?.status === "ready"
      ? getFirstRunGuidance({
          contentCount: contentState.items.length,
          connectionCount: state.summary.totalConnections,
        })
      : null;

  return (
    <main>
      <div className="shell workspace-page">
        <section className="hero">
          <div className="hero__content">
            <div className="hero__copy-wrap">
              <p className="hero__eyebrow">Connections</p>
              <h1 className="hero__title">Connect the accounts you publish to and keep them ready.</h1>
              <p className="hero__copy">
                This is where your workspace keeps every publishing account in one
                place, so your team can connect new channels, spot a needed reconnect,
                and stay ready before it is time to post.
              </p>
            </div>
            <div className="stats">
              <article className="stat">
                <p className="stat__title">Workspace</p>
                <p className="stat__value">
                  {state.status === "ready" ? state.workspace.name : "Waiting for setup"}
                </p>
                <p className="stat__copy">
                  {state.status === "ready"
                    ? `Primary owner: ${state.workspace.ownerName ?? state.workspace.ownerEmail}`
                    : "Start Postgres and seed the demo workspace to unlock connections."}
                </p>
              </article>
              <article className="stat">
                <p className="stat__title">Connected accounts</p>
                <p className="stat__value">
                  {state.status === "ready" ? state.summary.totalConnections : 0}
                </p>
                <p className="stat__copy">
                  See every account this workspace can publish through and keep the
                  labels clear for the rest of the team.
                </p>
              </article>
              <article className="stat">
                <p className="stat__title">Channels available</p>
                <p className="stat__value">{state.status === "ready" ? state.platformCards.length : 6}</p>
                <p className="stat__copy">
                  {primaryXConnection
                    ? `${primaryXConnection.accountLabel} is one of the accounts this workspace can use the next time you publish to X.`
                    : "You can manage X, LinkedIn, Instagram, Threads, Facebook, TikTok, and YouTube from the same workspace."}
                </p>
              </article>
            </div>
          </div>
          <nav className="nav" aria-label="Workspace navigation">
            <Link className="nav__link" href="/dashboard">
              Dashboard
            </Link>
            <Link className="nav__link" href="/ideas">
              Ideas
            </Link>
            <Link className="nav__link" href="/content">
              Content
            </Link>
            <Link className="nav__link" href="/publishing">
              Publishing
            </Link>
            <Link className="nav__link" href="/connections">
              Connections
            </Link>
          </nav>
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

        <section className="panel section split-layout">
          <article className="card form-card">
            <div>
              <p className="section__eyebrow">Connection Hub</p>
              <h2 className="section__title form-card__title">See which accounts are ready before you schedule a post.</h2>
            </div>
            <p className="card__copy">
              Each platform now has one home for its connect flow, saved accounts, and
              reconnect status. By the time you schedule a post, the account picture
              should already be obvious.
            </p>
            <div className="content-library__summary">
              <span className="content-summary-pill">
                Platforms {state.status === "ready" ? state.summary.configuredPlatforms : 0}
              </span>
              <span className="content-summary-pill content-summary-pill--ready">
                Live {livePlatformCount}
              </span>
              <span className="content-summary-pill">
                Planned {plannedPlatformCount}
              </span>
              <span className="content-summary-pill content-summary-pill--archived">
                Needs attention {state.status === "ready" ? state.summary.needsAttention : 0}
              </span>
            </div>
            <div className="metadata-grid connection-config-grid">
              <p className="table__subcopy">
                Configured platforms: {state.status === "ready" ? state.summary.configuredPlatforms : 0}
              </p>
              <p className="table__subcopy">
                Needs attention: {state.status === "ready" ? state.summary.needsAttention : 0}
              </p>
              <p className="table__subcopy">
                Active connections: {state.status === "ready" ? state.summary.activeConnections : 0}
              </p>
            </div>
            <div className="content-workbench__stats">
              <article className="content-mini-card">
                <p className="section__eyebrow">What is live</p>
                <p className="content-mini-card__value">X, LinkedIn, Instagram, Threads, TikTok, YouTube</p>
                <p className="table__subcopy">
                  These channels are ready for real connection flows inside the same workspace.
                </p>
              </article>
              <article className="content-mini-card">
                <p className="section__eyebrow">Meta today</p>
                <p className="content-mini-card__value">Facebook Pages and Threads live in the same account picture</p>
                <p className="table__subcopy">
                  Facebook Pages and Threads stay grouped in one place so the team can manage them together.
                </p>
              </article>
            </div>
            <details className="editor-panel compact-form">
              <summary className="editor-panel__summary">Integration details</summary>
              <div className="metadata-grid connection-config-grid">
                <p className="table__subcopy">X app URL: {xAppUrl}</p>
                <p className="table__subcopy">X callback URL: {callbackUrl}</p>
                <p className="table__subcopy">X scopes: {X_OAUTH_SCOPES.join(", ")}</p>
                <p className="table__subcopy">LinkedIn app URL: {linkedInAppUrl}</p>
                <p className="table__subcopy">LinkedIn callback URL: {linkedInCallbackUrl}</p>
                <p className="table__subcopy">LinkedIn scopes: {LINKEDIN_OAUTH_SCOPES.join(", ")}</p>
                <p className="table__subcopy">Instagram app URL: {instagramAppUrl}</p>
                <p className="table__subcopy">Instagram callback URL: {instagramCallbackUrl}</p>
                <p className="table__subcopy">Instagram scopes: {INSTAGRAM_OAUTH_SCOPES.join(", ")}</p>
                <p className="table__subcopy">Meta app URL: {metaAppUrl}</p>
                <p className="table__subcopy">Meta callback URL: {metaCallbackUrl}</p>
                <p className="table__subcopy">Facebook scopes: {META_FACEBOOK_OAUTH_SCOPES.join(", ")}</p>
                <p className="table__subcopy">Full Meta scopes: {META_OAUTH_SCOPES.join(", ")}</p>
                <p className="table__subcopy">Threads app URL: {threadsAppUrl}</p>
                <p className="table__subcopy">Threads callback URL: {threadsCallbackUrl}</p>
                <p className="table__subcopy">Threads scopes: {THREADS_OAUTH_SCOPES.join(", ")}</p>
                <p className="table__subcopy">TikTok app URL: {tikTokAppUrl}</p>
                <p className="table__subcopy">TikTok callback URL: {tikTokCallbackUrl}</p>
                <p className="table__subcopy">TikTok scopes: {TIKTOK_OAUTH_SCOPES.join(", ")}</p>
                <p className="table__subcopy">YouTube app URL: {youtubeAppUrl}</p>
                <p className="table__subcopy">YouTube callback URL: {youtubeCallbackUrl}</p>
                <p className="table__subcopy">YouTube scopes: {YOUTUBE_OAUTH_SCOPES.join(", ")}</p>
                <p className="table__subcopy">
                  Provider-specific callback hosts like Meta and YouTube can use their own `*_APP_URL`
                  values while start routes still use the default `APP_URL`.
                </p>
              </div>
            </details>
            <div className="content-card__actions">
              <div className="action-cluster">
                {canManageConnections ? (
                  <Link className="button" href={xConnectStartUrl}>
                    {primaryXConnection ? "Reconnect X" : "Connect X"}
                  </Link>
                ) : (
                  <span aria-disabled="true" className="button--disabled">
                    Connection changes are owner-only
                  </span>
                )}
                <Link className="button--ghost" href="/publishing">
                  Open publishing history
                </Link>
              </div>
              {!canManageConnections ? (
                <div className="empty-state" style={{ marginTop: "1rem" }}>
                  <p className="table__copy">
                    Members can review connected accounts here, but only workspace owners can connect,
                    reconnect, or relabel the shared accounts the team publishes through.
                  </p>
                </div>
              ) : null}
            </div>
          </article>

          <article className="panel section">
            <div>
              <p className="section__eyebrow">Platform Cards</p>
              <h2 className="section__title form-card__title">Review each platform and the accounts connected to it.</h2>
            </div>
            {state.status !== "ready" ? (
              <div className="empty-state">
                <p className="table__copy">{state.message}</p>
              </div>
            ) : (
              <div className="platform-grid">
                {state.platformCards.map((card) => (
                  <article className="card platform-card" key={card.platform}>
                    <div className="platform-card__header">
                      <div>
                        <p className="section__eyebrow">{card.label}</p>
                        <h3 className="card__title">{card.headline}</h3>
                        <p className="table__subcopy">{card.description}</p>
                      </div>
                      <div className="platform-card__meta">
                        <span className={`status-pill status-pill--${card.status}`}>
                          {card.statusLabel}
                        </span>
                        <span className={`availability-chip availability-chip--${card.availability}`}>
                          {getAvailabilityLabel(card.availability)}
                        </span>
                      </div>
                    </div>
                    <div className="content-card__meta">
                      <span className="chip">
                        Accounts {card.accounts.length}
                      </span>
                      <span className="chip">
                        {card.availability === "live" ? "OAuth active" : "Product scaffolding"}
                      </span>
                    </div>
                    {card.accounts.length > 0 ? (
                      <div className="list-stack">
                        {card.accounts.map((account) => (
                          <div className="attempt-panel attempt-panel--account" key={account.id}>
                            <p className="attempt-panel__title">{account.accountLabel}</p>
                            {focusedAccount?.id === account.id ? (
                              <div className="action-row">
                                <p className="table__subcopy">
                                  This is the account that opened Connections from Publishing.
                                </p>
                                <Link
                                  className="button--ghost"
                                  href={getReconnectHref({
                                    platform: account.platform,
                                    xConnectStartUrl,
                                    linkedInConnectStartUrl,
                                    instagramConnectStartUrl,
                                    metaConnectStartUrl,
                                    threadsConnectStartUrl,
                                    tikTokConnectStartUrl,
                                    youtubeConnectStartUrl,
                                  })}
                                >
                                  Reconnect now
                                </Link>
                              </div>
                            ) : null}
                            <p className="table__subcopy">
                              Custom label for scheduling. The real destination stays{" "}
                              {account.platformHandle ?? account.platformDisplayName ?? account.platformAccountId}.
                            </p>
                            <div className="metadata-grid">
                              <p className="table__subcopy">
                                Handle: {account.platformHandle ?? account.platformDisplayName ?? "Not set"}
                              </p>
                              <p className="table__subcopy">
                                Platform ID: {account.platformAccountId}
                              </p>
                              <p className="table__subcopy">
                                Account status: {account.status}
                              </p>
                              <p className="table__subcopy">
                                Auth status: {account.authorizationStatus}
                              </p>
                              <p className="table__subcopy">
                                Last validated: {formatDate(account.lastValidatedAt)}
                              </p>
                              <p className="table__subcopy">
                                Updated: {formatDate(account.updatedAt)}
                              </p>
                              <p className="table__subcopy">
                                Access token: {account.hasAccessToken ? "stored" : "missing"}
                              </p>
                              <p className="table__subcopy">
                                Refresh token: {account.hasRefreshToken ? "stored" : "missing"}
                              </p>
                              <p className="table__subcopy">
                                Token expires: {formatDate(account.tokenExpiresAt)}
                              </p>
                            </div>
                            <details
                              className="editor-panel"
                              open={focusAccountId === account.id}
                            >
                              <summary className="editor-panel__summary">Rename label</summary>
                              {canManageConnections ? (
                                <form action={renameConnectedAccount} className="compact-form form-stack">
                                  <input name="accountId" type="hidden" value={account.id} />
                                  <label className="field">
                                    <span className="field__label">Custom label</span>
                                    <input
                                      className="field__input"
                                      defaultValue={account.accountLabel}
                                      maxLength={255}
                                      name="userLabel"
                                      placeholder="myrand4acct"
                                      type="text"
                                    />
                                  </label>
                                  {feedback === "error" &&
                                  focusAccountId === account.id &&
                                  activeForm === "rename" ? (
                                    <p className="form-feedback form-feedback--error">{message}</p>
                                  ) : null}
                                  <div className="action-row">
                                    <button className="button" type="submit">
                                      Save label
                                    </button>
                                    <p className="table__subcopy">
                                      Use the name you want to see later in the scheduler dropdown.
                                    </p>
                                  </div>
                                </form>
                              ) : (
                                <p className="table__subcopy">
                                  Only workspace owners can relabel or reconnect shared publishing accounts.
                                </p>
                              )}
                            </details>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="empty-state empty-state--subtle">
                        <p className="table__copy">
                          {card.platform === "facebook"
                            ? "No Facebook Pages are linked yet. Connect a Meta account that manages at least one Page to use Facebook publishing."
                            : card.platform === "instagram"
                              ? "No Instagram professional accounts are linked yet. Connect a business or creator account directly through Instagram Login to use Instagram publishing."
                            : card.platform === "threads"
                                ? "No Threads profiles are linked yet. Connect a Threads account to use Threads publishing."
                              : card.platform === "tiktok"
                                ? "No TikTok creator accounts are linked yet. Connect one here so the direct video publishing slice can reuse a real creator token."
                              : card.platform === "youtube"
                                ? "No YouTube channels are linked yet. Connect a YouTube channel here before the video-upload publishing slice lands."
                              : "No linked accounts yet for this platform."}
                        </p>
                      </div>
                    )}
                    <div className="platform-card__footer">
                      {card.actionDisabled ? (
                        <span aria-disabled="true" className="button--disabled">
                          {card.actionLabel}
                        </span>
                      ) : (
                        canManageConnections ? (
                          <Link
                            className="button"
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
                            {card.actionLabel}
                          </Link>
                        ) : (
                          <span aria-disabled="true" className="button--disabled">
                            {card.actionLabel}
                          </span>
                        )
                      )}
                      <p className="table__subcopy platform-card__footnote">
                        {card.availability === "live"
                          ? "This flow is active now and can store real tokens in the workspace."
                          : "This card is intentional product scaffolding while the live OAuth flow is still being built."}
                      </p>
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
