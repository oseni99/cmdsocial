"use client";

import { useRef } from "react";

type LogoUploadProps = {
  uploadAction: (formData: FormData) => void;
  currentLogoUrl: string | null;
  initials: string;
};

export function LogoUpload({ uploadAction, currentLogoUrl, initials }: LogoUploadProps) {
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <form action={uploadAction} className="settings-logo-form" ref={formRef}>
      <label className="settings-logo-upload-target" title="Click to change logo">
        {currentLogoUrl ? (
          <img alt="" className="settings-identity-row__logo" src={currentLogoUrl} />
        ) : (
          <span className="settings-identity-row__badge">{initials}</span>
        )}
        <span aria-hidden="true" className="settings-logo-upload-target__overlay">
          <svg className="settings-logo-upload-target__icon" fill="none" height="16" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24" width="16">
            <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
            <circle cx="12" cy="13" r="4" />
          </svg>
        </span>
        <input
          accept="image/*"
          className="settings-logo-form__hidden-input"
          name="logo"
          onChange={() => formRef.current?.requestSubmit()}
          required
          type="file"
        />
      </label>
    </form>
  );
}
