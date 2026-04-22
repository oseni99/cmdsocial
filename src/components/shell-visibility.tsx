"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";

import { isPublicExperiencePath } from "@/lib/routing/public-experience";

type ShellVisibilityProps = {
  children: ReactNode;
  hasSession: boolean;
};

export function ShellVisibility({ children, hasSession }: ShellVisibilityProps) {
  const pathname = usePathname();

  if (!hasSession && isPublicExperiencePath(pathname)) {
    return null;
  }

  return children;
}
