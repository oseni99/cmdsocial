"use client";

import { useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { SignOutButton } from "@clerk/nextjs";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { createWorkspace, switchWorkspace } from "@/app/workspace/actions";
import { isPublicExperiencePath } from "@/lib/routing/public-experience";
import {
  getWorkspaceAccentTheme,
  getWorkspaceInitials,
  WORKSPACE_NAME_MAX_LENGTH,
  WORKSPACE_NAME_MIN_LENGTH,
  type WorkspaceAccentToken,
  type WorkspaceRole,
} from "@/lib/workspaces/settings";

type WorkspaceLink = {
  id: number;
  name: string;
  accentToken: WorkspaceAccentToken;
  timezone: string;
  logoMediaAssetId: number | null;
  role: WorkspaceRole;
  isActive: boolean;
};

type ShellVisibilityProps = {
  children: ReactNode;
  hasSession: boolean;
  unreadNotificationsCount: number;
  workspaces: WorkspaceLink[];
};

const APP_NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: "dashboard" },
  { href: "/notifications", label: "Notifications", icon: "notifications" },
  { href: "/content", label: "Content", icon: "content" },
  { href: "/calendar", label: "Calendar", icon: "calendar" },
  { href: "/publishing", label: "Publishing", icon: "publishing" },
  { href: "/connections", label: "Connections", icon: "connections" },
] as const;

function NavIcon({
  icon,
}: {
  icon:
    | "dashboard"
    | "notifications"
    | "content"
    | "calendar"
    | "publishing"
    | "connections"
    | "settings";
}) {
  switch (icon) {
    case "dashboard":
      return (
        <svg fill="none" viewBox="0 0 20 20">
          <path
            d="M4.75 4.75H9V9H4.75V4.75ZM11 4.75H15.25V7.5H11V4.75ZM11 9.5H15.25V15.25H11V9.5ZM4.75 11H9V15.25H4.75V11Z"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.5"
          />
        </svg>
      );
    case "notifications":
      return (
        <svg fill="none" viewBox="0 0 20 20">
          <path
            d="M10 4.25C7.93 4.25 6.25 5.93 6.25 8V9.95C6.25 10.46 6.11 10.96 5.84 11.39L5 12.75H15L14.16 11.39C13.89 10.96 13.75 10.46 13.75 9.95V8C13.75 5.93 12.07 4.25 10 4.25Z"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.5"
          />
          <path
            d="M8.5 14.25C8.76 15.06 9.31 15.5 10 15.5C10.69 15.5 11.24 15.06 11.5 14.25"
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="1.5"
          />
        </svg>
      );
    case "content":
      return (
        <svg fill="none" viewBox="0 0 20 20">
          <path
            d="M6 4.75H11.75L14 7V15.25H6V4.75Z"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.5"
          />
          <path
            d="M11.5 4.75V7.25H14"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.5"
          />
          <path
            d="M8 10H12M8 12.75H12"
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="1.5"
          />
        </svg>
      );
    case "calendar":
      return (
        <svg fill="none" viewBox="0 0 20 20">
          <path
            d="M5.25 15.25H14.75C15.3023 15.25 15.75 14.8023 15.75 14.25V6.75C15.75 6.19772 15.3023 5.75 14.75 5.75H5.25C4.69772 5.75 4.25 6.19772 4.25 6.75V14.25C4.25 14.8023 4.69772 15.25 5.25 15.25Z"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.5"
          />
          <path
            d="M6.25 4.75V6.25M13.75 4.75V6.25M4.25 8.5H15.75"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.5"
          />
          <circle cx="8" cy="11" r="0.75" fill="currentColor" />
          <circle cx="10" cy="11" r="0.75" fill="currentColor" />
          <circle cx="12" cy="11" r="0.75" fill="currentColor" />
          <circle cx="8" cy="13.25" r="0.75" fill="currentColor" />
        </svg>
      );
    case "publishing":
      return (
        <svg fill="none" viewBox="0 0 20 20">
          <path
            d="M5 6.5H15M6.25 4.75V8.25M13.75 4.75V8.25M5.25 15.25H14.75C15.3023 15.25 15.75 14.8023 15.75 14.25V6.75C15.75 6.19772 15.3023 5.75 14.75 5.75H5.25C4.69772 5.75 4.25 6.19772 4.25 6.75V14.25C4.25 14.8023 4.69772 15.25 5.25 15.25Z"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.5"
          />
        </svg>
      );
    case "connections":
      return (
        <svg fill="none" viewBox="0 0 20 20">
          <path
            d="M8 12L12 8M6.75 8.5L5.5 9.75C4.5335 10.7165 4.5335 12.2835 5.5 13.25C6.4665 14.2165 8.0335 14.2165 9 13.25L10.25 12M9.75 8L11 6.75C11.9665 5.7835 13.5335 5.7835 14.5 6.75C15.4665 7.7165 15.4665 9.2835 14.5 10.25L13.25 11.5"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.5"
          />
        </svg>
      );
    case "settings":
      return (
        <svg fill="none" viewBox="0 0 20 20">
          <path
            d="M10 3.9L11.02 5.1L12.62 4.92L13.22 6.43L14.72 7.02L14.54 8.62L15.75 9.64L14.54 10.66L14.72 12.26L13.22 12.85L12.62 14.36L11.02 14.18L10 15.4L8.98 14.18L7.38 14.36L6.78 12.85L5.28 12.26L5.46 10.66L4.25 9.64L5.46 8.62L5.28 7.02L6.78 6.43L7.38 4.92L8.98 5.1L10 3.9Z"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.5"
          />
          <circle cx="10" cy="9.64" r="2.15" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      );
  }
}

function LogoutIcon() {
  return (
    <svg fill="none" viewBox="0 0 16 16">
      <path
        d="M6.25 3.75H4.75C4.19772 3.75 3.75 4.19772 3.75 4.75V11.25C3.75 11.8023 4.19772 12.25 4.75 12.25H6.25"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.4"
      />
      <path
        d="M9.25 5.25L12 8L9.25 10.75"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.4"
      />
      <path
        d="M12 8H6.5"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.4"
      />
    </svg>
  );
}

function isNavItemActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function getWorkspaceRedirectPath(pathname: string) {
  const topLevelPaths = [
    "/dashboard",
    "/notifications",
    "/content",
    "/calendar",
    "/publishing",
    "/connections",
    "/settings",
  ] as const;

  for (const path of topLevelPaths) {
    if (pathname === path || pathname.startsWith(`${path}/`)) {
      return path;
    }
  }

  return "/dashboard";
}

function getWorkspaceDisplayName(name: string | null | undefined) {
  const trimmedName = name?.trim();
  return trimmedName ? trimmedName : "Workspace";
}

function getWorkspaceIdentityStyle(accentToken: WorkspaceAccentToken): CSSProperties {
  const theme = getWorkspaceAccentTheme(accentToken);

  return {
    "--workspace-accent-badge-background": theme.badgeBackground,
    "--workspace-accent-badge-border": theme.badgeBorder,
    "--workspace-accent-badge-foreground": theme.badgeForeground,
    "--workspace-accent-surface-background": theme.surfaceBackground,
    "--workspace-accent-surface-border": theme.surfaceBorder,
  } as CSSProperties;
}

function useSidebarCollapsed() {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    const stored = localStorage.getItem("sidebar-collapsed");
    if (stored === "true") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- client-only preference; must not read localStorage in useState init (SSR mismatch)
      setCollapsed(true);
    }
  }, []);

  const toggle = () => {
    setCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem("sidebar-collapsed", String(next));
      return next;
    });
  };

  return [collapsed, toggle] as const;
}

export function ShellVisibility({
  children,
  hasSession,
  unreadNotificationsCount,
  workspaces,
}: ShellVisibilityProps) {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isCreatingWorkspace, setIsCreatingWorkspace] = useState(false);
  const [sidebarCollapsed, toggleSidebarCollapsed] = useSidebarCollapsed();
  const accountMenuRef = useRef<HTMLDetailsElement | null>(null);
  const activeWorkspace = workspaces.find((workspace) => workspace.isActive) ?? null;
  const activeWorkspaceName = getWorkspaceDisplayName(activeWorkspace?.name);

  const activeWorkspaceAccentToken = activeWorkspace?.accentToken ?? "spruce";
  const activeWorkspaceInitials = getWorkspaceInitials(activeWorkspaceName);
  const workspaceRedirectPath = getWorkspaceRedirectPath(pathname);

  useEffect(() => {
    // Reset UI state on navigation
    /* eslint-disable react-hooks/set-state-in-effect -- intentional resets when the route changes */
    setMobileMenuOpen(false);
    setIsCreatingWorkspace(false);
    /* eslint-enable react-hooks/set-state-in-effect */
    accountMenuRef.current?.removeAttribute("open");
  }, [pathname]);

  if (isPublicExperiencePath(pathname)) {
    return <>{children}</>;
  }

  if (!hasSession) {
    return <>{children}</>;
  }

  return (
    <div className="app-layout" data-sidebar-collapsed={sidebarCollapsed ? "" : undefined}>
      <button
        aria-hidden={!mobileMenuOpen}
        className={`app-sidebar__backdrop ${mobileMenuOpen ? "app-sidebar__backdrop--visible" : ""}`}
        onClick={() => setMobileMenuOpen(false)}
        tabIndex={mobileMenuOpen ? 0 : -1}
        type="button"
      />

      <aside
        className={`app-sidebar ${mobileMenuOpen ? "app-sidebar--open" : ""}${sidebarCollapsed ? " app-sidebar--collapsed" : ""}`}
        id="primary-sidebar"
      >
        <div className="app-sidebar__top">
          <div className="app-sidebar__workspace-switcher">
            <details className="app-sidebar__account-menu" ref={accountMenuRef}>
              <summary
                className="app-sidebar__account-summary"
                style={getWorkspaceIdentityStyle(activeWorkspaceAccentToken)}
              >
                {activeWorkspace?.logoMediaAssetId ? (
                  <img
                    alt=""
                    aria-hidden="true"
                    className="app-sidebar__account-logo"
                    src={`/api/media/${activeWorkspace.logoMediaAssetId}`}
                  />
                ) : (
                  <span aria-hidden="true" className="app-sidebar__account-badge">
                    {activeWorkspaceInitials}
                  </span>
                )}
                <span className="app-sidebar__account-copy">
                  <span className="app-sidebar__account-name">{activeWorkspaceName}</span>
                </span>
                <span aria-hidden="true" className="app-sidebar__account-chevron">
                  <svg fill="none" viewBox="0 0 16 16">
                    <path
                      d="M4.25 6.5L8 10.25L11.75 6.5"
                      stroke="currentColor"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="1.4"
                    />
                  </svg>
                </span>
              </summary>
              <div className="app-sidebar__account-popover">
                <div className="app-sidebar__workspace-list">
                  {workspaces.map((workspace) => {
                    const workspaceName = getWorkspaceDisplayName(workspace.name);
                    const badgeLetter = getWorkspaceInitials(workspaceName);

                    const identityStyle = getWorkspaceIdentityStyle(workspace.accentToken);

                    if (workspace.isActive) {
                      return (
                        <div
                          className="app-sidebar__workspace-row app-sidebar__workspace-row--active"
                          key={workspace.id}
                          style={identityStyle}
                        >
                          {workspace.logoMediaAssetId ? (
                            <img
                              alt=""
                              aria-hidden="true"
                              className="app-sidebar__workspace-logo"
                              src={`/api/media/${workspace.logoMediaAssetId}`}
                            />
                          ) : (
                            <span aria-hidden="true" className="app-sidebar__workspace-badge">
                              {badgeLetter}
                            </span>
                          )}
                          <span className="app-sidebar__workspace-label">{workspaceName}</span>
                          <span aria-hidden="true" className="app-sidebar__workspace-check">
                            <svg fill="none" viewBox="0 0 16 16">
                              <path
                                d="M3.75 8.25L6.5 11L12.25 5.25"
                                stroke="currentColor"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth="1.5"
                              />
                            </svg>
                          </span>
                        </div>
                      );
                    }

                    return (
                      <form action={switchWorkspace} key={workspace.id}>
                        <input name="workspaceId" type="hidden" value={workspace.id} />
                        <input name="redirectTo" type="hidden" value={workspaceRedirectPath} />
                        <button
                          className="app-sidebar__workspace-row"
                          onClick={() => accountMenuRef.current?.removeAttribute("open")}
                          style={identityStyle}
                          type="submit"
                        >
                          {workspace.logoMediaAssetId ? (
                            <img
                              alt=""
                              aria-hidden="true"
                              className="app-sidebar__workspace-logo"
                              src={`/api/media/${workspace.logoMediaAssetId}`}
                            />
                          ) : (
                            <span aria-hidden="true" className="app-sidebar__workspace-badge">
                              {badgeLetter}
                            </span>
                          )}
                          <span className="app-sidebar__workspace-label">{workspaceName}</span>
                        </button>
                      </form>
                    );
                  })}
                </div>
                <div aria-hidden="true" className="app-sidebar__account-divider" />
                <div className="app-sidebar__account-group">
                  <button
                    className="app-sidebar__account-action app-sidebar__account-action--create"
                    onClick={() => {
                      setIsCreatingWorkspace(true);
                      accountMenuRef.current?.removeAttribute("open");
                    }}
                    type="button"
                  >
                    <span aria-hidden="true" className="app-sidebar__account-action-icon">
                      <svg fill="none" viewBox="0 0 16 16">
                        <path
                          d="M8 3.25V12.75M3.25 8H12.75"
                          stroke="currentColor"
                          strokeLinecap="round"
                          strokeWidth="1.4"
                        />
                      </svg>
                    </span>
                    <span>Create workspace</span>
                  </button>
                </div>
              </div>
            </details>
          </div>
          <button
            aria-label="Close navigation"
            className="app-sidebar__close"
            onClick={() => setMobileMenuOpen(false)}
            type="button"
          >
            Close
          </button>
        </div>

        <nav aria-label="Primary app navigation" className="app-sidebar__nav">
          {APP_NAV_ITEMS.map((item) => (
            <Link
              aria-current={isNavItemActive(pathname, item.href) ? "page" : undefined}
              className="app-sidebar__nav-link"
              href={item.href}
              key={item.href}
              onClick={() => setMobileMenuOpen(false)}
              title={sidebarCollapsed ? item.label : undefined}
            >
              <span aria-hidden="true" className="app-sidebar__nav-icon">
                <NavIcon icon={item.icon} />
              </span>
              <span className="app-sidebar__nav-label">{item.label}</span>
              {item.href === "/notifications" && unreadNotificationsCount > 0 ? (
                <span className="app-sidebar__nav-badge">
                  {unreadNotificationsCount > 9 ? "9+" : unreadNotificationsCount}
                </span>
              ) : null}
            </Link>
          ))}
        </nav>

        <div className="app-sidebar__bottom">
          <div className="app-sidebar__utility-nav">
            <Link
              aria-current={isNavItemActive(pathname, "/settings") ? "page" : undefined}
              className="app-sidebar__utility-link"
              href="/settings"
              onClick={() => setMobileMenuOpen(false)}
            >
              <span aria-hidden="true" className="app-sidebar__utility-icon">
                <NavIcon icon="settings" />
              </span>
              <span>Settings</span>
            </Link>
            <SignOutButton redirectUrl="/login">
              <button className="app-sidebar__utility-link" type="button">
                <span aria-hidden="true" className="app-sidebar__utility-icon">
                  <LogoutIcon />
                </span>
                <span>Log out</span>
              </button>
            </SignOutButton>
            <button
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="app-sidebar__collapse-toggle"
              onClick={toggleSidebarCollapsed}
              type="button"
            >
              <span aria-hidden="true" className="app-sidebar__utility-icon">
                <svg fill="none" viewBox="0 0 16 16">
                  {sidebarCollapsed ? (
                    <path
                      d="M6 3.25L10.75 8L6 12.75"
                      stroke="currentColor"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="1.4"
                    />
                  ) : (
                    <path
                      d="M10 3.25L5.25 8L10 12.75"
                      stroke="currentColor"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="1.4"
                    />
                  )}
                </svg>
              </span>
              <span className="app-sidebar__nav-label">
                {sidebarCollapsed ? "Expand" : "Collapse"}
              </span>
            </button>
          </div>
        </div>
      </aside>

      <div className="app-shell-content">
        <header className="app-mobile-header">
          <button
            aria-controls="primary-sidebar"
            aria-expanded={mobileMenuOpen}
            aria-label="Open navigation"
            className="app-mobile-header__toggle"
            onClick={() => setMobileMenuOpen(true)}
            type="button"
          >
            Menu
          </button>
          <Link className="app-mobile-header__wordmark" href="/dashboard">
            CMD Social
          </Link>
        </header>
        {children}
      </div>
      {isCreatingWorkspace ? (
        <div aria-modal="true" className="app-shell-dialog" role="dialog">
          <button
            aria-label="Close workspace creation dialog"
            className="app-shell-dialog__backdrop"
            onClick={() => setIsCreatingWorkspace(false)}
            type="button"
          />
          <div className="app-shell-dialog__card">
            <form
              action={createWorkspace}
              className="app-sidebar__workspace-create-form app-sidebar__workspace-create-form--dialog"
            >
              <input name="redirectTo" type="hidden" value={workspaceRedirectPath} />
              <div className="app-shell-dialog__header">
                <h2 className="app-shell-dialog__title">New workspace</h2>
                <p className="app-shell-dialog__copy">
                  Choose a workspace name between {WORKSPACE_NAME_MIN_LENGTH} and {WORKSPACE_NAME_MAX_LENGTH} characters.
                </p>
              </div>
              <label className="app-sidebar__workspace-create-field">
                <span className="app-sidebar__workspace-create-label">Workspace name</span>
                <input
                  autoFocus
                  className="app-sidebar__workspace-create-input"
                  maxLength={WORKSPACE_NAME_MAX_LENGTH}
                  minLength={WORKSPACE_NAME_MIN_LENGTH}
                  name="name"
                  placeholder="New workspace"
                  required
                  type="text"
                />
              </label>
              <div className="app-sidebar__workspace-create-actions app-sidebar__workspace-create-actions--dialog">
                <button className="button" type="submit">
                  Create workspace
                </button>
                <button
                  className="button--ghost"
                  onClick={() => setIsCreatingWorkspace(false)}
                  type="button"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
