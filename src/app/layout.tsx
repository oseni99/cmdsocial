import type { ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";

import { listCurrentUserWorkspaces, getCurrentSession } from "@/lib/auth/session";
import { switchWorkspace } from "@/app/workspace/actions";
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
        <header
          style={{
            borderBottom: "1px solid rgba(15, 23, 42, 0.08)",
            padding: "1rem 1.5rem",
          }}
        >
          <div
            style={{
              alignItems: "center",
              display: "flex",
              gap: "1rem",
              justifyContent: "space-between",
              margin: "0 auto",
              maxWidth: "1120px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "1rem", flexWrap: "wrap" }}>
              <Link className="nav__link" href="/">
                CMD Social
              </Link>
              {session ? (
                <>
                  <Link className="nav__link" href="/content">
                    Content
                  </Link>
                  <Link className="nav__link" href="/publishing">
                    Publishing
                  </Link>
                  <Link className="nav__link" href="/connections">
                    Connections
                  </Link>
                  <Link className="nav__link" href="/workspace">
                    Workspace
                  </Link>
                </>
              ) : null}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
              {session ? (
                <>
                  {activeWorkspace ? (
                    <Link className="workspace-chip" href="/workspace">
                      <span className="workspace-chip__label">Workspace</span>
                      <span className="workspace-chip__name">{activeWorkspace.name}</span>
                    </Link>
                  ) : null}
                  {workspaces.length > 1 ? (
                    <form action={switchWorkspace} style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                      <select
                        className="field__input"
                        aria-label="Switch workspace"
                        defaultValue={String(activeWorkspace?.id ?? "")}
                        name="workspaceId"
                        style={{ minWidth: "180px" }}
                      >
                        {workspaces.map((workspace) => (
                          <option key={workspace.id} value={workspace.id}>
                            {workspace.name} ({workspace.role})
                          </option>
                        ))}
                      </select>
                      <button className="button--ghost" type="submit">
                        Switch
                      </button>
                    </form>
                  ) : null}
                  <span className="table__copy">{session.displayName ?? session.email}</span>
                  <form action="/logout" method="post">
                    <button className="button--ghost" type="submit">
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
        </header>
        {children}
      </body>
    </html>
  );
}
