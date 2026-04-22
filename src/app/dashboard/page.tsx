import { redirect } from "next/navigation";

import { DashboardView } from "./dashboard-view";
import { getCurrentSession } from "@/lib/auth/session";
import { getConnectionsWorkspaceState } from "@/lib/connections/service";
import { getContentWorkspaceState } from "@/lib/db/workspace";
import { getFirstRunChecklist, getFirstRunGuidance } from "@/lib/onboarding/first-run";
import { getQueueWorkspaceState } from "@/lib/publishing/queries";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await getCurrentSession();

  if (!session) {
    redirect("/login?redirectTo=%2Fdashboard");
  }

  const contentState = await getContentWorkspaceState();
  const connectionsState = await getConnectionsWorkspaceState();
  const publishingState = await getQueueWorkspaceState();

  const firstRunGuidance =
    contentState?.status === "ready" && connectionsState?.status === "ready"
      ? getFirstRunGuidance({
          contentCount: contentState.items.length,
          connectionCount: connectionsState.summary.totalConnections,
        })
      : null;

  const firstRunChecklist =
    contentState?.status === "ready" &&
    connectionsState?.status === "ready" &&
    publishingState?.status === "ready"
      ? getFirstRunChecklist({
          workspaceName: contentState.workspace.name,
          contentCount: contentState.items.length,
          connectionCount: connectionsState.summary.totalConnections,
          publicationCount: publishingState.items.length,
        })
      : null;

  return (
    <DashboardView
      firstRunChecklist={firstRunChecklist}
      firstRunGuidance={firstRunGuidance}
    />
  );
}
