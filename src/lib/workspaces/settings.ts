import { and, eq, ne } from "drizzle-orm";

import type { getDb } from "@/lib/db/client";
import { workspaces } from "@/lib/db/schema";

export type WorkspaceRole = "owner" | "member" | "viewer";
export type WorkspaceAccentToken =
  | "spruce"
  | "ocean"
  | "cobalt"
  | "amber"
  | "coral"
  | "slate";

export const WORKSPACE_NAME_MIN_LENGTH = 3;
export const WORKSPACE_NAME_MAX_LENGTH = 40;
export const WORKSPACE_LOGO_MAX_BYTES = 5 * 1024 * 1024;
export const DEFAULT_WORKSPACE_TIMEZONE = "America/Chicago";
// Settings starts with a curated list, while storage and validation allow any valid IANA timezone.
export const CURATED_WORKSPACE_TIMEZONE_OPTIONS = [
  "America/Chicago",
  "America/New_York",
  "America/Los_Angeles",
  "Europe/London",
] as const;
export const WORKSPACE_ACCENT_TOKENS = [
  "spruce",
  "ocean",
  "cobalt",
  "amber",
  "coral",
  "slate",
] as const satisfies WorkspaceAccentToken[];

const WORKSPACE_ACCENT_THEMES: Record<
  WorkspaceAccentToken,
  {
    label: string;
    badgeBackground: string;
    badgeBorder: string;
    badgeForeground: string;
    surfaceBackground: string;
    surfaceBorder: string;
  }
> = {
  spruce: {
    label: "Spruce",
    badgeBackground: "#e7f6ef",
    badgeBorder: "#b8e2ce",
    badgeForeground: "#0d766e",
    surfaceBackground: "rgba(13, 118, 110, 0.08)",
    surfaceBorder: "rgba(13, 118, 110, 0.18)",
  },
  ocean: {
    label: "Ocean",
    badgeBackground: "#e6f4fb",
    badgeBorder: "#b9ddf3",
    badgeForeground: "#0f5f8c",
    surfaceBackground: "rgba(15, 95, 140, 0.08)",
    surfaceBorder: "rgba(15, 95, 140, 0.18)",
  },
  cobalt: {
    label: "Cobalt",
    badgeBackground: "#ebefff",
    badgeBorder: "#cad5ff",
    badgeForeground: "#3451b2",
    surfaceBackground: "rgba(52, 81, 178, 0.08)",
    surfaceBorder: "rgba(52, 81, 178, 0.18)",
  },
  amber: {
    label: "Amber",
    badgeBackground: "#fff4df",
    badgeBorder: "#f3d39c",
    badgeForeground: "#a05a00",
    surfaceBackground: "rgba(160, 90, 0, 0.08)",
    surfaceBorder: "rgba(160, 90, 0, 0.18)",
  },
  coral: {
    label: "Coral",
    badgeBackground: "#ffeae4",
    badgeBorder: "#f7c5b5",
    badgeForeground: "#b84d33",
    surfaceBackground: "rgba(184, 77, 51, 0.08)",
    surfaceBorder: "rgba(184, 77, 51, 0.18)",
  },
  slate: {
    label: "Slate",
    badgeBackground: "#edf1f5",
    badgeBorder: "#ccd5df",
    badgeForeground: "#425466",
    surfaceBackground: "rgba(66, 84, 102, 0.08)",
    surfaceBorder: "rgba(66, 84, 102, 0.18)",
  },
};

export function normalizeWorkspaceName(name: string) {
  return name.trim().replace(/\s+/g, " ");
}

export function getWorkspaceNameKey(name: string) {
  return normalizeWorkspaceName(name).toLocaleLowerCase("en-US");
}

export function hasWorkspaceNameConflict(
  candidateName: string,
  existingWorkspaces: Array<{ workspaceName: string }>,
) {
  const candidateKey = getWorkspaceNameKey(candidateName);
  return existingWorkspaces.some(
    (workspace) => getWorkspaceNameKey(workspace.workspaceName) === candidateKey,
  );
}

export async function hasOwnedWorkspaceNameConflict(params: {
  db: ReturnType<typeof getDb>;
  ownerUserId: number;
  candidateName: string;
  excludeWorkspaceId?: number;
}) {
  const ownedWorkspaces = await params.db
    .select({
      workspaceName: workspaces.name,
    })
    .from(workspaces)
    .where(
      params.excludeWorkspaceId
        ? and(
            eq(workspaces.userId, params.ownerUserId),
            ne(workspaces.id, params.excludeWorkspaceId),
          )
        : eq(workspaces.userId, params.ownerUserId),
    );

  return hasWorkspaceNameConflict(params.candidateName, ownedWorkspaces);
}

export function isValidWorkspaceName(name: string) {
  const normalized = normalizeWorkspaceName(name);
  return (
    normalized.length >= WORKSPACE_NAME_MIN_LENGTH &&
    normalized.length <= WORKSPACE_NAME_MAX_LENGTH
  );
}

export function isValidWorkspaceLogoSize(byteSize: number) {
  return Number.isFinite(byteSize) && byteSize > 0 && byteSize <= WORKSPACE_LOGO_MAX_BYTES;
}

export function isValidWorkspaceTimezone(timezone: string) {
  try {
    Intl.DateTimeFormat("en-US", { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

export function normalizeWorkspaceTimezone(timezone: string | null | undefined) {
  const normalized = timezone?.trim();

  if (!normalized || !isValidWorkspaceTimezone(normalized)) {
    return DEFAULT_WORKSPACE_TIMEZONE;
  }

  return normalized;
}

export function parseWorkspaceAccentToken(value: string): WorkspaceAccentToken {
  return WORKSPACE_ACCENT_TOKENS.includes(value as WorkspaceAccentToken)
    ? (value as WorkspaceAccentToken)
    : "spruce";
}

export function pickWorkspaceAccentToken(name: string): WorkspaceAccentToken {
  const normalized = normalizeWorkspaceName(name);

  if (!normalized) {
    return "spruce";
  }

  let hash = 0;

  for (const character of normalized) {
    hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  }

  return WORKSPACE_ACCENT_TOKENS[hash % WORKSPACE_ACCENT_TOKENS.length] ?? "spruce";
}

export function getWorkspaceAccentTheme(accentToken: WorkspaceAccentToken) {
  return WORKSPACE_ACCENT_THEMES[accentToken];
}

export function getWorkspaceAccentLabel(accentToken: WorkspaceAccentToken) {
  return getWorkspaceAccentTheme(accentToken).label;
}

export function getWorkspaceInitials(name: string | null | undefined) {
  const normalized = normalizeWorkspaceName(name ?? "");

  if (!normalized) {
    return "W";
  }

  const words = normalized.split(" ").filter(Boolean);
  const initials = words.slice(0, 2).map((word) => word.charAt(0).toUpperCase()).join("");

  return initials || normalized.charAt(0).toUpperCase() || "W";
}

export function canManageWorkspaceConnections(role: WorkspaceRole) {
  return role === "owner";
}

export function canManageWorkspace(role: WorkspaceRole) {
  return role === "owner";
}

export function canWriteWorkspace(role: WorkspaceRole) {
  return role !== "viewer";
}

export function getWorkspaceRoleLabel(role: WorkspaceRole) {
  if (role === "owner") {
    return "Admin";
  }

  if (role === "viewer") {
    return "Viewer";
  }

  return "Member";
}

export function getWorkspaceRoleDescription(role: WorkspaceRole) {
  if (role === "owner") {
    return "Manage workspace, teammates, connections, content, and publishing.";
  }

  if (role === "viewer") {
    return "Read-only access across the workspace.";
  }

  return "Create and edit content, plus schedule and publish, without managing teammates or connections.";
}

export function isStarterWorkspaceName(name: string) {
  return getWorkspaceNameKey(name) === "default-cmd";
}
