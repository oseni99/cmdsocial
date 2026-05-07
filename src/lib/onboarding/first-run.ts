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
      eyebrow: "Get started",
      title: "Connect an account and create a post",
      copy: "Connect a platform, then create your first post to start publishing.",
      primaryAction: {
        label: "Connect account",
        href: "/connections",
      },
      secondaryAction: {
        label: "Create post",
        href: "/content",
      },
    };
  }

  if (params.connectionCount === 0) {
    return {
      eyebrow: "Next step",
      title: "Connect an account to publish",
      copy: "You have content ready. Connect a platform to start scheduling.",
      primaryAction: {
        label: "Connect account",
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
      title: "Create your first post",
      copy: "Accounts are connected. Write a post to schedule your first publication.",
      primaryAction: {
        label: "Create post",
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
    title: "Schedule your first post",
    copy: "Content and accounts are in place. Open a post and schedule it.",
    primaryAction: {
      label: "Go to content",
      href: "/content",
    },
    secondaryAction: {
      label: "Review connections",
      href: "/connections",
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
        ? "Replace the starter name."
        : `Current: ${params.workspaceName}`,
      href: "/workspace",
      complete: !hasStarterWorkspaceName,
    },
    {
      id: "connect_account",
      label: "Connect a publishing account",
      meta:
        params.connectionCount > 0
          ? `${params.connectionCount} connected.`
          : "Add a platform destination.",
      href: "/connections",
      complete: params.connectionCount > 0,
    },
    {
      id: "create_content",
      label: "Create your first post",
      meta:
        params.contentCount > 0
          ? `${params.contentCount} item${params.contentCount === 1 ? "" : "s"} created.`
          : "Write a post to schedule.",
      href: "/content",
      complete: params.contentCount > 0,
    },
    {
      id: "publish_post",
      label: "Send your first post",
      meta:
        params.publicationCount > 0
          ? `${params.publicationCount} published.`
          : "Schedule once content and accounts are ready.",
      href: "/publishing",
      complete: params.publicationCount > 0,
    },
  ] satisfies FirstRunChecklistItem[];
}
