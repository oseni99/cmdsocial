export type FirstRunGuidance = {
  eyebrow: string;
  title: string;
  copy: string;
  primaryAction: {
    label: string;
    href: string;
  };
  secondaryAction?: {
    label: string;
    href: string;
  };
};

export type FirstRunChecklistItem = {
  id: "rename_workspace" | "connect_account" | "create_content" | "publish_post";
  label: string;
  meta: string;
  href: string;
  complete: boolean;
};

export function getFirstRunGuidance(params: {
  contentCount: number;
  connectionCount: number;
}): FirstRunGuidance {
  if (params.connectionCount === 0 && params.contentCount === 0) {
    return {
      eyebrow: "First run",
      title: "Connect your first account and create your first post",
      copy:
        "New workspaces start empty on purpose. Connect a publishing account first, then create one core post so CMD Social can guide you into your first real publish.",
      primaryAction: {
        label: "Connect your first account",
        href: "/connections",
      },
      secondaryAction: {
        label: "Create your first post",
        href: "/content",
      },
    };
  }

  if (params.connectionCount === 0) {
    return {
      eyebrow: "Next step",
      title: "Your content is ready. Connect an account to publish it.",
      copy:
        "You already have content in this workspace. The next unlock is connecting YouTube, TikTok, or another platform so Publishing has a real destination to target.",
      primaryAction: {
        label: "Connect an account",
        href: "/connections",
      },
      secondaryAction: {
        label: "Back to content",
        href: "/content",
      },
    };
  }

  if (params.contentCount === 0) {
    return {
      eyebrow: "Next step",
      title: "Your accounts are connected. Create the first post now.",
      copy:
        "The workspace already has live publishing destinations. Write one core post next so CMD Social can turn those connections into a real scheduled publication.",
      primaryAction: {
        label: "Create your first post",
        href: "/content",
      },
      secondaryAction: {
        label: "Review connections",
        href: "/connections",
      },
    };
  }

  return {
    eyebrow: "Ready to publish",
    title: "Your workspace is ready for the first scheduled post",
    copy:
      "You already have content and connected accounts in place. The next strongest move is opening Publishing and sending the first post through the full delivery flow.",
    primaryAction: {
      label: "Open publishing",
      href: "/publishing",
    },
    secondaryAction: {
      label: "Keep creating content",
      href: "/content",
    },
  };
}

export function getFirstRunChecklist(params: {
  workspaceName: string;
  contentCount: number;
  connectionCount: number;
  publicationCount: number;
}) {
  const hasStarterWorkspaceName = params.workspaceName.trim().toLowerCase() === "default-cmd";

  return [
    {
      id: "rename_workspace",
      label: "Rename the workspace",
      meta: hasStarterWorkspaceName
        ? "Replace the starter name with your team, brand, or client name."
        : `Current workspace: ${params.workspaceName}`,
      href: "/workspace",
      complete: !hasStarterWorkspaceName,
    },
    {
      id: "connect_account",
      label: "Connect your first publishing account",
      meta:
        params.connectionCount > 0
          ? `${params.connectionCount} connected account${params.connectionCount === 1 ? "" : "s"} ready.`
          : "Connect YouTube, TikTok, or another platform so publishing has a real destination.",
      href: "/connections",
      complete: params.connectionCount > 0,
    },
    {
      id: "create_content",
      label: "Create your first post",
      meta:
        params.contentCount > 0
          ? `${params.contentCount} content item${params.contentCount === 1 ? "" : "s"} in the workspace.`
          : "Write one core post so you can adapt it and schedule it across platforms.",
      href: "/content",
      complete: params.contentCount > 0,
    },
    {
      id: "publish_post",
      label: "Send the first post through publishing",
      meta:
        params.publicationCount > 0
          ? `${params.publicationCount} publication${params.publicationCount === 1 ? "" : "s"} already in history.`
          : "Open Publishing once content and connected accounts are ready, then schedule the first real delivery.",
      href: "/publishing",
      complete: params.publicationCount > 0,
    },
  ] satisfies FirstRunChecklistItem[];
}
