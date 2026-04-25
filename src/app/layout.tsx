import type { ReactNode } from "react";
import type { Metadata } from "next";
import { Geist_Mono, Inter } from "next/font/google";

import { listCurrentUserWorkspaces, getCurrentSession } from "@/lib/auth/session";
import { ShellVisibility } from "@/components/shell-visibility";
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

  return (
    <html lang="en">
      <body className={`${inter.variable} ${geistMono.variable}`}>
        <ShellVisibility
          hasSession={Boolean(session)}
          userDisplayName={session?.displayName ?? null}
          userEmail={session?.email ?? null}
          workspaces={workspaces}
        >
          {children}
        </ShellVisibility>
      </body>
    </html>
  );
}
