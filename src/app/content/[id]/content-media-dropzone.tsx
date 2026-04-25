"use client";

import { useRef, useState } from "react";

import { uploadContentImage } from "./actions";

type ContentMediaDropzoneProps = {
  contentItemId: number;
};

export function ContentMediaDropzone({ contentItemId }: ContentMediaDropzoneProps) {
  const formRef = useRef<HTMLFormElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  function submitSelectedFile(fileList: FileList) {
    const input = inputRef.current;

    if (!input || fileList.length === 0) {
      return;
    }

    const dataTransfer = new DataTransfer();

    Array.from(fileList).forEach((file) => {
      dataTransfer.items.add(file);
    });

    input.files = dataTransfer.files;
    formRef.current?.requestSubmit();
  }

  return (
    <form action={uploadContentImage} className="form-stack" ref={formRef}>
      <input name="contentItemId" type="hidden" value={contentItemId} />
      <label
        className={`media-dropzone field ${isDragging ? "media-dropzone--active" : ""}`}
        onDragEnter={(event) => {
          event.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={(event) => {
          event.preventDefault();

          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setIsDragging(false);
          }
        }}
        onDragOver={(event) => {
          event.preventDefault();
          setIsDragging(true);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setIsDragging(false);

          if (event.dataTransfer.files.length > 0) {
            submitSelectedFile(event.dataTransfer.files);
          }
        }}
      >
        <span aria-hidden="true" className="media-dropzone__icon">
          <svg fill="none" viewBox="0 0 24 24">
            <path
              d="M7.5 16.5L10.5 13.5L13 16L16.5 12.5L19.5 15.5M8 20H16C18.21 20 20 18.21 20 16V8C20 5.79 18.21 4 16 4H8C5.79 4 4 5.79 4 8V16C4 18.21 5.79 20 8 20ZM9 9.5C9 10.33 8.33 11 7.5 11C6.67 11 6 10.33 6 9.5C6 8.67 6.67 8 7.5 8C8.33 8 9 8.67 9 9.5Z"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="1.5"
            />
          </svg>
        </span>
        <span className="media-dropzone__title">Click or drag media here</span>
        <span className="media-dropzone__copy">
          PNG, JPG, WEBP, MP4, MOV, and WEBM source files are supported.
        </span>
        <input
          accept="image/*,video/mp4,video/quicktime,video/webm"
          className="media-dropzone__input"
          name="image"
          onChange={(event) => {
            if (event.currentTarget.files?.length) {
              submitSelectedFile(event.currentTarget.files);
            }
          }}
          ref={inputRef}
          type="file"
        />
      </label>
      <div className="action-row">
        <button className="button--ghost" type="submit">
          Upload source media
        </button>
      </div>
    </form>
  );
}
