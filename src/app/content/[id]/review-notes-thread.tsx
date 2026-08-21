"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import type { ReviewNoteResolutionActionResult } from "./actions";

export type ReviewNotePresentation = {
  id: number;
  variantId: number;
  authorUserId: number | null;
  authorDisplayName: string | null;
  body: string;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  resolvedByUserId: number | null;
  resolvedByDisplayName: string | null;
};

type ReviewNoteResolutionAction = (input: {
  contentItemId: number;
  variantId: number;
  noteId: number;
}) => Promise<ReviewNoteResolutionActionResult>;

type ReviewNotesThreadProps = {
  canManageNotes: boolean;
  contentItemId: number;
  notes: ReviewNotePresentation[];
  reopenReviewNote: ReviewNoteResolutionAction;
  resolveReviewNote: ReviewNoteResolutionAction;
};

export function getReviewNoteResolutionControl(input: {
  canManageNotes: boolean;
  resolvedAt: string | null;
}): "resolve" | "reopen" | null {
  if (!input.canManageNotes) return null;
  return input.resolvedAt ? "reopen" : "resolve";
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  const hour = String(date.getUTCHours()).padStart(2, "0");
  const minute = String(date.getUTCMinutes()).padStart(2, "0");
  return `${year}-${month}-${day} ${hour}:${minute} UTC`;
}

export function ReviewNotesThread({
  canManageNotes,
  contentItemId,
  notes,
  reopenReviewNote,
  resolveReviewNote,
}: ReviewNotesThreadProps) {
  const router = useRouter();
  const [pendingNoteId, setPendingNoteId] = useState<number | null>(null);
  const [error, setError] = useState<{ noteId: number; message: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  if (notes.length === 0) {
    return (
      <p className="review-notes-thread__empty">
        No review notes yet for this channel version.
      </p>
    );
  }

  function changeResolution(note: ReviewNotePresentation) {
    const control = getReviewNoteResolutionControl({ canManageNotes, resolvedAt: note.resolvedAt });
    if (!control) return;

    setError(null);
    setPendingNoteId(note.id);
    startTransition(async () => {
      const action = control === "resolve" ? resolveReviewNote : reopenReviewNote;
      const result = await action({
        contentItemId,
        variantId: note.variantId,
        noteId: note.id,
      });

      if (result.status === "error") {
        setError({ noteId: note.id, message: result.message });
        setPendingNoteId(null);
        return;
      }

      router.refresh();
      setPendingNoteId(null);
    });
  }

  return (
    <ol className="review-notes-thread">
      {notes.map((note) => (
        <ReviewNoteItem
          key={note.id}
          canManageNotes={canManageNotes}
          errorMessage={error?.noteId === note.id ? error.message : null}
          isPending={isPending && pendingNoteId === note.id}
          note={note}
          onChangeResolution={changeResolution}
        />
      ))}
    </ol>
  );
}

type ReviewNoteItemProps = {
  canManageNotes: boolean;
  errorMessage: string | null;
  isPending: boolean;
  note: ReviewNotePresentation;
  onChangeResolution: (note: ReviewNotePresentation) => void;
};

function ReviewNoteItem({
  canManageNotes,
  errorMessage,
  isPending,
  note,
  onChangeResolution,
}: ReviewNoteItemProps) {
  const control = getReviewNoteResolutionControl({ canManageNotes, resolvedAt: note.resolvedAt });

  return (
    <li
      className={`review-notes-thread__item${note.resolvedAt ? " review-notes-thread__item--resolved" : ""}`}
    >
      <header className="review-notes-thread__meta">
        <span className="review-notes-thread__author">
          {note.authorDisplayName ?? "Removed teammate"}
        </span>
        <time className="review-notes-thread__timestamp" dateTime={note.createdAt}>
          {formatTimestamp(note.createdAt)}
        </time>
      </header>
      <p className="review-notes-thread__body">{note.body}</p>
      <footer className="review-notes-thread__footer">
        {note.resolvedAt ? (
          <p className="review-notes-thread__resolution">
            <span className="review-notes-thread__badge">Resolved</span>
            <span>
              by {note.resolvedByDisplayName ?? "Removed teammate"} ·{" "}
              <time dateTime={note.resolvedAt}>{formatTimestamp(note.resolvedAt)}</time>
            </span>
          </p>
        ) : (
          <span className="review-notes-thread__badge review-notes-thread__badge--open">Open</span>
        )}
        {control ? (
          <button
            className="review-notes-thread__action"
            disabled={isPending}
            onClick={() => onChangeResolution(note)}
            type="button"
          >
            {isPending ? "Saving…" : control === "resolve" ? "Resolve" : "Reopen"}
          </button>
        ) : null}
      </footer>
      {errorMessage ? (
        <p className="review-notes-thread__error" role="alert">{errorMessage}</p>
      ) : null}
    </li>
  );
}
