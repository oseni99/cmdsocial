"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { isPublicExperiencePath } from "@/lib/routing/public-experience";

type WorkspaceLink = {
  id: number;
  name: string;
  role: "owner" | "member";
  isActive: boolean;
};

type ShellVisibilityProps = {
  children: ReactNode;
  hasSession: boolean;
  userDisplayName: string | null;
  userEmail: string | null;
  workspaces: WorkspaceLink[];
};

const APP_NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/content", label: "Content" },
  { href: "/publishing", label: "Publishing" },
  { href: "/connections", label: "Connections" },
] as const;

function isNavItemActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function getUserName(displayName: string | null, email: string | null) {
  if (displayName?.trim()) {
    return displayName.trim();
  }

  if (email) {
    const [localPart] = email.split("@");
    return localPart;
  }

  return "User";
}

function getInitials(name: string) {
  const segments = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (segments.length === 0) {
    return "U";
  }

  if (segments.length === 1) {
    return segments[0].slice(0, 2).toUpperCase();
  }

  return `${segments[0][0] ?? ""}${segments[1][0] ?? ""}`.toUpperCase();
}

export function ShellVisibility({
  children,
  hasSession,
  userDisplayName,
  userEmail,
  workspaces,
}: ShellVisibilityProps) {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const activeWorkspace = workspaces.find((workspace) => workspace.isActive) ?? null;
  const userName = getUserName(userDisplayName, userEmail);
  const userInitials = getInitials(userName);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  if (!hasSession && isPublicExperiencePath(pathname)) {
    return <>{children}</>;
  }

  if (!hasSession) {
    return <>{children}</>;
  }

  return (
    <div className="app-layout">
      <button
        aria-hidden={!mobileMenuOpen}
        className={`app-sidebar__backdrop ${mobileMenuOpen ? "app-sidebar__backdrop--visible" : ""}`}
        onClick={() => setMobileMenuOpen(false)}
        tabIndex={mobileMenuOpen ? 0 : -1}
        type="button"
      />

      <aside
        className={`app-sidebar ${mobileMenuOpen ? "app-sidebar--open" : ""}`}
        id="primary-sidebar"
      >
        <div className="app-sidebar__top">
          <div className="app-sidebar__brand">
            <Link className="app-sidebar__wordmark" href="/dashboard">
              CMD Social
            </Link>
            <p className="app-sidebar__caption">Publishing command center</p>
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
          <p className="app-sidebar__section-label">Workspace</p>
          {APP_NAV_ITEMS.map((item) => (
            <Link
              aria-current={isNavItemActive(pathname, item.href) ? "page" : undefined}
              className="app-sidebar__nav-link"
              href={item.href}
              key={item.href}
              onClick={() => setMobileMenuOpen(false)}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="app-sidebar__bottom">
          <details className="app-sidebar__account-menu">
            <summary className="app-sidebar__account-summary">
              <span aria-hidden="true" className="app-sidebar__account-avatar">
                {userInitials}
              </span>
              <span className="app-sidebar__account-copy">
                <span className="app-sidebar__account-name">{userName}</span>
                <span className="app-sidebar__account-workspace">
                  {activeWorkspace?.name ?? "Open workspace"}
                </span>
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
              <Link
                className="app-sidebar__account-action"
                href="/workspace"
                onClick={() => setMobileMenuOpen(false)}
              >
                {workspaces.length > 1 ? "Switch workspace" : "Open workspace"}
              </Link>
              <form action="/logout" method="post">
                <button className="app-sidebar__account-action" type="submit">
                  Log out
                </button>
              </form>
            </div>
          </details>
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
    </div>
  );
}
