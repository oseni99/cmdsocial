import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { S3Client } from "@aws-sdk/client-s3";

import {
  createConfiguredMediaStorage,
  createLocalMediaStorage,
  getMediaStorageDriver,
} from "./storage";

test("local media storage saves, reads, checks, and deletes files by storage key", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "cmd-social-media-storage-"));
  const storage = createLocalMediaStorage(root);
  const storageKey = "workspace-1/content-2/example-image.png";
  const content = Buffer.from("fake-image-bytes");

  try {
    const writeResult = await storage.save({
      storageKey,
      bytes: content,
    });

    assert.equal(writeResult.storageKey, storageKey);
    assert.equal(writeResult.byteSize, content.byteLength);
    assert.equal(writeResult.absolutePath, path.join(root, storageKey));

    assert.equal(await storage.exists(storageKey), true);
    assert.deepEqual(await storage.read(storageKey), content);

    await storage.delete(storageKey);

    assert.equal(await storage.exists(storageKey), false);
    assert.equal(await storage.read(storageKey), null);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("local media storage rejects unsafe storage keys", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "cmd-social-media-storage-"));
  const storage = createLocalMediaStorage(root);

  try {
    await assert.rejects(
      () => storage.save({
        storageKey: "../escape.png",
        bytes: Buffer.from("unsafe"),
      }),
      /cannot contain empty, dot, or parent segments/i,
    );

    await assert.rejects(
      () => storage.read("/absolute.png"),
      /must be relative paths/i,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("configured media storage defaults to local storage", () => {
  const storage = createConfiguredMediaStorage({
    PWD: process.cwd(),
  } as unknown as NodeJS.ProcessEnv);

  assert.equal(getMediaStorageDriver({} as unknown as NodeJS.ProcessEnv), "local");
  assert.match(storage.resolvePath("workspace-1/content-2/example-image.png"), /\.local\/media\/workspace-1\/content-2\/example-image\.png$/);
});

test("configured media storage selects the s3 backend when requested", () => {
  const storage = createConfiguredMediaStorage({
    MEDIA_STORAGE_DRIVER: "s3",
    MEDIA_STORAGE_BUCKET: "cmd-social-media",
    MEDIA_STORAGE_REGION: "us-east-1",
    MEDIA_STORAGE_ENDPOINT: "https://example-r2.test",
    MEDIA_STORAGE_ACCESS_KEY_ID: "test-access-key",
    MEDIA_STORAGE_SECRET_ACCESS_KEY: "test-secret-key",
    MEDIA_STORAGE_FORCE_PATH_STYLE: "true",
  } as unknown as NodeJS.ProcessEnv);

  assert.equal(
    storage.resolvePath("workspace-1/content-2/example-image.png"),
    "s3://cmd-social-media/workspace-1/content-2/example-image.png",
  );
});

test("local media storage does not produce signed read urls", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "cmd-social-media-storage-"));
  const storage = createLocalMediaStorage(root);

  try {
    assert.equal(
      await storage.getSignedReadUrl?.("workspace-1/content-2/example-image.png"),
      null,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("configured s3 media storage can produce a signed read url", async () => {
  const storage = createConfiguredMediaStorage({
    MEDIA_STORAGE_DRIVER: "s3",
    MEDIA_STORAGE_BUCKET: "cmd-social-media",
    MEDIA_STORAGE_REGION: "us-east-1",
    MEDIA_STORAGE_ENDPOINT: "https://example-r2.test",
    MEDIA_STORAGE_ACCESS_KEY_ID: "test-access-key",
    MEDIA_STORAGE_SECRET_ACCESS_KEY: "test-secret-key",
    MEDIA_STORAGE_FORCE_PATH_STYLE: "true",
  } as unknown as NodeJS.ProcessEnv);

  const signedUrl = await storage.getSignedReadUrl?.(
    "workspace-1/content-2/example-image.png",
    { expiresInSeconds: 300 },
  );

  assert.ok(signedUrl);
  const parsedUrl = new URL(signedUrl ?? "");
  assert.equal(parsedUrl.pathname, "/cmd-social-media/workspace-1/content-2/example-image.png");
  assert.ok(parsedUrl.searchParams.get("X-Amz-Algorithm"));
});

test("configured s3 media storage forwards the object content type on save", async () => {
  const originalSend = S3Client.prototype.send;
  let capturedInput: {
    Bucket?: string;
    Key?: string;
    ContentType?: string;
  } | null = null;

  S3Client.prototype.send = async function send(command: {
    input?: {
      Bucket?: string;
      Key?: string;
      ContentType?: string;
    };
  }) {
    capturedInput = command.input ?? null;
    return {};
  };

  try {
    const storage = createConfiguredMediaStorage({
      MEDIA_STORAGE_DRIVER: "s3",
      MEDIA_STORAGE_BUCKET: "cmd-social-media",
      MEDIA_STORAGE_REGION: "auto",
      MEDIA_STORAGE_ENDPOINT: "https://example-r2.test",
      MEDIA_STORAGE_ACCESS_KEY_ID: "test-access-key",
      MEDIA_STORAGE_SECRET_ACCESS_KEY: "test-secret-key",
      MEDIA_STORAGE_FORCE_PATH_STYLE: "true",
    } as unknown as NodeJS.ProcessEnv);

    await storage.save({
      storageKey: "workspace-1/content-2/example-video.mp4",
      bytes: Buffer.from("fake-video-bytes"),
      contentType: "video/mp4",
    });

    assert.ok(capturedInput);
    const sentInput = capturedInput as {
      Bucket?: string;
      Key?: string;
      ContentType?: string;
    };
    assert.equal(sentInput.Bucket, "cmd-social-media");
    assert.equal(sentInput.Key, "workspace-1/content-2/example-video.mp4");
    assert.equal(sentInput.ContentType, "video/mp4");
  } finally {
    S3Client.prototype.send = originalSend;
  }
});

test("configured s3 media storage rejects malformed access key ids with a clear error", () => {
  assert.throws(
    () =>
      createConfiguredMediaStorage({
        MEDIA_STORAGE_DRIVER: "s3",
        MEDIA_STORAGE_BUCKET: "cmd-social-media",
        MEDIA_STORAGE_REGION: "auto",
        MEDIA_STORAGE_ENDPOINT: "https://example-r2.test",
        MEDIA_STORAGE_ACCESS_KEY_ID: "79fd11327e80aae4c42d923f2e638f9eΩΩ",
        MEDIA_STORAGE_SECRET_ACCESS_KEY: "test-secret-key",
        MEDIA_STORAGE_FORCE_PATH_STYLE: "true",
      } as unknown as NodeJS.ProcessEnv),
    /MEDIA_STORAGE_ACCESS_KEY_ID contains invalid characters/i,
  );
});

test("configured s3 media storage rejects generic Cloudflare API tokens used as R2 secrets", () => {
  assert.throws(
    () =>
      createConfiguredMediaStorage({
        MEDIA_STORAGE_DRIVER: "s3",
        MEDIA_STORAGE_BUCKET: "cmd-social-media",
        MEDIA_STORAGE_REGION: "auto",
        MEDIA_STORAGE_ENDPOINT: "https://example-r2.test",
        MEDIA_STORAGE_ACCESS_KEY_ID: "test-access-key",
        MEDIA_STORAGE_SECRET_ACCESS_KEY: "cfat_exampleTokenValue",
        MEDIA_STORAGE_FORCE_PATH_STYLE: "true",
      } as unknown as NodeJS.ProcessEnv),
    /generic Cloudflare API token.*Access Key ID plus Secret Access Key/i,
  );
});
