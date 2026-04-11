import assert from "node:assert/strict";
import test from "node:test";

import { getPublicationSnapshotSourcesForMediaMode } from "@/lib/content/publication-media-snapshots";
import { formatMediaFeedbackFilename } from "@/app/content/feedback-filenames";

import { getEffectiveAttachmentCountForMediaMode } from "./[id]/actions";
import { getVideoPlaceholderCopy } from "./[id]/page";

const CONTENT_SOURCE = {
  mediaAssetId: 1,
  kind: "image" as const,
  storageKey: "workspaces/1/content/source.png",
  originalFilename: "source-image.png",
  mimeType: "image/png",
  byteSize: 18,
  width: 1200,
  height: 630,
  durationSeconds: null,
  metadata: {},
  sortOrder: 0,
};

const VARIANT_SOURCE = {
  ...CONTENT_SOURCE,
  mediaAssetId: 2,
  storageKey: "workspaces/1/variants/custom.png",
  originalFilename: "custom-image.png",
};

test("inherit mode uses content-level source media for publication snapshots", async () => {
  const selectedSources = await getPublicationSnapshotSourcesForMediaMode({
    mediaMode: "inherit",
    variantMediaSources: [VARIANT_SOURCE],
    contentMediaSources: [CONTENT_SOURCE],
  });

  assert.deepEqual(selectedSources, [CONTENT_SOURCE]);
});

test("inherit mode uses content attachment counts instead of stale variant attachment counts", async () => {
  const attachmentCount = await getEffectiveAttachmentCountForMediaMode({
    mediaMode: "inherit",
    variantAttachmentCount: 1,
    contentAttachmentCount: 0,
  });

  assert.equal(attachmentCount, 0);
});

test("feedback filenames are shortened while preserving the file extension", () => {
  const shortened = formatMediaFeedbackFilename(
    "SnapInsta.to_AQM82hZErBMCuByKlY2I4sNPBYacisgelEK0toUzK1DXX3WeoAdQ4wzBuuXZXmbmscCH0nCSw2SDCvI0Po96g9rpglG1kU07cyOvNG0.mp4",
    "Media",
    44,
  );

  assert.equal(shortened.length <= 44, true);
  assert.equal(shortened.startsWith("SnapInsta.to_AQM82hZErBMCuByKl"), true);
  assert.equal(shortened.endsWith("...mp4"), true);
});

test("video placeholders use intentional preview copy instead of storage fallback language", () => {
  assert.deepEqual(getVideoPlaceholderCopy(), {
    eyebrow: "Video",
    title: "Preview on demand",
    hint: "Use the source-media player when you need playback.",
  });
});
