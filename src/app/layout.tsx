import type { ReactNode } from "react";
import type { Metadata } from "next";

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

  return (
    <html lang="en">
      <body>
        <ShellVisibility hasSession={Boolean(session)} workspaces={workspaces}>
          {children}
        </ShellVisibility>
      </body>
    </html>
  );
}
