import type { SafeLinkPreview as SafeLinkPreviewValue } from "@/lib/content/link-preview";

type SafeLinkPreviewProps = {
  label: string;
  preview: SafeLinkPreviewValue | null;
};

export function SafeLinkPreview({ label, preview }: SafeLinkPreviewProps) {
  if (!preview) {
    return null;
  }

  return (
    <aside className="safe-link-preview" aria-label={label}>
      <div className="safe-link-preview__copy">
        <p className="safe-link-preview__label">{label}</p>
        <p className="safe-link-preview__domain">{preview.domain}</p>
        <p className="safe-link-preview__url" title={preview.url}>
          {preview.url}
        </p>
        {preview.additionalCount > 0 ? (
          <p className="safe-link-preview__hint">
            First link shown · {preview.additionalCount} more link
            {preview.additionalCount === 1 ? "" : "s"} detected
          </p>
        ) : null}
      </div>
      <a
        className="safe-link-preview__action"
        href={preview.url}
        rel="noreferrer noopener"
        target="_blank"
      >
        Open link
      </a>
    </aside>
  );
}
