import Link from "next/link";
import { notFound } from "next/navigation";

import { PublicationSocialMockup } from "@/app/history/publication/[id]/publication-social-mockup";
import { buildSignedPublicationMediaPath } from "@/lib/media/publication-media";
import { getPublicationInspectorState } from "@/lib/publishing/ops";

export const dynamic = "force-dynamic";

type PublicationDetailPageProps = {
  params: Promise<{
    id: string;
  }>;
};

function getFirstNonEmptyValue(values: Array<string | null | undefined>) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }

  return null;
}

function getBodyPreview(body: string | null | undefined, maxLength = 96) {
  const normalizedBody = body?.replace(/\s+/g, " ").trim();

  if (!normalizedBody) {
    return null;
  }

  if (normalizedBody.length <= maxLength) {
    return normalizedBody;
  }

  return `${normalizedBody.slice(0, maxLength - 1).trimEnd()}…`;
}

function getPublicationDisplayTitle(params: {
  variantTitle: string | null;
  contentItemTitle: string | null;
  variantBody: string;
}) {
  return (
    getFirstNonEmptyValue([params.variantTitle, params.contentItemTitle]) ??
    getBodyPreview(params.variantBody) ??
    "Untitled publication"
  );
}

function getWorkspaceDisplayName(name: string | null | undefined) {
  const normalized = name?.trim().replace(/\s+/g, " ");
  return normalized || "this workspace";
}

function formatDate(date: Date | null) {
  if (!date) {
    return "Not set";
  }

  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function formatMetricDate(date: Date | null) {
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

function PlatformIcon({
  platform,
  className,
}: {
  platform:
    | "linkedin"
    | "x"
    | "instagram"
    | "facebook"
    | "threads"
    | "tiktok"
    | "youtube";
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
    case "instagram":
      return (
        <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 20 20">
          <defs>
            <linearGradient id="history-publication-ig-gradient" x1="3" x2="17" y1="17" y2="3">
              <stop offset="0%" stopColor="#F58529" />
              <stop offset="45%" stopColor="#DD2A7B" />
              <stop offset="100%" stopColor="#515BD4" />
            </linearGradient>
          </defs>
          <rect
            fill="url(#history-publication-ig-gradient)"
            height="14"
            rx="4"
            width="14"
            x="3"
            y="3"
          />
          <rect height="8" rx="2.5" stroke="#fff" strokeWidth="1.4" width="8" x="6" y="6" />
          <circle cx="10" cy="10" r="1.9" stroke="#fff" strokeWidth="1.4" />
          <circle cx="13.5" cy="6.5" fill="#fff" r=".8" />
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
  }
}

function getLivePostHref(params: {
  platform:
    | "linkedin"
    | "x"
    | "instagram"
    | "facebook"
    | "threads"
    | "tiktok"
    | "youtube";
  externalPostId: string | null;
  platformHandle: string | null;
}) {
  const externalPostId = params.externalPostId?.trim();

  if (!externalPostId) {
    return null;
  }

  const handle = params.platformHandle?.trim().replace(/^@+/, "") ?? null;

  switch (params.platform) {
    case "x":
      return handle
        ? `https://x.com/${handle}/status/${externalPostId}`
        : `https://x.com/i/web/status/${externalPostId}`;
    case "linkedin":
      return `https://www.linkedin.com/feed/update/${externalPostId}`;
    case "threads":
      return handle
        ? `https://www.threads.net/@${handle}/post/${externalPostId}`
        : null;
    case "facebook":
      return `https://www.facebook.com/${externalPostId}`;
    case "instagram":
      return handle ? `https://www.instagram.com/${handle}/` : null;
    case "youtube":
      return `https://www.youtube.com/watch?v=${externalPostId}`;
    case "tiktok":
      return handle
        ? `https://www.tiktok.com/@${handle}/video/${externalPostId}`
        : null;
    default:
      return null;
  }
}

export default async function PublicationDetailPage({
  params,
}: PublicationDetailPageProps) {
  const resolvedParams = await params;
  const publicationId = Number(resolvedParams.id);

  if (!Number.isInteger(publicationId) || publicationId <= 0) {
    notFound();
  }

  const state = await getPublicationInspectorState(publicationId);

  if (state.status === "not_found") {
    notFound();
  }
  const { publication, media: mediaRows, workspace } = state;
  const workspaceName = getWorkspaceDisplayName(workspace.name);

  const displayTitle = getPublicationDisplayTitle({
    variantTitle: publication.titleSnapshot,
    contentItemTitle: publication.contentItemTitle,
    variantBody: publication.bodySnapshot,
  });
  const livePostHref = getLivePostHref({
    platform: publication.variantPlatform,
    externalPostId: publication.externalPostId,
    platformHandle: publication.platformHandle,
  });
  const previewMedia = mediaRows.map((media) => ({
    id: media.id,
    kind: media.kind,
    originalFilename: media.originalFilename,
    url: buildSignedPublicationMediaPath(media.id),
  }));
  const publishedAtLabel = formatDate(publication.publishedAt ?? publication.scheduledFor);
  const stageLabel = getStatusLabel(publication.status);

  return (
    <main>
      <div className="shell workspace-page publication-detail-page">
        <section className="publication-detail-header">
          <div className="publication-detail-header__copy">
            <div className="publication-detail-header__title-row">
              <span className="publication-detail-header__platform-badge">
                <PlatformIcon className="publication-detail-header__platform-icon" platform={publication.variantPlatform} />
              </span>
              <div className="publication-detail-header__title-group">
                <p className="publication-detail-header__eyebrow">Publication detail</p>
                <div className="publication-detail-header__headline-row">
                  <h1 className="publication-detail-header__title">Published post</h1>
                  <span className="publication-detail-header__status">{stageLabel}</span>
                </div>
                <p className="publication-detail-header__context">
                  {publication.accountLabel} on {publication.variantPlatform} in {workspaceName}
                </p>
              </div>
            </div>
          </div>
          <div className="publication-detail-header__actions">
            <Link
              className="publication-detail-header__action publication-detail-header__action--secondary"
              href={`/content/${publication.contentItemId}`}
            >
              Open original content
            </Link>
            {livePostHref ? (
              <Link
                className="publication-detail-header__action"
                href={livePostHref}
                rel="noreferrer"
                target="_blank"
              >
                View live post <span aria-hidden="true">↗</span>
              </Link>
            ) : null}
          </div>
        </section>

        <section className="publication-detail-layout">
          <article className="publication-detail-preview">
            <div className="publication-detail-preview__header">
              <h2 className="publication-detail-preview__title">Post preview</h2>
              <p className="publication-detail-preview__subtitle">
                Published {publishedAtLabel} from {workspaceName}
              </p>
            </div>
            <PublicationSocialMockup
              body={publication.bodySnapshot}
              displayName={
                publication.platformDisplayName?.trim() || publication.accountLabel
              }
              handle={publication.platformHandle?.trim() || publication.accountLabel}
              media={previewMedia}
              platform={publication.variantPlatform}
            />
          </article>

          <aside className="publication-detail-sidebar">
            <section className="publication-detail-sidebar__card">
              <div className="publication-detail-sidebar__card-header">
                <h2 className="publication-detail-sidebar__title">Delivery status</h2>
              </div>
              <dl className="publication-detail-sidebar__rows">
                <div className="publication-detail-sidebar__row">
                  <dt>Workspace</dt>
                  <dd>{workspaceName}</dd>
                </div>
                <div className="publication-detail-sidebar__row">
                  <dt>Account</dt>
                  <dd>{publication.accountLabel}</dd>
                </div>
                <div className="publication-detail-sidebar__row">
                  <dt>Platform</dt>
                  <dd className="publication-detail-sidebar__capitalize">
                    {publication.variantPlatform}
                  </dd>
                </div>
                <div className="publication-detail-sidebar__row">
                  <dt>Publish date</dt>
                  <dd>{formatMetricDate(publication.publishedAt ?? publication.scheduledFor)}</dd>
                </div>
                <div className="publication-detail-sidebar__row">
                  <dt>Stage</dt>
                  <dd>{stageLabel}</dd>
                </div>
              </dl>
            </section>
          </aside>
        </section>
      </div>
    </main>
  );
}
