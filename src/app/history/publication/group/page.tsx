import Link from "next/link";
import { notFound } from "next/navigation";

import {
  getGroupedPublicationsState,
  getGroupedPublicationsStateByPublishingHistoryGroupId,
  isPublishingHistoryGroupId,
} from "@/lib/publishing/ops";
import { buildSignedPublicationMediaPath } from "@/lib/media/publication-media";

export const dynamic = "force-dynamic";

type GroupPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function getParam(
  searchParams: Record<string, string | string[] | undefined>,
  key: string,
) {
  const value = searchParams[key];
  return Array.isArray(value) ? value[0] : value;
}

function formatDate(date: Date | null) {
  if (!date) {
    return "Not set";
  }

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function getStatusLabel(status: string) {
  switch (status) {
    case "published":
      return "Published";
    case "failed":
      return "Failed";
    case "reconnect_needed":
      return "Reconnect needed";
    case "canceled":
      return "Paused";
    case "publishing":
      return "Sending";
    case "scheduled":
      return "Scheduled";
    default:
      return status;
  }
}

function getStatusTone(status: string) {
  switch (status) {
    case "published":
      return "success";
    case "failed":
      return "error";
    case "reconnect_needed":
    case "canceled":
      return "warning";
    case "publishing":
      return "info";
    case "scheduled":
      return "neutral";
    default:
      return "neutral";
  }
}

function getPlatformLabel(platform: string) {
  switch (platform) {
    case "x":
      return "X";
    case "linkedin":
      return "LinkedIn";
    case "instagram":
      return "Instagram";
    case "facebook":
      return "Facebook";
    case "threads":
      return "Threads";
    case "tiktok":
      return "TikTok";
    case "youtube":
      return "YouTube";
    default:
      return platform;
  }
}

function PlatformIcon({
  platform,
  className,
}: {
  platform: string;
  className?: string;
}) {
  switch (platform) {
    case "x":
      return (
        <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 20 20">
          <path
            d="M14.98 3.2H17.48L12.01 9.45L18.44 18H13.66L9.72 12.82L5.15 18H2.64L8.5 11.33L2.34 3.2H7.25L10.82 7.95L14.98 3.2Z"
            fill="currentColor"
          />
        </svg>
      );
    case "linkedin":
      return (
        <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 20 20">
          <rect fill="currentColor" height="14" rx="2.6" width="14" x="3" y="3" />
          <path
            d="M7.2 8.2V13M10 13V9.8C10 8.95 10.46 8.4 11.28 8.4C12.08 8.4 12.5 8.94 12.5 9.8V13M7.2 6.8C7.2 7.19 6.89 7.5 6.5 7.5C6.11 7.5 5.8 7.19 5.8 6.8C5.8 6.41 6.11 6.1 6.5 6.1C6.89 6.1 7.2 6.41 7.2 6.8Z"
            stroke="#fff"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.3"
          />
        </svg>
      );
    case "facebook":
      return (
        <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 20 20">
          <circle cx="10" cy="10" fill="currentColor" r="7" />
          <path
            d="M10.85 14V10.42H12.28L12.5 8.83H10.85V7.85C10.85 7.39 11.07 7.07 11.82 7.07H12.67V5.62C12.51 5.6 12.08 5.56 11.46 5.56C10.03 5.56 9.12 6.4 9.12 8.08V8.83H7.84V10.42H9.12V14"
            fill="#fff"
          />
        </svg>
      );
    case "threads":
      return (
        <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 20 20">
          <path
            d="M13.86 8.45C13.72 6.9 12.82 5.71 11.52 5.08C10.36 4.52 8.95 4.44 7.62 4.86C5.45 5.54 4.02 7.49 4.02 9.81C4.02 12.45 5.98 14.55 8.62 14.55H8.65C10.84 14.55 12.6 13.56 13.37 11.88C13.94 10.62 14 9.2 13.86 8.45ZM8.72 12.88H8.7C7.02 12.88 5.79 11.61 5.79 9.85C5.79 8.27 6.72 6.95 8.15 6.5C9.02 6.22 9.93 6.28 10.7 6.65C11.44 7.01 11.98 7.71 12.13 8.65C11.97 8.59 11.79 8.55 11.59 8.52C11.24 7.62 10.34 7 9.19 7C7.75 7 6.66 8.08 6.66 9.5C6.66 10.87 7.65 11.92 8.94 11.92C9.73 11.92 10.44 11.49 10.88 10.82C11.23 10.89 11.51 11.01 11.71 11.17C11.19 12.22 10.1 12.88 8.72 12.88Z"
            fill="currentColor"
          />
        </svg>
      );
    case "tiktok":
      return (
        <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 20 20">
          <path
            d="M11.58 5.12C12.1 6.05 13.01 6.7 14.15 6.89V8.64C13.25 8.58 12.34 8.3 11.58 7.8V11.87C11.58 13.99 9.98 15.59 7.92 15.59C5.87 15.59 4.27 13.99 4.27 11.94C4.27 9.99 5.72 8.48 7.64 8.29V10.16C6.82 10.34 6.23 11.04 6.23 11.94C6.23 12.95 6.99 13.71 7.92 13.71C8.94 13.71 9.63 13.01 9.63 11.94V4.17H11.58V5.12Z"
            fill="currentColor"
          />
        </svg>
      );
    case "youtube":
      return (
        <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 20 20">
          <path
            d="M17.13 6.31C16.78 5.37 16.05 4.63 15.11 4.29C13.41 3.67 10.67 3.67 10.67 3.67C10.67 3.67 7.92 3.67 6.22 4.29C5.28 4.63 4.55 5.37 4.2 6.31C3.58 8.01 3.58 10 3.58 10C3.58 10 3.58 11.99 4.2 13.69C4.55 14.63 5.28 15.37 6.22 15.71C7.92 16.33 10.67 16.33 10.67 16.33C10.67 16.33 13.41 16.33 15.11 15.71C16.05 15.37 16.78 14.63 17.13 13.69C17.75 11.99 17.75 10 17.75 10C17.75 10 17.75 8.01 17.13 6.31Z"
            fill="currentColor"
          />
          <path d="M9.49 12.57L12.96 10L9.49 7.43V12.57Z" fill="#fff" />
        </svg>
      );
    default:
      return null;
  }
}

function getLivePostHref(params: {
  platform: string;
  externalPostId: string | null;
  platformHandle: string | null;
}) {
  const externalPostId = params.externalPostId?.trim();
  if (!externalPostId) return null;

  const handle = params.platformHandle?.trim().replace(/^@+/, "") ?? null;

  switch (params.platform) {
    case "x":
      return handle
        ? `https://x.com/${handle}/status/${externalPostId}`
        : `https://x.com/i/web/status/${externalPostId}`;
    case "linkedin":
      return `https://www.linkedin.com/feed/update/${externalPostId}`;
    case "threads":
      return handle ? `https://www.threads.net/@${handle}/post/${externalPostId}` : null;
    case "facebook":
      return `https://www.facebook.com/${externalPostId}`;
    case "youtube":
      return `https://www.youtube.com/watch?v=${externalPostId}`;
    case "tiktok":
      return handle ? `https://www.tiktok.com/@${handle}/video/${externalPostId}` : null;
    default:
      return null;
  }
}

export default async function PublicationGroupPage({ searchParams }: GroupPageProps) {
  const resolvedParams = (await searchParams) ?? {};
  const groupId = getParam(resolvedParams, "groupId");

  if (isPublishingHistoryGroupId(groupId)) {
    const state = await getGroupedPublicationsStateByPublishingHistoryGroupId(groupId);

    if (state.status === "not_found") {
      notFound();
    }

    return renderPublicationGroupPage(state);
  }

  const contentItemIdStr = getParam(resolvedParams, "contentItemId");
  const bucketStr = getParam(resolvedParams, "bucket");
  const scheduledForStr = getParam(resolvedParams, "scheduledFor");
  const scheduledForTrimmed =
    typeof scheduledForStr === "string" ? scheduledForStr.trim() : "";

  const contentItemId = Number(contentItemIdStr);

  if (!Number.isInteger(contentItemId)) {
    notFound();
  }

  const hasScheduledFor = scheduledForTrimmed.length > 0;
  const bucket = Number(bucketStr);

  if (!hasScheduledFor && !Number.isInteger(bucket)) {
    notFound();
  }

  const state = await getGroupedPublicationsState(
    contentItemId,
    bucket,
    hasScheduledFor ? { scheduledFor: scheduledForTrimmed } : undefined,
  );

  if (state.status === "not_found") {
    notFound();
  }

  return renderPublicationGroupPage(state);
}

function renderPublicationGroupPage(
  state: Extract<
    Awaited<
      ReturnType<
        | typeof getGroupedPublicationsState
        | typeof getGroupedPublicationsStateByPublishingHistoryGroupId
      >
    >,
    { status: "ready" }
  >,
) {
  const { publications: pubs, workspace, mediaByPublication } = state;
  const workspaceName = workspace.name?.trim() || "this workspace";
  const firstPub = pubs[0];
  const displayTitle = firstPub.titleSnapshot?.trim() || firstPub.contentItemTitle?.trim() || null;
  const bodySnippet = firstPub.bodySnapshot?.trim();
  const headline = displayTitle || (bodySnippet && bodySnippet.length > 80 ? `${bodySnippet.slice(0, 77).trimEnd()}…` : bodySnippet) || null;
  const scheduledLabel = formatDate(firstPub.scheduledFor);

  return (
    <main>
      <div className="shell workspace-page pub-group-page">
        <section className="pub-group-header">
          <div className="pub-group-header__copy">
            <p className="pub-group-header__eyebrow">Publishing group</p>
            {headline ? (
              <h1 className="pub-group-header__title">{headline}</h1>
            ) : null}
            <p className="pub-group-header__context">
              {pubs.length} channel{pubs.length === 1 ? "" : "s"} · Scheduled {scheduledLabel} · {workspaceName}
            </p>
          </div>
          <div className="pub-group-header__actions">
            <Link
              className="pub-group-header__action pub-group-header__action--primary"
              href={`/content/${firstPub.contentItemId}`}
            >
              Open original content
            </Link>
            <Link className="pub-group-header__action" href="/publishing">
              Back to publishing
            </Link>
          </div>
        </section>

        <section className="pub-group-list">
          {pubs.map((pub) => {
            const stageLabel = getStatusLabel(pub.status);
            const tone = getStatusTone(pub.status);
            const platformLabel = getPlatformLabel(pub.variantPlatform);
            const timeLabel = formatDate(pub.publishedAt ?? pub.scheduledFor);
            const liveHref = getLivePostHref({
              platform: pub.variantPlatform,
              externalPostId: pub.externalPostId,
              platformHandle: pub.platformHandle,
            });
            const media = mediaByPublication.get(pub.id) ?? [];

            return (
              <article className="pub-group-card" key={pub.id}>
                <div className="pub-group-card__header">
                  <div className="pub-group-card__platform">
                    <span className={`pub-group-card__platform-badge pub-group-card__platform-badge--${pub.variantPlatform}`}>
                      <PlatformIcon className="pub-group-card__platform-icon" platform={pub.variantPlatform} />
                    </span>
                    <div className="pub-group-card__platform-info">
                      <p className="pub-group-card__platform-name">{platformLabel}</p>
                      <p className="pub-group-card__account">{pub.accountLabel}</p>
                    </div>
                  </div>
                  <div className="pub-group-card__meta">
                    <span className={`pub-group-card__status pub-group-card__status--${tone}`}>
                      {stageLabel}
                    </span>
                    <span className="pub-group-card__time">{timeLabel}</span>
                  </div>
                </div>

                {pub.bodySnapshot ? (
                  <p className="pub-group-card__body">{pub.bodySnapshot}</p>
                ) : null}

                {media.length > 0 ? (
                  <div className="pub-group-card__media">
                    {media.map((m) => (
                      <div className="pub-group-card__media-item" key={m.id}>
                        {m.kind.startsWith("video") ? (
                          <video
                            className="pub-group-card__media-asset"
                            controls
                            preload="metadata"
                            src={buildSignedPublicationMediaPath(m.id)}
                          />
                        ) : (
                          <img
                            alt={m.originalFilename ?? "Publication media"}
                            className="pub-group-card__media-asset"
                            src={buildSignedPublicationMediaPath(m.id)}
                          />
                        )}
                      </div>
                    ))}
                  </div>
                ) : null}

                <div className="pub-group-card__actions">
                  <Link className="pub-group-card__action" href={`/history/publication/${pub.id}`}>
                    View details
                  </Link>
                  {liveHref ? (
                    <Link
                      className="pub-group-card__action"
                      href={liveHref}
                      rel="noreferrer"
                      target="_blank"
                    >
                      View live post <span aria-hidden="true">↗</span>
                    </Link>
                  ) : null}
                </div>
              </article>
            );
          })}
        </section>
      </div>
    </main>
  );
}
