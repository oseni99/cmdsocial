import assert from "node:assert/strict";
import test from "node:test";

import {
  getPublicationValidationIssues,
  getVariantValidationIssues,
} from "./variant-validation";

test("accepts Threads as a text-first variant platform", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "threads",
      body: "Threads content is ready to publish.",
    }),
    [],
  );
});

test("still blocks blank Threads variants", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "threads",
      body: "   ",
    }),
    ["Threads variants need text content."],
  );
});

test("allows one attached image on X now that media publishing is wired", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "x",
      body: "A text post with an image attached.",
      attachmentCount: 1,
    }),
    [],
  );
});

test("allows one attached image on LinkedIn now that media publishing is wired", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "linkedin",
      body: "A LinkedIn post with one image attached.",
      attachmentCount: 1,
    }),
    [],
  );
});

test("allows multiple attached images on LinkedIn up to the current 20-image limit", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "linkedin",
      body: "A LinkedIn post with multiple images attached.",
      attachmentCount: 2,
    }),
    [],
  );
});

test("allows a single attached video on LinkedIn", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "linkedin",
      body: "A LinkedIn post with one video attached.",
      attachmentCount: 1,
      attachmentKinds: ["video"],
    }),
    [],
  );
});

test("allows attached media in the editor foundation for Threads and Facebook", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "threads",
      body: "Threads post with one image attached.",
      attachmentCount: 1,
    }),
    [],
  );

  assert.deepEqual(
    getVariantValidationIssues({
      platform: "facebook",
      body: "Facebook post with one image attached.",
      attachmentCount: 1,
    }),
    [],
  );
});

test("allows a single attached video on Threads", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "threads",
      body: "Threads draft with one video attached.",
      attachmentCount: 1,
      attachmentKinds: ["video"],
    }),
    [],
  );
});

test("allows TikTok when exactly one supported video is attached", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "tiktok",
      body: "TikTok draft with one video attached.",
      attachmentCount: 1,
      attachmentKinds: ["video"],
      attachmentMetadata: [
        {
          kind: "video",
          mimeType: "video/mp4",
          width: 1080,
          height: 1920,
          durationSeconds: 14,
        },
      ],
    }),
    [],
  );
});

test("allows TikTok when between one and thirty-five supported photos are attached", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "tiktok",
      body: "TikTok draft with photo attachments.",
      attachmentCount: 2,
      attachmentKinds: ["image", "image"],
      attachmentMetadata: [
        {
          kind: "image",
          mimeType: "image/jpeg",
          byteSize: 2 * 1024 * 1024,
          width: 1080,
          height: 1080,
          durationSeconds: null,
        },
        {
          kind: "image",
          mimeType: "image/webp",
          byteSize: 1 * 1024 * 1024,
          width: 1080,
          height: 1350,
          durationSeconds: null,
        },
      ],
    }),
    [],
  );
});

test("blocks TikTok when no supported video or photo selection is attached", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "tiktok",
      body: "TikTok draft with no media attached.",
      attachmentCount: 0,
    }),
    ["TikTok direct posting currently requires either one selected video or 1 to 35 selected photos."],
  );
});

test("blocks TikTok mixed image-and-video selections", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "tiktok",
      body: "TikTok draft with mixed media attached.",
      attachmentCount: 2,
      attachmentKinds: ["video", "image"],
    }),
    ["TikTok direct posting in this build supports either one video or 1 to 35 selected photos, but not mixed image-and-video posts."],
  );
});

test("blocks TikTok photo posts when more than thirty-five photos are selected", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "tiktok",
      body: "TikTok draft with too many photos.",
      attachmentCount: 36,
      attachmentKinds: Array.from({ length: 36 }, () => "image"),
      attachmentMetadata: Array.from({ length: 36 }, () => ({
        kind: "image" as const,
        mimeType: "image/jpeg",
        byteSize: 1024,
        width: 1080,
        height: 1080,
        durationSeconds: null,
      })),
    }),
    ["TikTok direct posting currently supports up to 35 selected photos per version."],
  );
});

test("allows TikTok photo posts when the source image format can be normalized", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "tiktok",
      body: "TikTok draft with one normalizable photo attached.",
      attachmentCount: 1,
      attachmentKinds: ["image"],
      attachmentMetadata: [
        {
          kind: "image",
          mimeType: "image/png",
          byteSize: 1024,
          width: 1080,
          height: 1080,
          durationSeconds: null,
        },
      ],
    }),
    [],
  );
});

test("blocks TikTok photo posts when an image format cannot be normalized safely", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "tiktok",
      body: "TikTok draft with one unsupported photo attached.",
      attachmentCount: 1,
      attachmentKinds: ["image"],
      attachmentMetadata: [
        {
          kind: "image",
          mimeType: "image/gif",
          byteSize: 1024,
          width: 1080,
          height: 1080,
          durationSeconds: null,
        },
      ],
    }),
    [
      "TikTok photo posts currently support JPEG, WEBP, PNG, HEIC, or HEIF image attachments in this build.",
    ],
  );
});

test("blocks TikTok photo posts when an image is larger than twenty megabytes", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "tiktok",
      body: "TikTok draft with a very large photo attached.",
      attachmentCount: 1,
      attachmentKinds: ["image"],
      attachmentMetadata: [
        {
          kind: "image",
          mimeType: "image/jpeg",
          byteSize: 21 * 1024 * 1024,
          width: 1080,
          height: 1080,
          durationSeconds: null,
        },
      ],
    }),
    ["TikTok photo posts currently support images up to 20MB each."],
  );
});

test("blocks TikTok when the selected video uses an unsupported format", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "tiktok",
      body: "TikTok draft with one unsupported video attached.",
      attachmentCount: 1,
      attachmentKinds: ["video"],
      attachmentMetadata: [
        {
          kind: "video",
          mimeType: "video/avi",
          width: 1080,
          height: 1920,
          durationSeconds: 14,
        },
      ],
    }),
    ["TikTok currently supports MP4, MOV, or WEBM video attachments only."],
  );
});

test("allows TikTok low-frame-rate uploads to continue so publish-time normalization can adapt them", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "tiktok",
      body: "TikTok draft with a low frame rate.",
      attachmentCount: 1,
      attachmentKinds: ["video"],
      attachmentMetadata: [
        {
          kind: "video",
          mimeType: "video/mp4",
          width: 1080,
          height: 1920,
          durationSeconds: 14,
          frameRate: 15,
        },
      ],
    }),
    [],
  );
});

test("blocks TikTok when the selected video dimensions are outside TikTok limits", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "tiktok",
      body: "TikTok draft with invalid dimensions.",
      attachmentCount: 1,
      attachmentKinds: ["video"],
      attachmentMetadata: [
        {
          kind: "video",
          mimeType: "video/mp4",
          width: 320,
          height: 1920,
          durationSeconds: 14,
          frameRate: 30,
        },
      ],
    }),
    ["TikTok currently supports videos with width and height between 360px and 4096px."],
  );
});

test("allows Threads when images and videos are attached for a mixed carousel", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "threads",
      body: "Threads draft with mixed media.",
      attachmentCount: 2,
      attachmentKinds: ["video", "image"],
      attachmentMetadata: [
        {
          kind: "video",
          mimeType: "video/mp4",
          width: 1080,
          height: 1920,
          durationSeconds: 12,
        },
        {
          kind: "image",
          mimeType: "image/jpeg",
          width: 1080,
          height: 1350,
          durationSeconds: null,
        },
      ],
    }),
    [],
  );
});

test("allows Threads when multiple videos are attached in one carousel", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "threads",
      body: "Threads draft with multiple videos.",
      attachmentCount: 3,
      attachmentKinds: ["video", "video", "image"],
      attachmentMetadata: [
        {
          kind: "video",
          mimeType: "video/mp4",
          width: 1080,
          height: 1920,
          durationSeconds: 12,
        },
        {
          kind: "video",
          mimeType: "video/quicktime",
          width: 1080,
          height: 1920,
          durationSeconds: 15,
        },
        {
          kind: "image",
          mimeType: "image/jpeg",
          width: 1080,
          height: 1350,
          durationSeconds: null,
        },
      ],
    }),
    [],
  );
});

test("allows a single attached video on Facebook", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "facebook",
      body: "Facebook draft with one video attached.",
      attachmentCount: 1,
      attachmentKinds: ["video"],
    }),
    [],
  );
});

test("allows YouTube when exactly one attached video is selected", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "youtube",
      body: "YouTube draft with one video attached.",
      attachmentCount: 1,
      attachmentKinds: ["video"],
    }),
    [],
  );
});

test("blocks YouTube when images are attached or more than one media item is selected", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "youtube",
      body: "YouTube draft with an image attached.",
      attachmentCount: 1,
      attachmentKinds: ["image"],
    }),
    ["YouTube publishing currently supports exactly one selected video and no images."],
  );

  assert.deepEqual(
    getVariantValidationIssues({
      platform: "youtube",
      body: "YouTube draft with mixed media attached.",
      attachmentCount: 2,
      attachmentKinds: ["video", "image"],
    }),
    ["YouTube publishing currently supports exactly one selected video and no images."],
  );
});

test("allows Instagram when one image is attached", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "instagram",
      body: "Instagram draft with an image attached.",
      attachmentCount: 1,
    }),
    [],
  );
});

test("allows Instagram when multiple images are attached for a carousel", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "instagram",
      body: "Instagram draft with multiple images attached.",
      attachmentCount: 2,
    }),
    [],
  );
});

test("allows a single attached video on Instagram", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "instagram",
      body: "Instagram draft with one video attached.",
      attachmentCount: 1,
      attachmentKinds: ["video"],
    }),
    [],
  );
});

test("allows Instagram when images and videos are attached for a mixed carousel", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "instagram",
      body: "Instagram draft with mixed media attached.",
      attachmentCount: 2,
      attachmentKinds: ["image", "video"],
      attachmentMetadata: [
        {
          kind: "image",
          mimeType: "image/png",
          width: 1080,
          height: 1350,
          durationSeconds: null,
        },
        {
          kind: "video",
          mimeType: "video/mp4",
          width: 1080,
          height: 1350,
          durationSeconds: 15,
        },
      ],
    }),
    [],
  );
});

test("blocks Instagram when a selected video uses an unsupported format", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "instagram",
      body: "Instagram draft with one unsupported video attached.",
      attachmentCount: 1,
      attachmentKinds: ["video"],
      attachmentMetadata: [
        {
          kind: "video",
          mimeType: "video/webm",
          width: 1080,
          height: 1920,
          durationSeconds: 12,
        },
      ],
    }),
    ["Instagram currently supports MP4 or MOV video attachments only."],
  );
});

test("blocks Instagram mixed carousels when media metadata is incomplete", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "instagram",
      body: "Instagram draft with mixed media attached.",
      attachmentCount: 2,
      attachmentKinds: ["video", "image"],
      attachmentMetadata: [
        {
          kind: "video",
          mimeType: "video/mp4",
          width: null,
          height: null,
          durationSeconds: null,
        },
        {
          kind: "image",
          mimeType: "image/jpeg",
          width: 1080,
          height: 1350,
          durationSeconds: null,
        },
      ],
    }),
    [
      "Instagram carousels that include video need complete image and video metadata before scheduling. Re-upload the selected media and try again.",
    ],
  );
});

test("allows multiple attached images on X up to the current 4-image limit", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "x",
      body: "X post with multiple images.",
      attachmentCount: 2,
    }),
    [],
  );
});

test("allows a single attached video on X", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "x",
      body: "X post with one video.",
      attachmentCount: 1,
      attachmentKinds: ["video"],
    }),
    [],
  );
});

test("blocks X when more than four images are attached", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "x",
      body: "X post with too many images.",
      attachmentCount: 5,
    }),
    ["X can only keep up to 4 selected images per version right now."],
  );
});

test("allows X when media mixes one video with images up to four total items", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "x",
      body: "X post with mixed media.",
      attachmentCount: 4,
      attachmentKinds: ["video", "image", "image", "image"],
    }),
    [],
  );
});

test("allows X when multiple videos are attached up to four total items", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "x",
      body: "X post with multiple videos.",
      attachmentCount: 3,
      attachmentKinds: ["video", "video", "image"],
    }),
    [],
  );
});

test("blocks LinkedIn when more than twenty images are attached", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "linkedin",
      body: "A LinkedIn post with too many images attached.",
      attachmentCount: 21,
    }),
    ["LinkedIn can only keep up to 20 selected images per version right now."],
  );
});

test("blocks LinkedIn when media mixes a video with images", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "linkedin",
      body: "A LinkedIn post with mixed media.",
      attachmentCount: 2,
      attachmentKinds: ["video", "image"],
    }),
    [
      "LinkedIn does not support mixed image-and-video posts in this build. Use either one MP4 video or up to 20 selected images.",
    ],
  );
});

test("blocks Instagram when more than ten images are attached", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "instagram",
      body: "Instagram draft with too many images attached.",
      attachmentCount: 11,
    }),
    ["Instagram publishing currently supports up to 10 selected images, videos, or mixed carousel items per version right now."],
  );
});

test("blocks Threads when more than twenty mixed carousel items are attached", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "threads",
      body: "Threads draft with too many mixed media items.",
      attachmentCount: 21,
      attachmentKinds: Array.from({ length: 21 }, (_, index) => (index === 0 ? "video" : "image")),
    }),
    [
      "Threads currently supports up to 20 selected images, videos, or mixed carousel items per version right now.",
    ],
  );
});

test("blocks Facebook when media mixes a video with images", () => {
  assert.deepEqual(
    getVariantValidationIssues({
      platform: "facebook",
      body: "Facebook draft with mixed media.",
      attachmentCount: 2,
      attachmentKinds: ["video", "image"],
    }),
    [
      "Facebook versions in this build can use multiple images or one video, but not a mixed image-and-video selection.",
    ],
  );
});

test("allows an Instagram publication when mixed snapshot media is attached", () => {
  assert.deepEqual(
    getPublicationValidationIssues({
      variantPlatform: "instagram",
      variantBody: "A caption for an Instagram mixed carousel.",
      publicationMedia: [
        {
          id: 1,
          kind: "image",
          storageKey: "publication-media/test.png",
          originalFilename: "test.png",
          mimeType: "image/png",
          byteSize: 1234,
          width: 1080,
          height: 1350,
          durationSeconds: null,
          metadata: {},
          sortOrder: 0,
        },
        {
          id: 2,
          kind: "video",
          storageKey: "publication-media/test.mp4",
          originalFilename: "test.mp4",
          mimeType: "video/mp4",
          byteSize: 2345,
          width: 1080,
          height: 1920,
          durationSeconds: 15,
          metadata: {},
          sortOrder: 1,
        },
      ],
    }),
    [],
  );
});

test("blocks an Instagram publication when mixed snapshot media lacks preflight metadata", () => {
  assert.deepEqual(
    getPublicationValidationIssues({
      variantPlatform: "instagram",
      variantBody: "A caption for an Instagram mixed carousel.",
      publicationMedia: [
        {
          id: 1,
          kind: "video",
          storageKey: "publication-media/test.mp4",
          originalFilename: "test.mp4",
          mimeType: "video/mp4",
          byteSize: 2345,
          width: null,
          height: null,
          durationSeconds: null,
          metadata: {},
          sortOrder: 0,
        },
        {
          id: 2,
          kind: "image",
          storageKey: "publication-media/test.png",
          originalFilename: "test.png",
          mimeType: "image/png",
          byteSize: 1234,
          width: 1080,
          height: 1350,
          durationSeconds: null,
          metadata: {},
          sortOrder: 1,
        },
      ],
    }),
    [
      "Instagram carousels that include video need complete image and video metadata before scheduling. Re-upload the selected media and try again.",
    ],
  );
});

test("accepts an Instagram publication when one snapshot image is attached", () => {
  assert.deepEqual(
    getPublicationValidationIssues({
      variantPlatform: "instagram",
      variantBody: "A caption for Instagram.",
      publicationMedia: [
        {
          id: 1,
          kind: "image",
          storageKey: "publication-media/test.png",
          originalFilename: "test.png",
          mimeType: "image/png",
          byteSize: 1234,
          width: 1080,
          height: 1350,
          durationSeconds: null,
          metadata: {},
          sortOrder: 0,
        },
      ],
    }),
    [],
  );
});

test("accepts an Instagram publication when one snapshot video is attached", () => {
  assert.deepEqual(
    getPublicationValidationIssues({
      variantPlatform: "instagram",
      variantBody: "A caption for Instagram video.",
      publicationMedia: [
        {
          id: 1,
          kind: "video",
          storageKey: "publication-media/test.mp4",
          originalFilename: "test.mp4",
          mimeType: "video/mp4",
          byteSize: 1234,
          width: 1080,
          height: 1920,
          durationSeconds: 15,
          metadata: {},
          sortOrder: 0,
        },
      ],
    }),
    [],
  );
});

test("accepts a Threads publication when one snapshot video is attached", () => {
  assert.deepEqual(
    getPublicationValidationIssues({
      variantPlatform: "threads",
      variantBody: "A caption for Threads video.",
      publicationMedia: [
        {
          id: 1,
          kind: "video",
          storageKey: "publication-media/threads-test.mp4",
          originalFilename: "threads-test.mp4",
          mimeType: "video/mp4",
          byteSize: 1234,
          width: 1080,
          height: 1920,
          durationSeconds: 15,
          metadata: {},
          sortOrder: 0,
        },
      ],
    }),
    [],
  );
});

test("accepts a Facebook publication when one snapshot video is attached", () => {
  assert.deepEqual(
    getPublicationValidationIssues({
      variantPlatform: "facebook",
      variantBody: "A post with a video attachment.",
      publicationMedia: [
        {
          id: 1,
          kind: "video",
          storageKey: "publication-media/test.mp4",
          originalFilename: "test.mp4",
          mimeType: "video/mp4",
          byteSize: 1234,
          width: 1080,
          height: 1920,
          durationSeconds: 12,
          metadata: {},
          sortOrder: 0,
        },
      ],
    }),
    [],
  );
});

test("accepts a LinkedIn publication when one snapshot video is attached", () => {
  assert.deepEqual(
    getPublicationValidationIssues({
      variantPlatform: "linkedin",
      variantBody: "A LinkedIn caption for one video.",
      publicationMedia: [
        {
          id: 1,
          kind: "video",
          storageKey: "publication-media/test.mp4",
          originalFilename: "test.mp4",
          mimeType: "video/mp4",
          byteSize: 1234,
          width: 1080,
          height: 1920,
          durationSeconds: 12,
          metadata: {},
          sortOrder: 0,
        },
      ],
    }),
    [],
  );
});
