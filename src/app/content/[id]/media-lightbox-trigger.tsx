"use client";

import Image from "next/image";
import { useSyncExternalStore, useState } from "react";
import { createPortal } from "react-dom";

type MediaLightboxTriggerProps = {
  alt: string;
  filename: string;
  kind: "image" | "video";
  src: string;
};

const emptySubscribe = () => () => {};
const getSnapshot = () => true;
const getServerSnapshot = () => false;

export function MediaLightboxTrigger({
  alt,
  filename,
  kind,
  src,
}: MediaLightboxTriggerProps) {
  const [open, setOpen] = useState(false);
  const mounted = useSyncExternalStore(emptySubscribe, getSnapshot, getServerSnapshot);

  const modal = open ? (
    <div
      className="media-lightbox"
      onClick={() => setOpen(false)}
      role="presentation"
    >
      <div
        aria-modal="true"
        className="media-lightbox__card"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
      >
        <div className="media-lightbox__header">
          <p className="media-lightbox__filename" title={filename}>
            {filename}
          </p>
          <button
            aria-label="Close image preview"
            className="media-lightbox__close"
            onClick={() => setOpen(false)}
            type="button"
          >
            <svg fill="none" viewBox="0 0 16 16">
              <path
                d="M4 4L12 12M12 4L4 12"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.5"
              />
            </svg>
          </button>
        </div>
        <div className="media-lightbox__image-wrap">
          {kind === "video" ? (
            <video
              className="media-lightbox__video"
              controls
              playsInline
              src={src}
            />
          ) : (
            <Image
              alt={alt}
              className="media-lightbox__image"
              height={1200}
              src={src}
              unoptimized
              width={1200}
            />
          )}
        </div>
      </div>
    </div>
  ) : null;

  return (
    <>
      <button
        aria-label={`Open ${filename}`}
        className="media-lightbox-trigger"
        onClick={() => setOpen(true)}
        type="button"
      >
        {kind === "video" ? (
          <span className="media-lightbox-trigger__video-wrap">
            <video
              aria-label={alt}
              className="media-lightbox-trigger__video"
              muted
              playsInline
              preload="metadata"
              src={src}
            />
            <span aria-hidden="true" className="media-lightbox-trigger__video-overlay">
              <svg fill="none" viewBox="0 0 16 16">
                <path
                  d="M6 4.75L11 8L6 11.25V4.75Z"
                  fill="currentColor"
                />
              </svg>
            </span>
          </span>
        ) : (
          <Image
            alt={alt}
            className="media-lightbox-trigger__image"
            height={48}
            src={src}
            unoptimized
            width={48}
          />
        )}
      </button>
      {mounted ? createPortal(modal, document.body) : null}
    </>
  );
}
