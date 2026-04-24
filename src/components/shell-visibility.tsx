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

export function ShellVisibility({ children, hasSession, workspaces }: ShellVisibilityProps) {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const activeWorkspace = workspaces.find((workspace) => workspace.isActive) ?? null;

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
          <div className="app-sidebar__bottom-group">
            <p className="app-sidebar__section-label">Current workspace</p>
          {activeWorkspace ? (
            <Link
              className="workspace-chip workspace-chip--sidebar"
              href="/workspace"
              onClick={() => setMobileMenuOpen(false)}
            >
              <span className="workspace-chip__label">Workspace</span>
              <span className="workspace-chip__name">{activeWorkspace.name}</span>
            </Link>
          ) : (
            <Link
              className="app-sidebar__workspace-link"
              href="/workspace"
              onClick={() => setMobileMenuOpen(false)}
            >
              Open workspace
            </Link>
          )}
            {activeWorkspace ? (
              <p className="app-sidebar__workspace-meta">
                {activeWorkspace.role === "owner" ? "Owner access" : "Member access"}
              </p>
            ) : null}
          {workspaces.length > 1 ? (
            <Link
              className="app-sidebar__workspace-link"
              href="/workspace"
              onClick={() => setMobileMenuOpen(false)}
            >
              Change workspace
            </Link>
          ) : null}
          </div>
          <form action="/logout" method="post">
            <button className="app-sidebar__logout" type="submit">
              Log out
            </button>
          </form>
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
