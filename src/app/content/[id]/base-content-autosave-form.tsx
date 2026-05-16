"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { SafeLinkPreview } from "@/components/content/safe-link-preview";
import { extractSafeLinkPreview } from "@/lib/content/link-preview";
import { autosaveContentItem, updateContentItem } from "./actions";

type ContentStage = "draft" | "ready";

type BaseContentAutosaveFormProps = {
  contentItemId: number;
  initialBody: string;
  initialNotes: string;
  initialStage: ContentStage;
  showManualError: boolean;
  manualErrorMessage: string | undefined;
};

type SaveState = "saved" | "unsaved" | "saving" | "error";

const AUTOSAVE_DELAY_MS = 900;

function buildSnapshot(params: {
  body: string;
}) {
  return JSON.stringify(params);
}

export function BaseContentAutosaveForm({
  contentItemId,
  initialBody,
  initialNotes,
  initialStage,
  showManualError,
  manualErrorMessage,
}: BaseContentAutosaveFormProps) {
  const [body, setBody] = useState(initialBody);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [autosaveMessage, setAutosaveMessage] = useState("All changes saved");
  const latestRequestIdRef = useRef(0);
  const lastSavedSnapshotRef = useRef(
    buildSnapshot({
      body: initialBody,
    }),
  );

  const currentSnapshot = useMemo(
    () =>
      buildSnapshot({
        body,
      }),
    [body],
  );
  const linkPreview = useMemo(() => extractSafeLinkPreview(body), [body]);

  function updateDirtyState(nextValues: {
    body: string;
  }) {
    if (buildSnapshot(nextValues) === lastSavedSnapshotRef.current) {
      setSaveState("saved");
      setAutosaveMessage("All changes saved");
      return;
    }

    setSaveState("unsaved");
    setAutosaveMessage("Changes not saved yet");
  }

  useEffect(() => {
    if (currentSnapshot === lastSavedSnapshotRef.current) {
      return;
    }

    const timeout = window.setTimeout(() => {
      const requestId = latestRequestIdRef.current + 1;
      latestRequestIdRef.current = requestId;
      setSaveState("saving");
      setAutosaveMessage("Saving changes...");

      void autosaveContentItem({
        contentItemId,
        body,
        notes: initialNotes,
        stage: initialStage,
      })
        .then((result) => {
          if (latestRequestIdRef.current !== requestId) {
            return;
          }

          if (result.status === "error") {
            setSaveState("error");
            setAutosaveMessage(result.message);
            return;
          }

          lastSavedSnapshotRef.current = currentSnapshot;
          setSaveState("saved");
          setAutosaveMessage("Saved just now");
        })
        .catch(() => {
          if (latestRequestIdRef.current !== requestId) {
            return;
          }

          setSaveState("error");
          setAutosaveMessage("Autosave paused. Use Save Draft to try again.");
        });
    }, AUTOSAVE_DELAY_MS);

    return () => window.clearTimeout(timeout);
  }, [body, contentItemId, currentSnapshot, initialNotes, initialStage]);

  return (
    <form action={updateContentItem} className="form-stack" id="base-content-form">
      <input name="contentItemId" type="hidden" value={contentItemId} />
      <input name="notes" type="hidden" value={initialNotes} />
      <input name="stage" type="hidden" value={initialStage} />
      <label className="field">
        <span className="field__label">Core content</span>
        <textarea
          className="field__textarea"
          name="body"
          onChange={(event) => {
            const nextBody = event.target.value;
            setBody(nextBody);
            updateDirtyState({
              body: nextBody,
            });
          }}
          required
          rows={10}
          value={body}
        />
      </label>
      <SafeLinkPreview label="Link in main post" preview={linkPreview} />
      <p
        aria-live="polite"
        className={`autosave-status autosave-status--${saveState}`}
      >
        <span className="autosave-status__dot" aria-hidden="true" />
        {autosaveMessage}
      </p>
      {showManualError ? (
        <p className="form-feedback form-feedback--error">{manualErrorMessage}</p>
      ) : null}
    </form>
  );
}
