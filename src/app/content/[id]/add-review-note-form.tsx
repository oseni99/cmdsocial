"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import type { VariantReviewState } from "@/lib/content/variant-settings";

import { addReviewNote } from "./actions";
import {
  type SaveState,
  usePlatformEditorReviewState,
} from "./platform-editor-autosave-form";

export type AddReviewNoteFormResult =
  | { status: "success" }
  | { status: "error"; message: string };

type ApproveWithNoteAction = (input: {
  contentItemId: number;
  variantId: number;
  body: string;
}) => Promise<AddReviewNoteFormResult>;

type AddReviewNoteFormProps = {
  contentItemId: number;
  variantId: number;
  channelLabel: string;
  reviewState: VariantReviewState;
  canApprove: boolean;
  approveWithNote?: ApproveWithNoteAction;
  requestChangesWithNote?: ApproveWithNoteAction;
};

type ReviewNoteActionKind = "add" | "approve_with_note" | "request_changes";

export function shouldRefreshEditorAfterReviewNoteAction(
  kind: ReviewNoteActionKind,
  status: AddReviewNoteFormResult["status"],
) {
  return kind === "request_changes" && status === "success";
}

export function canApproveWithReviewNote({
  canApprove,
  hasApproveAction,
  reviewState,
  saveState,
}: {
  canApprove: boolean;
  hasApproveAction: boolean;
  reviewState: VariantReviewState;
  saveState: SaveState;
}) {
  return (
    canApprove &&
    hasApproveAction &&
    reviewState === "ready_for_review" &&
    saveState === "saved"
  );
}

export function AddReviewNoteForm({
  contentItemId,
  variantId,
  channelLabel,
  reviewState,
  canApprove,
  approveWithNote,
  requestChangesWithNote,
}: AddReviewNoteFormProps) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const liveEditorState = usePlatformEditorReviewState();
  const effectiveReviewState = liveEditorState?.reviewState ?? reviewState;
  const editorSaveState = liveEditorState?.saveState ?? "saved";

  const showApproveWithNote =
    canApprove && effectiveReviewState === "ready_for_review" && Boolean(approveWithNote);
  const showRequestChanges =
    canApprove && effectiveReviewState === "ready_for_review" && Boolean(requestChangesWithNote);
  const approveWithNoteEnabled = canApproveWithReviewNote({
    canApprove,
    hasApproveAction: Boolean(approveWithNote),
    reviewState: effectiveReviewState,
    saveState: editorSaveState,
  });
  const trimmedBody = body.trim();
  const hasBody = trimmedBody.length > 0;

  function runSubmit(kind: ReviewNoteActionKind) {
    setError(null);
    startTransition(async () => {
      const action = kind === "approve_with_note" && approveWithNote
        ? approveWithNote
        : kind === "request_changes" && requestChangesWithNote
          ? requestChangesWithNote
          : addReviewNote;

      const result = await action({
        contentItemId,
        variantId,
        body: trimmedBody,
      });

      if (result.status === "error") {
        setError(result.message);
        return;
      }
      setBody("");
      if (shouldRefreshEditorAfterReviewNoteAction(kind, result.status)) {
        router.refresh();
      }
    });
  }

  return (
    <div className="add-review-note-form">
      <label className="add-review-note-form__label" htmlFor={`review-note-${variantId}`}>
        Add review note
      </label>
      <textarea
        className="add-review-note-form__textarea"
        disabled={isPending}
        id={`review-note-${variantId}`}
        onChange={(event) => setBody(event.target.value)}
        placeholder={`Leave feedback for this ${channelLabel} version`}
        rows={3}
        value={body}
      />
      {error ? (
        <p className="add-review-note-form__error">{error}</p>
      ) : null}
      <div className="add-review-note-form__actions">
        <button
          className="add-review-note-form__btn"
          disabled={isPending || !hasBody}
          onClick={() => runSubmit("add")}
          type="button"
        >
          {isPending ? "Saving..." : "Add note"}
        </button>
        {showApproveWithNote ? (
          <button
            className="add-review-note-form__btn add-review-note-form__btn--primary"
            disabled={isPending || !hasBody || !approveWithNoteEnabled}
            onClick={(event) => {
              event.preventDefault();
              runSubmit("approve_with_note");
            }}
            type="button"
          >
            {isPending ? "Approving..." : "Approve with note"}
          </button>
        ) : null}
        {showRequestChanges ? (
          <button
            className="add-review-note-form__btn"
            disabled={isPending || !hasBody || !approveWithNoteEnabled}
            onClick={() => runSubmit("request_changes")}
            type="button"
          >
            {isPending ? "Saving..." : "Request changes with note"}
          </button>
        ) : null}
      </div>
    </div>
  );
}
