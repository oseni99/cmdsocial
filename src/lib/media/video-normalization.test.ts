import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import test from "node:test";

import { normalizeTikTokVideoForUpload } from "./video-normalization";

test("returns the original upload when TikTok normalization is not needed", async () => {
  const bytes = Buffer.from("original-video");

  const result = await normalizeTikTokVideoForUpload(
    {
      bytes,
      mimeType: "video/mp4",
      originalFilename: "clip.mp4",
      frameRate: 30,
    },
    {
      runFfmpeg: async () => {
        throw new Error("ffmpeg should not run for already-safe uploads");
      },
    },
  );

  assert.deepEqual(result, {
    bytes,
    mimeType: "video/mp4",
    originalFilename: "clip.mp4",
    normalized: false,
  });
});

test("normalizes unsupported TikTok uploads into an MP4 derivative", async () => {
  const bytes = Buffer.from("mov-video");

  const result = await normalizeTikTokVideoForUpload(
    {
      bytes,
      mimeType: "video/quicktime",
      originalFilename: "phone-video.mov",
      frameRate: 15,
    },
    {
      runFfmpeg: async (_file, args) => {
        const outputPath = args.at(-1);
        assert.equal(args.includes("-vf"), true);
        assert.equal(args.includes("fps=30"), true);
        assert.ok(outputPath);
        await fs.writeFile(outputPath!, Buffer.from("normalized-video"));
      },
    },
  );

  assert.equal(result.normalized, true);
  assert.equal(result.mimeType, "video/mp4");
  assert.equal(result.originalFilename, "phone-video-tiktok.mp4");
  assert.deepEqual(result.bytes, Buffer.from("normalized-video"));
});
