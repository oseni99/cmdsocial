import { and, desc, eq, inArray, sql } from "drizzle-orm";

import { getDb } from "./client";
import { getDatabaseSetupHint } from "./config";
import { contentItems, users, variants, workspaces } from "./schema";

type WorkspaceSummary = {
  id: number;
  name: string;
  ownerName: string | null;
  ownerEmail: string;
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

async function getDefaultWorkspace() {
  const db = getDb();

  const rows = await db
    .select({
      id: workspaces.id,
      name: workspaces.name,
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

export async function requireDefaultWorkspace() {
  const workspace = await getDefaultWorkspace();

  if (!workspace) {
    throw new Error("No default workspace found. Run `pnpm db:seed` to create one.");
  }

  return workspace;
}

export async function getIdeasWorkspaceState(): Promise<
  WorkspaceState<
    Array<{
      id: number;
      title: string | null;
      body: string;
      tags: string[];
      status: "active" | "archived";
      createdAt: Date;
      updatedAt: Date;
      archivedAt: Date | null;
    }>
  >
> {
  try {
    const workspace = await getDefaultWorkspace();
    const db = getDb();

    if (!workspace) {
      return {
        status: "empty",
        message: "No workspace data yet. Start Postgres, run the seed, and reload this page.",
      };
    }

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
  } catch {
    return {
      status: "error",
      message: `Database unavailable. ${getDatabaseSetupHint()}`,
    };
  }
}

export async function getContentWorkspaceState(): Promise<
  WorkspaceState<
    Array<{
      id: number;
      title: string | null;
      body: string;
      status: "draft" | "ready" | "archived";
      createdAt: Date;
      updatedAt: Date;
      variantCount: number;
    }>
  >
> {
  try {
    const workspace = await getDefaultWorkspace();
    const db = getDb();

    if (!workspace) {
      return {
        status: "empty",
        message: "No workspace data yet. Start Postgres, run the seed, and reload this page.",
      };
    }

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
      .where(
        and(
          eq(contentItems.workspaceId, workspace.id),
          inArray(contentItems.stage, ["draft", "ready"]),
        ),
      )
      .groupBy(contentItems.id)
      .orderBy(desc(contentItems.updatedAt));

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
      })),
    };
  } catch {
    return {
      status: "error",
      message: `Database unavailable. ${getDatabaseSetupHint()}`,
    };
  }
}
