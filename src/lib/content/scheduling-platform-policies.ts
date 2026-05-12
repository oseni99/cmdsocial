import { and, eq, inArray } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { connectedAccounts, publications } from "@/lib/db/schema";
import {
  BLOCKING_X_DUPLICATE_PUBLICATION_STATUSES,
  getBlockingXCrossAccountConflicts,
} from "@/lib/publishing/x-conflicts";

export type SchedulingPolicyPlatform =
  | "x"
  | "linkedin"
  | "instagram"
  | "facebook"
  | "threads"
  | "tiktok"
  | "youtube";

export type SchedulingPlatformPolicyFailure =
  | {
      code: "x_single_account_required";
      platform: "x";
    }
  | {
      code: "x_body_already_queued_across_accounts";
      platform: "x";
      conflictLabels: string[];
    };

type SchedulingPlatformPolicyInput = {
  workspaceId: number;
  platform: SchedulingPolicyPlatform;
  body: string;
  connectedAccountIds: number[];
};

export function getStaticSchedulingPlatformPolicyFailure(params: {
  platform: SchedulingPolicyPlatform;
  connectedAccountIds: number[];
}): SchedulingPlatformPolicyFailure | null {
  if (params.platform === "x" && params.connectedAccountIds.length > 1) {
    return {
      code: "x_single_account_required",
      platform: "x",
    };
  }

  return null;
}

export async function getSchedulingPlatformPolicyFailure(
  params: SchedulingPlatformPolicyInput,
): Promise<SchedulingPlatformPolicyFailure | null> {
  const staticFailure = getStaticSchedulingPlatformPolicyFailure(params);

  if (staticFailure) {
    return staticFailure;
  }

  if (params.platform !== "x") {
    return null;
  }

  const db = getDb();
  const conflictingRows = await db
    .select({
      connectedAccountId: connectedAccounts.id,
      accountLabel: connectedAccounts.userLabel,
      publicationStatus: publications.status,
    })
    .from(publications)
    .innerJoin(connectedAccounts, eq(connectedAccounts.id, publications.connectedAccountId))
    .where(
      and(
        eq(connectedAccounts.workspaceId, params.workspaceId),
        eq(connectedAccounts.platform, "x"),
        eq(publications.bodySnapshot, params.body),
        inArray(publications.status, BLOCKING_X_DUPLICATE_PUBLICATION_STATUSES),
      ),
    );

  const conflicts = getBlockingXCrossAccountConflicts(
    conflictingRows,
    params.connectedAccountIds,
  );

  if (conflicts.length === 0) {
    return null;
  }

  return {
    code: "x_body_already_queued_across_accounts",
    platform: "x",
    conflictLabels: Array.from(new Set(conflicts.map((row) => row.accountLabel))),
  };
}
