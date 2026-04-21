import { isRedirectError } from "next/dist/client/components/redirect-error";
import { and, asc, eq, sql } from "drizzle-orm";

import { AuthRequiredError } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { getDatabaseSetupHint } from "@/lib/db/config";
import {
  connectedAccounts,
  contentItems,
  publications,
  variants,
} from "@/lib/db/schema";
import { getQueuePublications } from "@/lib/publishing/queue";
import { requireDefaultWorkspace } from "@/lib/db/workspace";

type WorkspaceSummary = {
  id: number;
  name: string;
  ownerName: string | null;
  ownerEmail: string;
};

export type QueueWorkspaceState =
  | {
      status: "ready";
      workspace: WorkspaceSummary;
      summary: {
        dueNow: number;
        scheduled: number;
        published: number;
        failed: number;
      };
      scheduler: {
        readyVariants: Array<{
          id: number;
          platform: "linkedin" | "x" | "instagram" | "facebook" | "threads" | "tiktok" | "youtube";
          title: string;
        }>;
        connectedAccounts: Array<{
          id: number;
          platform: "x" | "linkedin" | "instagram" | "facebook" | "threads" | "tiktok" | "youtube";
          accountLabel: string;
          status: "active" | "reconnect_needed" | "disconnected" | "error";
        }>;
      };
      items: Awaited<ReturnType<typeof getQueuePublications>>;
    }
  | {
      status: "empty";
      message: string;
    }
  | {
      status: "error";
      message: string;
    };

export async function getQueueWorkspaceState(): Promise<QueueWorkspaceState> {
  try {
    const workspace = await requireDefaultWorkspace();
    const db = getDb();

    const summaryRows = await db
      .select({
        dueNow: sql<number>`
          cast(
            coalesce(
              sum(
                case
                  when ${publications.status} = 'scheduled'
                    and coalesce(${publications.nextRetryAt}, ${publications.scheduledFor}) <= now()
                  then 1
                  else 0
                end
              ),
              0
            ) as int
          )
        `.mapWith(Number),
        scheduled: sql<number>`
          cast(
            coalesce(
              sum(case when ${publications.status} = 'scheduled' then 1 else 0 end),
              0
            ) as int
          )
        `.mapWith(Number),
        published: sql<number>`
          cast(
            coalesce(
              sum(case when ${publications.status} = 'published' then 1 else 0 end),
              0
            ) as int
          )
        `.mapWith(Number),
        failed: sql<number>`
          cast(
            coalesce(
              sum(case when ${publications.status} in ('failed', 'reconnect_needed') then 1 else 0 end),
              0
            ) as int
          )
        `.mapWith(Number),
      })
      .from(publications)
      .innerJoin(connectedAccounts, eq(connectedAccounts.id, publications.connectedAccountId))
      .where(eq(connectedAccounts.workspaceId, workspace.id));

    const readyVariants = await db
      .select({
        id: variants.id,
        platform: variants.platform,
        title: sql<string>`coalesce(${variants.title}, ${contentItems.title}, 'Untitled variant')`,
      })
      .from(variants)
      .innerJoin(contentItems, eq(contentItems.id, variants.contentItemId))
      .where(
        and(
          eq(contentItems.workspaceId, workspace.id),
          eq(variants.status, "ready"),
        ),
      )
      .orderBy(asc(variants.platform), asc(variants.id));

    const connectedAccountRows = await db
      .select({
        id: connectedAccounts.id,
        platform: connectedAccounts.platform,
        accountLabel: connectedAccounts.userLabel,
        status: connectedAccounts.status,
      })
      .from(connectedAccounts)
      .where(eq(connectedAccounts.workspaceId, workspace.id))
      .orderBy(asc(connectedAccounts.platform), asc(connectedAccounts.userLabel));

    const items = await getQueuePublications(workspace.id);

    return {
      status: "ready",
      workspace,
      summary: summaryRows[0] ?? {
        dueNow: 0,
        scheduled: 0,
        published: 0,
        failed: 0,
      },
      scheduler: {
        readyVariants: readyVariants
          .filter((variant) => variant.title)
          .map((variant) => ({
            id: variant.id,
            platform: variant.platform,
            title: variant.title,
          })),
        connectedAccounts: connectedAccountRows.map((account) => ({
          id: account.id,
          platform: account.platform,
          accountLabel: account.accountLabel,
          status: account.status,
        })),
      },
      items,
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
