"use client";

import { useMemo, useState } from "react";

type PublicationSocialMockupProps = {
  body: string;
  displayName: string;
  handle: string;
  media: Array<{
    id: number;
    kind: "image" | "video";
    originalFilename: string | null;
    url: string;
  }>;
  platform:
    | "linkedin"
    | "x"
    | "instagram"
    | "facebook"
    | "threads"
    | "tiktok"
    | "youtube";
};

function getInitials(name: string) {
  const segments = name.trim().split(/\s+/).filter(Boolean);

  if (segments.length === 0) {
    return "U";
  }

  if (segments.length === 1) {
    return segments[0].slice(0, 2).toUpperCase();
  }

  return `${segments[0][0] ?? ""}${segments[1][0] ?? ""}`.toUpperCase();
}

function PlatformIcon({
  platform,
}: {
  platform:
    | "linkedin"
    | "x"
    | "instagram"
    | "facebook"
    | "threads"
    | "tiktok"
    | "youtube";
}) {
  switch (platform) {
    case "x":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <path
            d="M14.98 3.2H17.48L12.01 9.45L18.44 18H13.66L9.72 12.82L5.15 18H2.64L8.5 11.33L2.34 3.2H7.25L10.82 7.95L14.98 3.2Z"
            fill="currentColor"
          />
        </svg>
      );
    case "linkedin":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <rect fill="currentColor" height="14" rx="2.6" width="14" x="3" y="3" />
          <path
            d="M7.2 8.2V13M10 13V9.8C10 8.95 10.46 8.4 11.28 8.4C12.08 8.4 12.5 8.94 12.5 9.8V13M7.2 6.8C7.2 7.19 6.89 7.5 6.5 7.5C6.11 7.5 5.8 7.19 5.8 6.8C5.8 6.41 6.11 6.1 6.5 6.1C6.89 6.1 7.2 6.41 7.2 6.8Z"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.3"
          />
        </svg>
      );
    case "instagram":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <path
            d="M10 5.8C7.68 5.8 5.8 7.68 5.8 10C5.8 12.32 7.68 14.2 10 14.2C12.32 14.2 14.2 12.32 14.2 10C14.2 7.68 12.32 5.8 10 5.8ZM10 12.68C8.52 12.68 7.32 11.48 7.32 10C7.32 8.52 8.52 7.32 10 7.32C11.48 7.32 12.68 8.52 12.68 10C12.68 11.48 11.48 12.68 10 12.68ZM14.36 5.62C14.36 6.16 13.92 6.6 13.38 6.6C12.84 6.6 12.4 6.16 12.4 5.62C12.4 5.08 12.84 4.64 13.38 4.64C13.92 4.64 14.36 5.08 14.36 5.62ZM17.16 6.62C17.1 5.34 16.81 4.2 15.87 3.27C14.94 2.34 13.8 2.05 12.52 1.99C11.2 1.91 8.8 1.91 7.48 1.99C6.2 2.05 5.06 2.34 4.13 3.27C3.19 4.2 2.9 5.34 2.84 6.62C2.76 7.94 2.76 10.34 2.84 11.66C2.9 12.94 3.19 14.08 4.13 15.01C5.06 15.94 6.2 16.23 7.48 16.29C8.8 16.37 11.2 16.37 12.52 16.29C13.8 16.23 14.94 15.94 15.87 15.01C16.81 14.08 17.1 12.94 17.16 11.66C17.24 10.34 17.24 7.94 17.16 6.62ZM15.35 14.64C14.57 15.42 13.54 15.85 12.44 15.91C11.14 15.99 8.86 15.99 7.56 15.91C6.46 15.85 5.43 15.42 4.65 14.64C3.87 13.86 3.44 12.83 3.38 11.73C3.3 10.43 3.3 8.15 3.38 6.85C3.44 5.75 3.87 4.72 4.65 3.94C5.43 3.16 6.46 2.73 7.56 2.67C8.86 2.59 11.14 2.59 12.44 2.67C13.54 2.73 14.57 3.16 15.35 3.94C16.13 4.72 16.56 5.75 16.62 6.85C16.7 8.15 16.7 10.43 16.62 11.73C16.56 12.83 16.13 13.86 15.35 14.64Z"
            fill="currentColor"
          />
        </svg>
      );
    case "facebook":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <circle cx="10" cy="10" fill="currentColor" r="7" />
          <path
            d="M10.85 14V10.42H12.28L12.5 8.83H10.85V7.85C10.85 7.39 11.07 7.07 11.82 7.07H12.67V5.62C12.51 5.6 12.08 5.56 11.46 5.56C10.03 5.56 9.12 6.4 9.12 8.08V8.83H7.84V10.42H9.12V14"
            fill="#ffffff"
          />
        </svg>
      );
    case "threads":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <path
            d="M13.86 8.45C13.72 6.9 12.82 5.71 11.52 5.08C10.36 4.52 8.95 4.44 7.62 4.86C5.45 5.54 4.02 7.49 4.02 9.81C4.02 12.45 5.98 14.55 8.62 14.55H8.65C10.84 14.55 12.6 13.56 13.37 11.88C13.94 10.62 14 9.2 13.86 8.45Z"
            fill="currentColor"
          />
        </svg>
      );
    case "tiktok":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <path
            d="M11.58 5.12C12.1 6.05 13.01 6.7 14.15 6.89V8.64C13.25 8.58 12.34 8.3 11.58 7.8V11.87C11.58 13.99 9.98 15.59 7.92 15.59C5.87 15.59 4.27 13.99 4.27 11.94C4.27 9.99 5.72 8.48 7.64 8.29V10.16C6.82 10.34 6.23 11.04 6.23 11.94C6.23 12.95 6.99 13.71 7.92 13.71C8.94 13.71 9.63 13.01 9.63 11.94V4.17H11.58V5.12Z"
            fill="currentColor"
          />
        </svg>
      );
    case "youtube":
      return (
        <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
          <path
            d="M17.13 6.31C16.78 5.37 16.05 4.63 15.11 4.29C13.41 3.67 10.67 3.67 10.67 3.67C10.67 3.67 7.92 3.67 6.22 4.29C5.28 4.63 4.55 5.37 4.2 6.31C3.58 8.01 3.58 10 3.58 10C3.58 10 3.58 11.99 4.2 13.69C4.55 14.63 5.28 15.37 6.22 15.71C7.92 16.33 10.67 16.33 10.67 16.33C10.67 16.33 13.41 16.33 15.11 15.71C16.05 15.37 16.78 14.63 17.13 13.69C17.75 11.99 17.75 10 17.75 10C17.75 10 17.75 8.01 17.13 6.31Z"
            fill="currentColor"
          />
          <path d="M9.49 12.57L12.96 10L9.49 7.43V12.57Z" fill="#ffffff" />
        </svg>
      );
  }
}

export function PublicationSocialMockup({
  body,
  displayName,
  handle,
  media,
  platform,
}: PublicationSocialMockupProps) {
  const [failedImageIds, setFailedImageIds] = useState<number[]>([]);
  const normalizedBody = useMemo(() => body.trim(), [body]);
  const initials = useMemo(() => getInitials(displayName), [displayName]);
  const normalizedHandle = handle.startsWith("@") ? handle : `@${handle}`;

  return (
    <div
      style={{
        marginTop: "1rem",
        padding: "1rem",
        background: "#fafafa",
        border: "1px solid rgba(13, 13, 13, 0.08)",
        borderRadius: "1rem",
        maxWidth: "42rem",
        maxHeight: "600px",
        overflowY: "auto",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "0.75rem",
          marginBottom: "0.75rem",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.75rem",
            minWidth: 0,
            flex: 1,
          }}
        >
          <div
            style={{
              width: "2.5rem",
              height: "2.5rem",
              borderRadius: "999px",
              background: "rgba(0, 0, 0, 0.1)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "14px",
              fontWeight: 500,
              color: "#666666",
              flexShrink: 0,
            }}
          >
            {initials}
          </div>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              minWidth: 0,
            }}
          >
            <span
              style={{
                fontSize: "14px",
                fontWeight: 700,
                color: "#0d0d0d",
                lineHeight: 1.15,
              }}
            >
              {displayName}
            </span>
            <span
              style={{
                fontSize: "13px",
                color: "#888888",
                lineHeight: 1.15,
              }}
            >
              {normalizedHandle}
            </span>
          </div>
        </div>
        <div
          style={{
            width: "1rem",
            height: "1rem",
            color: "#888888",
            flexShrink: 0,
          }}
        >
          <PlatformIcon platform={platform} />
        </div>
      </div>

      <div
        style={{
          whiteSpace: "pre-wrap",
          fontSize: "15px",
          lineHeight: 1.7,
          color: "#111111",
          fontWeight: 400,
          wordBreak: "break-word",
          marginBottom: media.length > 0 ? "0.75rem" : 0,
        }}
      >
        {normalizedBody}
      </div>

      {media.map((item) => {
        if (item.kind === "video") {
          return (
            <video
              controls
              key={item.id}
              playsInline
              preload="metadata"
              src={item.url}
              style={{
                width: "100%",
                height: "auto",
                maxHeight: "400px",
                objectFit: "cover",
                borderRadius: "0.75rem",
                border: "1px solid rgba(13, 13, 13, 0.05)",
                background: "#000000",
                display: "block",
              }}
            />
          );
        }

        if (failedImageIds.includes(item.id)) {
          return (
            <div
              key={item.id}
              style={{
                width: "100%",
                minHeight: "200px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                borderRadius: "0.75rem",
                background: "rgba(0, 0, 0, 0.05)",
                color: "#666666",
                fontSize: "14px",
                border: "1px solid rgba(13, 13, 13, 0.05)",
                textAlign: "center",
                padding: "1rem",
              }}
            >
              Media preview unavailable
            </div>
          );
        }

        return (
          <img
            alt=""
            key={item.id}
            onError={() =>
              setFailedImageIds((current) =>
                current.includes(item.id) ? current : [...current, item.id],
              )
            }
            src={item.url}
            style={{
              width: "100%",
              height: "auto",
              maxHeight: "400px",
              objectFit: "cover",
              borderRadius: "0.75rem",
              border: "1px solid rgba(13, 13, 13, 0.05)",
              display: "block",
            }}
          />
        );
      })}
    </div>
  );
}
