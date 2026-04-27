export type ConnectablePlatform =
  | "x"
  | "linkedin"
  | "instagram"
  | "facebook"
  | "threads"
  | "tiktok"
  | "youtube";

type PlatformCardCopy = {
  label: string;
  actionLabel: string;
  actionHref: string;
  emptyHeadline: string;
  connectedHeadline: (connectedCount: number) => string;
  description: string;
};

const PLATFORM_CARD_COPY: Record<ConnectablePlatform, PlatformCardCopy> = {
  x: {
    label: "X",
    actionLabel: "Connect another X account",
    actionHref: "/api/auth/x/start",
    emptyHeadline: "Connect X accounts here so the queue can publish to a real destination.",
    connectedHeadline: (connectedCount) =>
      `${connectedCount} X account${connectedCount === 1 ? "" : "s"} linked to this workspace.`,
    description:
      "OAuth 2.0 with PKCE is live for X, including token refresh support for scheduled publishing.",
  },
  linkedin: {
    label: "LinkedIn",
    actionLabel: "Connect another LinkedIn account",
    actionHref: "/api/auth/linkedin/start",
    emptyHeadline:
      "Connect one or more LinkedIn member accounts here before the publishing adapter lands.",
    connectedHeadline: (connectedCount) =>
      `${connectedCount} LinkedIn account${connectedCount === 1 ? "" : "s"} linked to this workspace.`,
    description:
      "3-legged OAuth is live for LinkedIn member connections, and text-only member publishing now uses the live worker path.",
  },
  instagram: {
    label: "Instagram",
    actionLabel: "Connect another Instagram account",
    actionHref: "/api/auth/instagram/start",
    emptyHeadline:
      "Connect a professional Instagram account directly here for scheduling and publishing.",
    connectedHeadline: (connectedCount) =>
      `${connectedCount} Instagram account${connectedCount === 1 ? "" : "s"} linked to this workspace.`,
    description:
      "Direct Instagram Login is now the primary connection path for professional Instagram accounts, separate from Facebook Page discovery.",
  },
  facebook: {
    label: "Facebook",
    actionLabel: "Connect another Facebook account",
    actionHref: "/api/auth/meta/start",
    emptyHeadline: "Connect Meta once here to discover Facebook Page destinations.",
    connectedHeadline: (connectedCount) =>
      `${connectedCount} Facebook destination${connectedCount === 1 ? "" : "s"} linked through Meta.`,
    description:
      "The shared Meta connect flow now discovers Facebook Pages that can become publishing destinations. Publishing lands in the next Meta slice.",
  },
  threads: {
    label: "Threads",
    actionLabel: "Connect another Threads account",
    actionHref: "/api/auth/threads/start",
    emptyHeadline:
      "Connect one or more Threads profiles here before text publishing lands in the next slice.",
    connectedHeadline: (connectedCount) =>
      `${connectedCount} Threads account${connectedCount === 1 ? "" : "s"} linked to this workspace.`,
    description:
      "OAuth is live for Threads profile connections. Text-only publishing is the next Threads slice on top of the shared text workflow.",
  },
  tiktok: {
    label: "TikTok",
    actionLabel: "Connect another TikTok account",
    actionHref: "/api/auth/tiktok/start",
    emptyHeadline:
      "Connect a TikTok creator account here so we can layer direct video publishing on top of the shared queue.",
    connectedHeadline: (connectedCount) =>
      `${connectedCount} TikTok account${connectedCount === 1 ? "" : "s"} linked to this workspace.`,
    description:
      "OAuth is live for TikTok creator accounts. The first publish slice will target TikTok's direct single-video post flow.",
  },
  youtube: {
    label: "YouTube",
    actionLabel: "Connect another YouTube channel",
    actionHref: "/api/auth/youtube/start",
    emptyHeadline: "Connect a YouTube channel here so future uploads can target a real destination.",
    connectedHeadline: (connectedCount) =>
      `${connectedCount} YouTube channel${connectedCount === 1 ? "" : "s"} linked to this workspace.`,
    description:
      "OAuth is live for YouTube channel connections. Single-video upload is the next YouTube publishing slice.",
  },
};

export function getConnectionPlatformCardCopy(
  platform: ConnectablePlatform,
  connectedCount: number,
) {
  const config = PLATFORM_CARD_COPY[platform];

  return {
    actionHref: config.actionHref,
    actionLabel: config.actionLabel,
    description: config.description,
    headline:
      connectedCount > 0 ? config.connectedHeadline(connectedCount) : config.emptyHeadline,
    label: config.label,
  };
}

export function getConnectionPlatformStartPath(platform: ConnectablePlatform) {
  return PLATFORM_CARD_COPY[platform].actionHref;
}
