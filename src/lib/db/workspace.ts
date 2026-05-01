import { redirect } from "next/navigation";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

import {
  AuthRequiredError,
  getCurrentUserDefaultWorkspace,
  getCurrentSession,
  getSessionCookieState,
} from "@/lib/auth/session";
import {
  canWriteWorkspace,
  type WorkspaceAccentToken,
  type WorkspaceRole,
} from "@/lib/workspaces/settings";

import { getDb } from "./client";
import { getDatabaseSetupHint } from "./config";
import {
  connectedAccounts,
  contentItems,
  users,
  variantPreferredAccounts,
  variants,
  workspaceMemberships,
  workspaces,
} from "./schema";

type WorkspaceSummary = {
  id: number;
  name: string;
  accentToken: WorkspaceAccentToken;
  logoMediaAssetId: number | null;
  ownerName: string | null;
  ownerEmail: string;
};

export type WorkspaceAccess = WorkspaceSummary & {
  membershipId: number;
  role: WorkspaceRole;
  currentUserId: number;
};

export type WorkspaceState<T> =
  | {
      status: "ready";
      workspace: WorkspaceSummary;
      items: T;
    }
  | {
      status: "empty";
      message: string;
    }
  | {
      status: "error";
      message: string;
    };

export function hasWorkspaceAccessSession(
  session: Awaited<ReturnType<typeof getCurrentSession>>,
): session is NonNullable<Awaited<ReturnType<typeof getCurrentSession>>> {
  return session !== null;
}

async function getSystemDefaultWorkspace() {
  const db = getDb();

  const rows = await db
    .select({
      id: workspaces.id,
      name: workspaces.name,
      accentToken: workspaces.accentToken,
      logoMediaAssetId: workspaces.logoMediaAssetId,
      ownerName: users.displayName,
      ownerEmail: users.email,
    })
    .from(workspaces)
    .innerJoin(users, eq(users.id, workspaces.userId))
    .where(eq(workspaces.isDefault, true))
    .orderBy(workspaces.id)
    .limit(1);

  return rows[0] ?? null;
}

export async function getCurrentUserWorkspaceAccess() {
  const session = await getCurrentSession();

  if (!hasWorkspaceAccessSession(session)) {
    return null;
  }

  const db = getDb();

  const rows = await db
    .select({
      id: workspaces.id,
      name: workspaces.name,
      accentToken: workspaces.accentToken,
      logoMediaAssetId: workspaces.logoMediaAssetId,
      ownerName: users.displayName,
      ownerEmail: users.email,
      membershipId: workspaceMemberships.id,
      role: workspaceMemberships.role,
    })
    .from(workspaces)
    .innerJoin(
      workspaceMemberships,
      eq(workspaceMemberships.workspaceId, workspaces.id),
    )
    .innerJoin(users, eq(users.id, workspaces.userId))
    .where(
      and(
        eq(workspaceMemberships.userId, session.userId),
        eq(workspaces.id, session.activeWorkspaceId ?? -1),
      ),
    )
    .orderBy(workspaces.id)
    .limit(1);

  const row = rows[0];

  if (!row) {
    const fallbackRows = await db
      .select({
        id: workspaces.id,
        name: workspaces.name,
        accentToken: workspaces.accentToken,
        logoMediaAssetId: workspaces.logoMediaAssetId,
        ownerName: users.displayName,
        ownerEmail: users.email,
        membershipId: workspaceMemberships.id,
        role: workspaceMemberships.role,
      })
      .from(workspaces)
      .innerJoin(
        workspaceMemberships,
        eq(workspaceMemberships.workspaceId, workspaces.id),
      )
      .innerJoin(users, eq(users.id, workspaces.userId))
      .where(eq(workspaceMemberships.userId, session.userId))
      .orderBy(workspaces.id)
      .limit(1);

    const fallbackRow = fallbackRows[0];

    if (!fallbackRow) {
      return null;
    }

    await db
      .update(users)
      .set({
        activeWorkspaceId: fallbackRow.id,
      })
      .where(eq(users.id, session.userId));

    return {
      ...fallbackRow,
      role: fallbackRow.role as WorkspaceRole,
      currentUserId: session.userId,
    } satisfies WorkspaceAccess;
  }

  return {
    ...row,
    role: row.role as WorkspaceRole,
    currentUserId: session.userId,
  } satisfies WorkspaceAccess;
}

async function getDefaultWorkspace() {
  const cookieState = await getSessionCookieState();

  if (cookieState.available) {
    const workspace = await getCurrentUserDefaultWorkspace();
    return workspace;
  }

  return getSystemDefaultWorkspace();
}

export async function requireDefaultWorkspace(options?: {
  onMissing?: "redirect" | "throw";
}) {
  const workspace = await getDefaultWorkspace();

  if (!workspace) {
    const cookieState = await getSessionCookieState();

    if (cookieState.available) {
      if (options?.onMissing === "throw") {
        throw new AuthRequiredError("No signed-in workspace found.");
      }

      redirect("/login");
    }

    throw new Error("No default workspace found. Run `pnpm db:seed` to create one.");
  }

  return workspace;
}

export async function requireCurrentUserWorkspaceAccess(options?: {
  onMissing?: "redirect" | "throw";
}) {
  const access = await getCurrentUserWorkspaceAccess();

  if (access) {
    return access;
  }

  if (options?.onMissing === "throw") {
    throw new AuthRequiredError("No signed-in workspace found.");
  }

  redirect("/login");
}

export async function requireWorkspaceOwner(options?: {
  onMissing?: "redirect" | "throw";
}) {
  const access = await requireCurrentUserWorkspaceAccess(options);

  if (access.role === "owner") {
    return access;
  }

  throw new Error("Workspace owner access required.");
}

export async function requireWorkspaceWriteAccess(options?: {
  onMissing?: "redirect" | "throw";
}) {
  const access = await requireCurrentUserWorkspaceAccess(options);

  if (canWriteWorkspace(access.role)) {
    return access;
  }

  throw new Error("Workspace write access required.");
}

export async function getIdeasWorkspaceState(): Promise<
  | {
      status: "ready";
      workspace: WorkspaceAccess;
      items: Array<{
        id: number;
        title: string | null;
        body: string;
        tags: string[];
        status: "active" | "archived";
        createdAt: Date;
        updatedAt: Date;
        archivedAt: Date | null;
      }>;
    }
  | {
      status: "empty";
      message: string;
    }
  | {
      status: "error";
      message: string;
    }
> {
  try {
    const workspace = await requireCurrentUserWorkspaceAccess();
    const db = getDb();

    const rows = await db
      .select({
        id: contentItems.id,
        title: contentItems.title,
        body: contentItems.body,
        tags: contentItems.tags,
        createdAt: contentItems.createdAt,
        updatedAt: contentItems.updatedAt,
        archivedAt: contentItems.archivedAt,
      })
      .from(contentItems)
      .where(
        and(
          eq(contentItems.workspaceId, workspace.id),
          eq(contentItems.stage, "idea"),
        ),
      )
      .orderBy(desc(contentItems.updatedAt));

    return {
      status: "ready",
      workspace,
      items: rows.map((row) => ({
        ...row,
        status: row.archivedAt ? "archived" : "active",
      })),
    };
  } catch (error) {
    if (isRedirectError(error)) {
      throw error;
    }

    if (error instanceof AuthRequiredError) {
      throw error;
    }

    return {
      status: "error",
      message: `Database unavailable. ${getDatabaseSetupHint()}`,
    };
  }
}

type ContentWorkspaceFilters = {
  query?: string;
  sort?: "oldest" | "recent";
  status?: "all" | "archived" | "draft" | "ready";
  targets?: "all" | "with";
};

type ContentWorkspaceItem = {
  id: number;
  title: string | null;
  body: string;
  status: "draft" | "ready" | "archived";
  createdAt: Date;
  updatedAt: Date;
  variantCount: number;
  targets: Array<{
    id: number;
    platform: "linkedin" | "x" | "instagram" | "facebook" | "threads" | "tiktok" | "youtube";
    handle: string;
  }>;
};

export async function getContentWorkspaceState(
  filters: ContentWorkspaceFilters = {},
): Promise<
  | {
      status: "ready";
      workspace: WorkspaceAccess;
      items: ContentWorkspaceItem[];
      summary: {
        archived: number;
        drafts: number;
        ready: number;
        total: number;
      };
    }
  | {
      status: "empty";
      message: string;
    }
  | {
      status: "error";
      message: string;
    }
> {
  try {
    const workspace = await requireCurrentUserWorkspaceAccess();
    const db = getDb();
    const normalizedStatus = filters.status ?? "all";
    const normalizedSort = filters.sort ?? "recent";
    const normalizedTargets = filters.targets ?? "all";
    const query = filters.query?.trim() ?? "";
    const escapedQuery = query.replace(/[\\%_]/g, "\\$&").toLowerCase();
    const searchPattern = `%${escapedQuery}%`;
    const baseConditions = [
      eq(contentItems.workspaceId, workspace.id),
      inArray(contentItems.stage, ["draft", "ready"]),
    ];
    const filteredConditions = [...baseConditions];

    if (normalizedStatus === "draft") {
      filteredConditions.push(eq(contentItems.stage, "draft"));
      filteredConditions.push(sql`${contentItems.archivedAt} is null`);
    } else if (normalizedStatus === "ready") {
      filteredConditions.push(eq(contentItems.stage, "ready"));
      filteredConditions.push(sql`${contentItems.archivedAt} is null`);
    } else if (normalizedStatus === "archived") {
      filteredConditions.push(sql`${contentItems.archivedAt} is not null`);
    }

    if (normalizedTargets === "with") {
      filteredConditions.push(
        sql`exists (
          select 1
          from ${variants}
          inner join ${variantPreferredAccounts}
            on ${variantPreferredAccounts.variantId} = ${variants.id}
          where ${variants.contentItemId} = ${contentItems.id}
        )`,
      );
    }

    if (query) {
      filteredConditions.push(
        sql`(
          lower(coalesce(${contentItems.title}, '')) like ${searchPattern} escape '\\'
          or lower(${contentItems.body}) like ${searchPattern} escape '\\'
        )`,
      );
    }

    const summaryRows = await db
      .select({
        archived: sql<number>`count(*) filter (where ${contentItems.archivedAt} is not null)`.mapWith(Number),
        drafts: sql<number>`count(*) filter (where ${contentItems.archivedAt} is null and ${contentItems.stage} = 'draft')`.mapWith(Number),
        ready: sql<number>`count(*) filter (where ${contentItems.archivedAt} is null and ${contentItems.stage} = 'ready')`.mapWith(Number),
        total: sql<number>`count(*)`.mapWith(Number),
      })
      .from(contentItems)
      .where(and(...baseConditions));

    const rows = await db
      .select({
        id: contentItems.id,
        title: contentItems.title,
        body: contentItems.body,
        stage: contentItems.stage,
        archivedAt: contentItems.archivedAt,
        createdAt: contentItems.createdAt,
        updatedAt: contentItems.updatedAt,
        variantCount: sql<number>`count(${variants.id})`.mapWith(Number),
      })
      .from(contentItems)
      .leftJoin(variants, eq(variants.contentItemId, contentItems.id))
      .where(and(...filteredConditions))
      .groupBy(contentItems.id)
      .orderBy(
        normalizedSort === "oldest"
          ? asc(contentItems.updatedAt)
          : desc(contentItems.updatedAt),
      );

    const contentIds = rows.map((row) => row.id);
    const targetRows =
      contentIds.length === 0
        ? []
        : await db
            .select({
              contentItemId: variants.contentItemId,
              connectedAccountId: connectedAccounts.id,
              platform: connectedAccounts.platform,
              platformHandle: connectedAccounts.platformHandle,
              platformDisplayName: connectedAccounts.platformDisplayName,
              userLabel: connectedAccounts.userLabel,
            })
            .from(variantPreferredAccounts)
            .innerJoin(variants, eq(variants.id, variantPreferredAccounts.variantId))
            .innerJoin(
              connectedAccounts,
              eq(connectedAccounts.id, variantPreferredAccounts.connectedAccountId),
            )
            .where(inArray(variants.contentItemId, contentIds));

    const targetsByContentId = new Map<
      number,
      Array<{
        id: number;
        platform: "linkedin" | "x" | "instagram" | "facebook" | "threads" | "tiktok" | "youtube";
        handle: string;
      }>
    >();

    for (const row of targetRows) {
      const existingTargets = targetsByContentId.get(row.contentItemId) ?? [];

      if (existingTargets.some((target) => target.id === row.connectedAccountId)) {
        continue;
      }

      existingTargets.push({
        id: row.connectedAccountId,
        platform: row.platform,
        handle:
          row.platformHandle
          ?? row.platformDisplayName
          ?? row.userLabel,
      });

      targetsByContentId.set(row.contentItemId, existingTargets);
    }

    return {
      status: "ready",
      workspace,
      items: rows.map((row) => ({
        id: row.id,
        title: row.title,
        body: row.body,
        status: row.archivedAt ? "archived" : (row.stage as "draft" | "ready"),
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        variantCount: row.variantCount,
        targets: targetsByContentId.get(row.id) ?? [],
      })),
      summary: summaryRows[0] ?? {
        archived: 0,
        drafts: 0,
        ready: 0,
        total: 0,
      },
    };
  } catch (error) {
    if (isRedirectError(error)) {
      throw error;
    }

    if (error instanceof AuthRequiredError) {
      throw error;
    }

    return {
      status: "error",
      message: `Database unavailable. ${getDatabaseSetupHint()}`,
    };
  }
}
