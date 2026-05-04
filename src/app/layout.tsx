import type { ReactNode } from "react";
import type { Metadata } from "next";
import { Geist_Mono, Inter } from "next/font/google";

import { listCurrentUserWorkspaces, getCurrentSession } from "@/lib/auth/session";
import { AppToaster } from "@/components/app-toaster";
import { ShellVisibility } from "@/components/shell-visibility";
import { getWorkspaceNotificationsState } from "@/lib/notifications";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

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
  const unreadNotificationsCount = session
    ? (await getWorkspaceNotificationsState()).unreadCount
    : 0;

  return (
    <html lang="en">
      <body className={`${inter.variable} ${geistMono.variable}`}>
        <ShellVisibility
          hasSession={Boolean(session)}
          unreadNotificationsCount={unreadNotificationsCount}
          workspaces={workspaces}
        >
          {children}
        </ShellVisibility>
        <AppToaster />
      </body>
    </html>
  );
}
