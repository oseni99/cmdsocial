import type { ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";

import { listCurrentUserWorkspaces, getCurrentSession } from "@/lib/auth/session";
import { ShellVisibility } from "@/components/shell-visibility";
import "./globals.css";

export const metadata: Metadata = {
  title: "CMD Social",
  description: "Content command center foundation for creators and founders.",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  const session = await getCurrentSession();
  const workspaces = session ? await listCurrentUserWorkspaces() : [];
  const activeWorkspace = workspaces.find((workspace) => workspace.isActive) ?? null;

  return (
    <html lang="en">
      <body>
        <ShellVisibility hasSession={Boolean(session)}>
          <header className="app-shell">
            <div className="app-shell__inner">
              <div className="app-shell__frame">
                <div className="app-shell__cluster app-shell__cluster--primary">
                  <Link className="app-shell__wordmark" href="/">
                    CMD Social
                  </Link>
                  {session ? (
                    <nav className="app-shell__nav" aria-label="Primary app navigation">
                      <Link className="app-shell__nav-link" href="/dashboard">
                        Dashboard
                      </Link>
                      <Link className="app-shell__nav-link" href="/content">
                        Content
                      </Link>
                      <Link className="app-shell__nav-link" href="/publishing">
                        Publishing
                      </Link>
                      <Link className="app-shell__nav-link" href="/connections">
                        Connections
                      </Link>
                      <Link className="app-shell__nav-link" href="/workspace">
                        Workspace
                      </Link>
                    </nav>
                  ) : null}
                </div>
                <div className="app-shell__cluster app-shell__cluster--secondary">
                  {session ? (
                    <>
                      <div className="app-shell__workspace-group">
                        {activeWorkspace ? (
                          <Link className="workspace-chip workspace-chip--shell" href="/workspace">
                            <span className="workspace-chip__label">Workspace</span>
                            <span className="workspace-chip__name">{activeWorkspace.name}</span>
                          </Link>
                        ) : null}
                        {workspaces.length > 1 ? (
                          <Link className="app-shell__link" href="/workspace">
                            Change
                          </Link>
                        ) : null}
                      </div>
                      <form action="/logout" method="post">
                        <button className="app-shell__logout" type="submit">
                          Log out
                        </button>
                      </form>
                    </>
                  ) : (
                    <>
                      <Link className="button--ghost" href="/login">
                        Log in
                      </Link>
                      <Link className="button" href="/signup">
                        Create account
                      </Link>
                    </>
                  )}
                </div>
              </div>
            </div>
          </header>
        </ShellVisibility>
        {children}
      </body>
    </html>
  );
}
