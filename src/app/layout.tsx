import type { ReactNode } from "react";
import type { Metadata } from "next";
import { ClerkProvider } from "@clerk/nextjs";
import { Geist_Mono, Instrument_Serif, Inter } from "next/font/google";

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

const instrumentSerif = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-display",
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

  const appShell = (
    <ShellVisibility
      hasSession={Boolean(session)}
      unreadNotificationsCount={unreadNotificationsCount}
      workspaces={workspaces}
    >
      {children}
    </ShellVisibility>
  );

  return (
    <html lang="en">
      <body className={`${inter.variable} ${instrumentSerif.variable} ${geistMono.variable}`}>
        <ClerkProvider
          appearance={{
            variables: {
              colorPrimary: "#18E299",
              fontFamily: "Inter, 'Inter Fallback', system-ui, sans-serif",
            },
          }}
        >
          {appShell}
        </ClerkProvider>
        <AppToaster />
      </body>
    </html>
  );
}
