import assert from "node:assert/strict";
import test from "node:test";

import sharp from "sharp";

import {
  normalizeTikTokPhotoForPull,
  normalizeWorkspaceLogo,
} from "./image-normalization";

test("normalizes a large PNG photo into a TikTok-safe JPEG derivative", async () => {
  const width = 1600;
  const height = 2400;
  const rawBytes = Buffer.alloc(width * height * 4);

  for (let index = 0; index < rawBytes.length; index += 4) {
    rawBytes[index] = index % 251;
    rawBytes[index + 1] = (index * 3) % 251;
    rawBytes[index + 2] = (index * 7) % 251;
    rawBytes[index + 3] = 255;
  }

  const pngBytes = await sharp(rawBytes, {
    raw: {
      width,
      height,
      channels: 4,
    },
  })
    .png({ compressionLevel: 0 })
    .toBuffer();

  const result = await normalizeTikTokPhotoForPull({
    bytes: pngBytes,
  });

  const metadata = await sharp(result.bytes).metadata();

  assert.equal(result.mimeType, "image/jpeg");
  assert.equal(result.normalized, true);
  assert.ok(result.bytes.byteLength <= 20 * 1024 * 1024);
  assert.ok((metadata.width ?? 0) <= 1080);
  assert.ok((metadata.height ?? 0) <= 1920);
  assert.equal(metadata.format, "jpeg");
});

test("normalizes a workspace logo into a square webp derivative", async () => {
  const width = 900;
  const height = 420;
  const rawBytes = Buffer.alloc(width * height * 4);

  for (let index = 0; index < rawBytes.length; index += 4) {
    rawBytes[index] = 18;
    rawBytes[index + 1] = 136;
    rawBytes[index + 2] = 95;
    rawBytes[index + 3] = 255;
  }

  const pngBytes = await sharp(rawBytes, {
    raw: {
      width,
      height,
      channels: 4,
    },
  })
    .png()
    .toBuffer();

  const result = await normalizeWorkspaceLogo({
    bytes: pngBytes,
  });

  const metadata = await sharp(result.bytes).metadata();

  assert.equal(result.mimeType, "image/webp");
  assert.equal(result.normalized, true);
  assert.equal(metadata.width, 512);
  assert.equal(metadata.height, 512);
  assert.equal(metadata.format, "webp");
});
