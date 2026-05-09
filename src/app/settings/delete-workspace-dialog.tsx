"use client";

import { useRef, useState } from "react";

type DeleteWorkspaceDialogProps = {
  action: (formData: FormData) => void;
  workspaceName: string;
};

export function DeleteWorkspaceDialog({ action, workspaceName }: DeleteWorkspaceDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [confirmValue, setConfirmValue] = useState("");
  const isConfirmed = confirmValue === workspaceName;

  return (
    <>
      <button
        className="settings-text-btn settings-text-btn--danger"
        onClick={() => dialogRef.current?.showModal()}
        type="button"
      >
        Delete
      </button>
      <dialog className="delete-workspace-dialog" ref={dialogRef}>
        <div className="delete-workspace-dialog__content">
          <h3 className="delete-workspace-dialog__title">Delete workspace</h3>
          <p className="delete-workspace-dialog__copy">
            This will permanently remove all content, connections, and history.
            This action cannot be undone.
          </p>
          <form action={action} className="delete-workspace-dialog__form">
            <label className="settings-field">
              <span className="settings-field__label">
                Type <strong>{workspaceName}</strong> to confirm
              </span>
              <input
                autoComplete="off"
                className="settings-field__input"
                name="confirmationName"
                onChange={(e) => setConfirmValue(e.target.value)}
                required
                type="text"
                value={confirmValue}
              />
            </label>
            <div className="delete-workspace-dialog__actions">
              <button
                className="delete-workspace-dialog__cancel-btn"
                onClick={() => {
                  setConfirmValue("");
                  dialogRef.current?.close();
                }}
                type="button"
              >
                Cancel
              </button>
              <button
                className="delete-workspace-dialog__delete-btn"
                disabled={!isConfirmed}
                type="submit"
              >
                Delete workspace
              </button>
            </div>
          </form>
        </div>
      </dialog>
    </>
  );
}
