"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { autosaveContentItem, updateContentItem } from "./actions";

type ContentStage = "idea" | "draft" | "ready";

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
  notes: string;
  stage: ContentStage;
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
  const [notes, setNotes] = useState(initialNotes);
  const [stage, setStage] = useState<ContentStage>(initialStage);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [autosaveMessage, setAutosaveMessage] = useState("All changes saved");
  const latestRequestIdRef = useRef(0);
  const lastSavedSnapshotRef = useRef(
    buildSnapshot({
      body: initialBody,
      notes: initialNotes,
      stage: initialStage,
    }),
  );

  const currentSnapshot = useMemo(
    () =>
      buildSnapshot({
        body,
        notes,
        stage,
      }),
    [body, notes, stage],
  );

  function updateDirtyState(nextValues: {
    body: string;
    notes: string;
    stage: ContentStage;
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
        notes,
        stage,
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
          setAutosaveMessage("Autosave paused. Use Save content to try again.");
        });
    }, AUTOSAVE_DELAY_MS);

    return () => window.clearTimeout(timeout);
  }, [body, contentItemId, currentSnapshot, notes, stage]);

  return (
    <form action={updateContentItem} className="form-stack">
      <input name="contentItemId" type="hidden" value={contentItemId} />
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
              notes,
              stage,
            });
          }}
          required
          rows={8}
          value={body}
        />
      </label>
      <label className="field">
        <span className="field__label">Notes</span>
        <textarea
          className="field__textarea"
          name="notes"
          onChange={(event) => {
            const nextNotes = event.target.value;
            setNotes(nextNotes);
            updateDirtyState({
              body,
              notes: nextNotes,
              stage,
            });
          }}
          placeholder="Optional internal notes for future editing or positioning."
          rows={4}
          value={notes}
        />
      </label>
      <label className="field">
        <span className="field__label">Stage</span>
        <select
          className="field__input"
          name="stage"
          onChange={(event) => {
            const nextStage = event.target.value as ContentStage;
            setStage(nextStage);
            updateDirtyState({
              body,
              notes,
              stage: nextStage,
            });
          }}
          value={stage}
        >
          <option value="idea">Idea</option>
          <option value="draft">Draft</option>
          <option value="ready">Ready</option>
        </select>
      </label>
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
      <button className="button" type="submit">
        Save content
      </button>
    </form>
  );
}
