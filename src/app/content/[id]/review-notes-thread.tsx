export type ReviewNotePresentation = {
  id: number;
  variantId: number;
  authorUserId: number | null;
  authorDisplayName: string | null;
  body: string;
  createdAt: string;
  updatedAt: string;
};

type ReviewNotesThreadProps = {
  notes: ReviewNotePresentation[];
};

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
  notes,
}: ReviewNotesThreadProps) {
  if (notes.length === 0) {
    return (
      <p className="review-notes-thread__empty">
        No review notes yet for this channel version.
      </p>
    );
  }

  return (
    <ol className="review-notes-thread">
      {notes.map((note) => (
        <ReviewNoteItem key={note.id} note={note} />
      ))}
    </ol>
  );
}

type ReviewNoteItemProps = { note: ReviewNotePresentation };

function ReviewNoteItem({ note }: ReviewNoteItemProps) {
  return (
    <li className="review-notes-thread__item">
      <header className="review-notes-thread__meta">
        <span className="review-notes-thread__author">
          {note.authorDisplayName ?? "Removed teammate"}
        </span>
        <time className="review-notes-thread__timestamp" dateTime={note.createdAt}>
          {formatTimestamp(note.createdAt)}
        </time>
      </header>
      <p className="review-notes-thread__body">{note.body}</p>
    </li>
  );
}
