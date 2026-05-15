import Link from "next/link";
import type { CSSProperties } from "react";
import { redirect } from "next/navigation";

import {
  markAllNotificationsRead,
  markNotificationRead,
  markNotificationUnread,
  reopenNotification,
  resolveAllNotifications,
  resolveNotification,
} from "./actions";
import { getCurrentSession } from "@/lib/auth/session";
import { requireCurrentUserWorkspaceAccess } from "@/lib/db/workspace";
import {
  formatNotificationRelativeTime,
  getNotificationCategoryLabel,
  getNotificationFilter,
  getWorkspaceNotificationsState,
} from "@/lib/notifications";
import { getSingleSearchParam, type RouteSearchParams } from "@/lib/navigation/search-params";
import {
  getWorkspaceAccentTheme,
  getWorkspaceInitials,
} from "@/lib/workspaces/settings";

export const dynamic = "force-dynamic";

type NotificationsPageProps = {
  searchParams?: Promise<RouteSearchParams>;
};

const FILTER_ITEMS = [
  { id: "all", label: "All follow-up" },
  { id: "publishing", label: "Publishing" },
  { id: "accounts", label: "Accounts" },
  { id: "invites", label: "Invites" },
  { id: "team", label: "Team" },
  { id: "review", label: "Review" },
] as const;

const GROUP_PAGE_SIZE = 5;

function buildNotificationsHref(filter: (typeof FILTER_ITEMS)[number]["id"]) {
  return filter === "all" ? "/notifications" : `/notifications?filter=${filter}`;
}

function buildExpandHref(
  filter: string,
  currentExpanded: Set<string>,
  groupId: string,
) {
  const expanded = new Set(currentExpanded);
  expanded.add(groupId);
  const params = new URLSearchParams();

  if (filter !== "all") {
    params.set("filter", filter);
  }

  params.set("expand", Array.from(expanded).join(","));
  return `/notifications?${params.toString()}`;
}

function getResolvedLabel(resolvedAt: Date | null, now: Date) {
  if (!resolvedAt) {
    return null;
  }

  return `Resolved ${formatNotificationRelativeTime(now, resolvedAt)}`;
}

export default async function NotificationsPage({
  searchParams,
}: NotificationsPageProps) {
  const session = await getCurrentSession();

  if (!session) {
    redirect("/login?redirectTo=%2Fnotifications");
  }

  const resolvedSearchParams = (await searchParams) ?? {};
  const activeFilter = getNotificationFilter(
    getSingleSearchParam(resolvedSearchParams, "filter"),
  );
  const expandedGroups = new Set(
    (getSingleSearchParam(resolvedSearchParams, "expand") ?? "").split(",").filter(Boolean),
  );
  const workspaceAccess = await requireCurrentUserWorkspaceAccess();
  const notificationsState = await getWorkspaceNotificationsState();
  const now = new Date();
  const accentTheme = getWorkspaceAccentTheme(workspaceAccess.accentToken);
  const identityStyle = {
    "--workspace-accent-badge-background": accentTheme.badgeBackground,
    "--workspace-accent-badge-border": accentTheme.badgeBorder,
    "--workspace-accent-badge-foreground": accentTheme.badgeForeground,
    "--workspace-accent-surface-border": accentTheme.surfaceBorder,
  } as CSSProperties;
  const visibleGroups =
    activeFilter === "all"
      ? notificationsState.groups
      : notificationsState.groups.filter((group) => group.id === activeFilter);
  const visibleResolvedGroups =
    activeFilter === "all"
      ? notificationsState.resolvedGroups
      : notificationsState.resolvedGroups.filter((group) => group.id === activeFilter);

  return (
    <main>
      <div className="shell notifications-page">
        <header className="notifications-page__header" style={identityStyle}>
          <div className="notifications-page__identity">
            <span className="workspace-action-identity" style={identityStyle}>
              {workspaceAccess.logoMediaAssetId ? (
                <img
                  alt=""
                  aria-hidden="true"
                  className="workspace-action-identity__logo"
                  src={`/api/media/${workspaceAccess.logoMediaAssetId}`}
                />
              ) : (
                <span aria-hidden="true" className="workspace-action-identity__badge">
                  {getWorkspaceInitials(workspaceAccess.name)}
                </span>
              )}
              <span className="workspace-action-identity__copy">
                <span className="workspace-action-identity__name">{workspaceAccess.name}</span>
              </span>
            </span>
          </div>
          <p className="notifications-page__eyebrow">Follow-up</p>
          <h1 className="notifications-page__title">Notifications</h1>
          <p className="notifications-page__subtitle">
            One place to clear the account, publishing, approval, and invite follow-up that still needs attention.
          </p>
        </header>

        <nav aria-label="Notification filters" className="notifications-page__filters">
          <div className="notifications-page__filter-row">
            <div className="notifications-page__filter-list">
              {FILTER_ITEMS.map((item) => (
                <Link
                  aria-current={activeFilter === item.id ? "page" : undefined}
                  className={`notifications-filter ${activeFilter === item.id ? "notifications-filter--active" : ""}`}
                  href={buildNotificationsHref(item.id)}
                  key={item.id}
                >
                  {item.label}
                </Link>
              ))}
            </div>
            <div className="notifications-page__bulk-actions">
              {notificationsState.unreadCount > 0 &&
              visibleGroups.some((group) => group.items.some((item) => !item.isRead)) ? (
                <form action={markAllNotificationsRead}>
                  <input name="filter" type="hidden" value={activeFilter} />
                  {visibleGroups.flatMap((group) =>
                    group.items
                      .filter((item) => !item.isRead)
                      .map((item) => (
                        <input
                          key={item.notificationKey}
                          name="notificationKey"
                          type="hidden"
                          value={item.notificationKey}
                        />
                      )),
                  )}
                  {visibleGroups.flatMap((group) =>
                    group.items
                      .filter((item) => !item.isRead)
                      .map((item) => (
                        <input
                          key={`${item.notificationKey}-kind`}
                          name="notificationKind"
                          type="hidden"
                          value={item.notificationKind}
                        />
                      )),
                  )}
                  <button className="button--ghost notifications-page__bulk-action" type="submit">
                    Mark all read
                  </button>
                </form>
              ) : null}
              {visibleGroups.length > 0 ? (
                <form action={resolveAllNotifications}>
                  <input name="filter" type="hidden" value={activeFilter} />
                  {visibleGroups.flatMap((group) =>
                    group.items.map((item) => (
                      <input
                        key={item.notificationKey}
                        name="notificationKey"
                        type="hidden"
                        value={item.notificationKey}
                      />
                    )),
                  )}
                  {visibleGroups.flatMap((group) =>
                    group.items.map((item) => (
                      <input
                        key={`${item.notificationKey}-kind`}
                        name="notificationKind"
                        type="hidden"
                        value={item.notificationKind}
                      />
                    )),
                  )}
                  <button className="button--ghost notifications-page__bulk-action" type="submit">
                    Resolve all
                  </button>
                </form>
              ) : null}
            </div>
          </div>
        </nav>

        {visibleGroups.length === 0 ? (
          <section className="notifications-empty-state">
            <p className="section-header__eyebrow">All clear</p>
            <h2 className="section-header__title">Nothing needs attention right now</h2>
            <p className="section-header__subtitle notifications-empty-state__subtitle">
              New failures, reconnect issues, or invite follow-up will show up here automatically.
            </p>
          </section>
        ) : (
          <div className="notifications-groups">
            {visibleGroups.map((group) => {
              const isExpanded = expandedGroups.has(group.id);
              const displayItems = isExpanded
                ? group.items
                : group.items.slice(0, GROUP_PAGE_SIZE);
              const hiddenCount = group.items.length - displayItems.length;

              return (
              <section className="panel notifications-group" key={group.id}>
                <div className="section-header notifications-group__header">
                  <div className="section-header__copy">
                    <p className="section-header__eyebrow">
                      {getNotificationCategoryLabel(group.id)}
                    </p>
                    <h2 className="section-header__title notifications-group__title">
                      {group.title}
                    </h2>
                    <p className="section-header__subtitle">{group.description}</p>
                  </div>
                  <span className="notifications-group__count">
                    {group.totalCount} open
                  </span>
                </div>

                <div className="notifications-group__list">
                  {displayItems.map((item) => (
                    <article
                      className={`notifications-card ${item.isRead ? "notifications-card--read" : ""}`}
                      key={item.id}
                    >
                      <div className="notifications-card__row">
                        <div className="notifications-card__content">
                          <div className="notifications-card__headline">
                            <span
                              className={`notifications-card__tone notifications-card__tone--${item.tone}`}
                            >
                              {item.tone === "critical" ? "Critical" : "Needs follow-up"}
                            </span>
                            <h3 className="notifications-card__title">{item.title}</h3>
                          </div>
                          <p className="notifications-card__copy">
                            {item.copy}
                            {item.activityLabel ? (
                              <span className="notifications-card__timestamp"> · {item.activityLabel}</span>
                            ) : null}
                            <span className="notifications-card__count"> · {item.count} item{item.count === 1 ? "" : "s"}</span>
                          </p>
                        </div>
                        <div className="notifications-card__actions">
                          <Link className="notifications-card__cta" href={item.href}>
                            {item.ctaLabel}
                          </Link>
                          {item.isRead ? (
                            <form action={markNotificationUnread}>
                              <input name="notificationKey" type="hidden" value={item.notificationKey} />
                              <input name="filter" type="hidden" value={activeFilter} />
                              <button className="button--ghost notifications-card__btn" type="submit">
                                Mark unread
                              </button>
                            </form>
                          ) : (
                            <form action={markNotificationRead}>
                              <input name="notificationKey" type="hidden" value={item.notificationKey} />
                              <input name="notificationKind" type="hidden" value={item.notificationKind} />
                              <input name="filter" type="hidden" value={activeFilter} />
                              <button className="button--ghost notifications-card__btn" type="submit">
                                Mark read
                              </button>
                            </form>
                          )}
                          <form action={resolveNotification}>
                            <input name="notificationKey" type="hidden" value={item.notificationKey} />
                            <input name="notificationKind" type="hidden" value={item.notificationKind} />
                            <input name="filter" type="hidden" value={activeFilter} />
                            <button className="button notifications-card__btn" type="submit">
                              Resolve
                            </button>
                          </form>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>

                {hiddenCount > 0 ? (
                  <Link
                    className="notifications-group__show-more"
                    href={buildExpandHref(activeFilter, expandedGroups, group.id)}
                  >
                    Show {hiddenCount} more notification{hiddenCount === 1 ? "" : "s"}
                  </Link>
                ) : null}
              </section>
              );
            })}
          </div>
        )}

        {visibleResolvedGroups.length > 0 ? (
          <div className="notifications-groups">
            {visibleResolvedGroups.map((group) => {
              const resolvedKey = `${group.id}-resolved`;
              const isResolvedExpanded = expandedGroups.has(resolvedKey);
              const resolvedDisplayItems = isResolvedExpanded
                ? group.items
                : group.items.slice(0, GROUP_PAGE_SIZE);
              const resolvedHiddenCount = group.items.length - resolvedDisplayItems.length;

              return (
              <section className="panel notifications-group" key={resolvedKey}>
                <div className="section-header notifications-group__header">
                  <div className="section-header__copy">
                    <p className="section-header__eyebrow">Resolved</p>
                    <h2 className="section-header__title notifications-group__title">
                      {group.title}
                    </h2>
                    <p className="section-header__subtitle">
                      These notifications were resolved for this workspace and will stay out of the active attention feed until the underlying issue changes.
                    </p>
                  </div>
                  <span className="notifications-group__count">{group.items.length} saved</span>
                </div>
                <div className="notifications-group__list">
                  {resolvedDisplayItems.map((item) => (
                    <article className="notifications-card notifications-card--read" key={item.id}>
                      <div className="notifications-card__row">
                        <div className="notifications-card__content">
                          <div className="notifications-card__headline">
                            <span className="notifications-card__tone notifications-card__tone--warning">
                              Resolved
                            </span>
                            <h3 className="notifications-card__title">{item.title}</h3>
                          </div>
                          <p className="notifications-card__copy">
                            {item.copy}
                            {getResolvedLabel(item.resolvedAt, now) ? (
                              <span className="notifications-card__timestamp"> · {getResolvedLabel(item.resolvedAt, now)}</span>
                            ) : null}
                            <span className="notifications-card__count"> · {item.count} item{item.count === 1 ? "" : "s"}</span>
                          </p>
                        </div>
                        <div className="notifications-card__actions">
                          <Link className="notifications-card__cta" href={item.href}>
                            {item.ctaLabel}
                          </Link>
                          <form action={reopenNotification}>
                            <input name="notificationKey" type="hidden" value={item.notificationKey} />
                            <input name="notificationKind" type="hidden" value={item.notificationKind} />
                            <input name="filter" type="hidden" value={activeFilter} />
                            <button className="button--ghost notifications-card__btn" type="submit">
                              Reopen
                            </button>
                          </form>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>

                {resolvedHiddenCount > 0 ? (
                  <Link
                    className="notifications-group__show-more"
                    href={buildExpandHref(activeFilter, expandedGroups, resolvedKey)}
                  >
                    Show {resolvedHiddenCount} more resolved notification{resolvedHiddenCount === 1 ? "" : "s"}
                  </Link>
                ) : null}
              </section>
              );
            })}
          </div>
        ) : null}
      </div>
    </main>
  );
}
