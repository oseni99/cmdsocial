import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { and, eq, inArray } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import {
  connectedAccounts,
  contentMedia,
  contentItems,
  mediaAssets,
  providerAuthorizations,
  publicationMedia,
  publications,
  variants,
  variantMedia,
  workspaces,
} from "@/lib/db/schema";
import {
  addContentMediaAssetToVariantSelection,
  attachUploadedImageToContent,
  attachUploadedImageToVariant,
  getWorkspaceMediaAssetFile,
  removeContentMediaAttachment,
  moveVariantMediaAttachment,
  removeVariantMediaAttachment,
} from "./assets";
import { createLocalMediaStorage } from "./storage";

async function getDefaultWorkspaceFixture() {
  const db = getDb();
  const rows = await db
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.isDefault, true))
    .orderBy(workspaces.id)
    .limit(1);

  if (!rows[0]) {
    throw new Error("Seed a default workspace before running media asset tests.");
  }

  return rows[0];
}

test.after(async () => {
  await globalThis.__cmdSocialSql?.end({ timeout: 0 });
  globalThis.__cmdSocialSql = undefined;
  globalThis.__cmdSocialDb = undefined;
});

test("attachUploadedImageToVariant stores one image, creates a variant when needed, and links media in order", async () => {
  const db = getDb();
  const workspace = await getDefaultWorkspaceFixture();
  const root = await mkdtemp(path.join(os.tmpdir(), "cmd-social-media-assets-"));
  const storage = createLocalMediaStorage(root);
  const uniqueBody = `Media upload test ${Date.now()}`;
  const createdContentRows = await db
    .insert(contentItems)
    .values({
      workspaceId: workspace.id,
      title: null,
      body: uniqueBody,
      stage: "draft",
    })
    .returning({ id: contentItems.id });

  const createdContent = createdContentRows[0];
  let firstAssetId: number | null = null;
  let secondAssetId: number | null = null;

  try {
    const firstUpload = await attachUploadedImageToVariant({
      workspaceId: workspace.id,
      contentItemId: createdContent.id,
      platform: "threads",
      file: new File([Buffer.from("first-image")], "first-image.png", {
        type: "image/png",
      }),
      storage,
    });
    const secondUpload = await attachUploadedImageToVariant({
      workspaceId: workspace.id,
      contentItemId: createdContent.id,
      platform: "threads",
      file: new File([Buffer.from("second-image")], "second-image.png", {
        type: "image/png",
      }),
      storage,
    });

    firstAssetId = firstUpload.assetId;
    secondAssetId = secondUpload.assetId;

    assert.equal(firstUpload.sortOrder, 0);
    assert.equal(secondUpload.sortOrder, 1);
    assert.equal(firstUpload.variantId, secondUpload.variantId);
    assert.equal(await storage.exists(firstUpload.storageKey), true);
    assert.equal(await storage.exists(secondUpload.storageKey), true);

    const variantRows = await db
      .select({
        id: variants.id,
        platform: variants.platform,
        status: variants.status,
        body: variants.body,
      })
      .from(variants)
      .where(
        and(
          eq(variants.contentItemId, createdContent.id),
          eq(variants.id, firstUpload.variantId),
        ),
      )
      .limit(1);

    const linkedMediaRows = await db
      .select({
        mediaAssetId: variantMedia.mediaAssetId,
        sortOrder: variantMedia.sortOrder,
        storageKey: mediaAssets.storageKey,
        originalFilename: mediaAssets.originalFilename,
        status: mediaAssets.status,
      })
      .from(variantMedia)
      .innerJoin(mediaAssets, eq(mediaAssets.id, variantMedia.mediaAssetId))
      .where(eq(variantMedia.variantId, firstUpload.variantId))
      .orderBy(variantMedia.sortOrder);

    assert.equal(variantRows.length, 1);
    assert.equal(variantRows[0].platform, "threads");
    assert.equal(variantRows[0].status, "draft");
    assert.equal(variantRows[0].body, uniqueBody);
    assert.deepEqual(
      linkedMediaRows.map((row) => ({
        mediaAssetId: row.mediaAssetId,
        sortOrder: row.sortOrder,
        originalFilename: row.originalFilename,
        status: row.status,
      })),
      [
        {
          mediaAssetId: firstUpload.assetId,
          sortOrder: 0,
          originalFilename: "first-image.png",
          status: "ready",
        },
        {
          mediaAssetId: secondUpload.assetId,
          sortOrder: 1,
          originalFilename: "second-image.png",
          status: "ready",
        },
      ],
    );
    assert.equal(linkedMediaRows[0].storageKey, firstUpload.storageKey);
    assert.equal(linkedMediaRows[1].storageKey, secondUpload.storageKey);
  } finally {
    if (firstAssetId || secondAssetId) {
      const assetIds = [firstAssetId, secondAssetId].filter((value): value is number => value != null);
      if (assetIds.length > 0) {
        await db.delete(mediaAssets).where(inArray(mediaAssets.id, assetIds));
      }
    }

    await db.delete(contentItems).where(eq(contentItems.id, createdContent.id));
    await rm(root, { recursive: true, force: true });
  }
});

test("attachUploadedImageToVariant rejects non-image uploads before writing anything", async () => {
  await assert.rejects(
    () => attachUploadedImageToVariant({
      workspaceId: 1,
      contentItemId: 1,
      platform: "threads",
      file: new File([Buffer.from("plain-text")], "notes.txt", {
        type: "text/plain",
      }),
    }),
    /only image uploads and mp4, quicktime, or webm video uploads are supported right now/i,
  );
});

test("attachUploadedImageToContent accepts supported video uploads and stores them as video assets", async () => {
  const db = getDb();
  const workspace = await getDefaultWorkspaceFixture();
  const root = await mkdtemp(path.join(os.tmpdir(), "cmd-social-media-assets-"));
  const storage = createLocalMediaStorage(root);
  const uniqueBody = `Video upload test ${Date.now()}`;
  const createdContentRows = await db
    .insert(contentItems)
    .values({
      workspaceId: workspace.id,
      title: null,
      body: uniqueBody,
      stage: "draft",
    })
    .returning({ id: contentItems.id });

  const createdContent = createdContentRows[0];
  let assetId: number | null = null;

  try {
    const upload = await attachUploadedImageToContent({
      workspaceId: workspace.id,
      contentItemId: createdContent.id,
      file: new File([Buffer.from("video-bytes")], "clip.mp4", {
        type: "video/mp4",
      }),
      storage,
    });

    assetId = upload.assetId;

    const assetRows = await db
      .select({
        id: mediaAssets.id,
        kind: mediaAssets.kind,
        mimeType: mediaAssets.mimeType,
        storageKey: mediaAssets.storageKey,
      })
      .from(mediaAssets)
      .where(eq(mediaAssets.id, upload.assetId))
      .limit(1);

    assert.equal(upload.mimeType, "video/mp4");
    assert.equal(await storage.exists(upload.storageKey), true);
    assert.deepEqual(assetRows, [
      {
        id: upload.assetId,
        kind: "video",
        mimeType: "video/mp4",
        storageKey: upload.storageKey,
      },
    ]);
  } finally {
    if (assetId) {
      await db.delete(mediaAssets).where(eq(mediaAssets.id, assetId));
    }

    await db.delete(contentItems).where(eq(contentItems.id, createdContent.id));
    await rm(root, { recursive: true, force: true });
  }
});

test("attachUploadedImageToContent truncates overlong filenames before persisting media assets", async () => {
  const db = getDb();
  const workspace = await getDefaultWorkspaceFixture();
  const root = await mkdtemp(path.join(os.tmpdir(), "cmd-social-media-assets-"));
  const storage = createLocalMediaStorage(root);
  const uniqueBody = `Long filename upload test ${Date.now()}`;
  const createdContentRows = await db
    .insert(contentItems)
    .values({
      workspaceId: workspace.id,
      title: null,
      body: uniqueBody,
      stage: "draft",
    })
    .returning({ id: contentItems.id });

  const createdContent = createdContentRows[0];
  let assetId: number | null = null;

  try {
    const upload = await attachUploadedImageToContent({
      workspaceId: workspace.id,
      contentItemId: createdContent.id,
      file: new File(
        [Buffer.from("image-bytes")],
        `${"a".repeat(300)}.png`,
        {
          type: "image/png",
        },
      ),
      storage,
    });

    assetId = upload.assetId;

    assert.equal(upload.originalFilename?.length, 255);
    assert.match(upload.originalFilename ?? "", /\.png$/);

    const assetRows = await db
      .select({
        originalFilename: mediaAssets.originalFilename,
      })
      .from(mediaAssets)
      .where(eq(mediaAssets.id, upload.assetId))
      .limit(1);

    assert.equal(assetRows[0]?.originalFilename?.length, 255);
    assert.match(assetRows[0]?.originalFilename ?? "", /\.png$/);
  } finally {
    if (assetId) {
      await db.delete(mediaAssets).where(eq(mediaAssets.id, assetId));
    }

    await db.delete(contentItems).where(eq(contentItems.id, createdContent.id));
    await rm(root, { recursive: true, force: true });
  }
});

test("getWorkspaceMediaAssetFile only returns assets scoped to the requested workspace", async () => {
  const db = getDb();
  const workspace = await getDefaultWorkspaceFixture();
  const root = await mkdtemp(path.join(os.tmpdir(), "cmd-social-media-assets-"));
  const storage = createLocalMediaStorage(root);
  const uniqueBody = `Media lookup test ${Date.now()}`;
  const createdContentRows = await db
    .insert(contentItems)
    .values({
      workspaceId: workspace.id,
      title: null,
      body: uniqueBody,
      stage: "draft",
    })
    .returning({ id: contentItems.id });

  const createdContent = createdContentRows[0];
  let assetId: number | null = null;

  try {
    const upload = await attachUploadedImageToVariant({
      workspaceId: workspace.id,
      contentItemId: createdContent.id,
      platform: "threads",
      file: new File([Buffer.from("lookup-image")], "lookup-image.png", {
        type: "image/png",
      }),
      storage,
    });

    assetId = upload.assetId;

    const inWorkspace = await getWorkspaceMediaAssetFile({
      workspaceId: workspace.id,
      mediaAssetId: upload.assetId,
    });
    const outOfWorkspace = await getWorkspaceMediaAssetFile({
      workspaceId: workspace.id + 999,
      mediaAssetId: upload.assetId,
    });

    assert.deepEqual(inWorkspace, {
      assetId: upload.assetId,
      mimeType: "image/png",
      originalFilename: "lookup-image.png",
      storageKey: upload.storageKey,
      byteSize: upload.byteSize,
    });
    assert.equal(outOfWorkspace, null);
  } finally {
    if (assetId) {
      await db.delete(mediaAssets).where(eq(mediaAssets.id, assetId));
    }

    await db.delete(contentItems).where(eq(contentItems.id, createdContent.id));
    await rm(root, { recursive: true, force: true });
  }
});

test("removeVariantMediaAttachment deletes orphaned assets, removes the file, and normalizes remaining sort order", async () => {
  const db = getDb();
  const workspace = await getDefaultWorkspaceFixture();
  const root = await mkdtemp(path.join(os.tmpdir(), "cmd-social-media-assets-"));
  const storage = createLocalMediaStorage(root);
  const uniqueBody = `Media remove test ${Date.now()}`;
  const createdContentRows = await db
    .insert(contentItems)
    .values({
      workspaceId: workspace.id,
      title: null,
      body: uniqueBody,
      stage: "draft",
    })
    .returning({ id: contentItems.id });

  const createdContent = createdContentRows[0];
  let secondAssetId: number | null = null;

  try {
    const firstUpload = await attachUploadedImageToVariant({
      workspaceId: workspace.id,
      contentItemId: createdContent.id,
      platform: "threads",
      file: new File([Buffer.from("first-image")], "remove-first.png", {
        type: "image/png",
      }),
      storage,
    });
    const secondUpload = await attachUploadedImageToVariant({
      workspaceId: workspace.id,
      contentItemId: createdContent.id,
      platform: "threads",
      file: new File([Buffer.from("second-image")], "remove-second.png", {
        type: "image/png",
      }),
      storage,
    });

    secondAssetId = secondUpload.assetId;

    const removal = await removeVariantMediaAttachment({
      workspaceId: workspace.id,
      contentItemId: createdContent.id,
      platform: "threads",
      mediaAssetId: firstUpload.assetId,
      storage,
    });

    const remainingRows = await db
      .select({
        mediaAssetId: variantMedia.mediaAssetId,
        sortOrder: variantMedia.sortOrder,
      })
      .from(variantMedia)
      .where(eq(variantMedia.variantId, secondUpload.variantId))
      .orderBy(variantMedia.sortOrder);
    const deletedAssetRows = await db
      .select({
        id: mediaAssets.id,
      })
      .from(mediaAssets)
      .where(eq(mediaAssets.id, firstUpload.assetId));

    assert.equal(removal.assetDeleted, true);
    assert.equal(await storage.exists(firstUpload.storageKey), false);
    assert.equal(await storage.exists(secondUpload.storageKey), true);
    assert.equal(deletedAssetRows.length, 0);
    assert.deepEqual(remainingRows, [
      {
        mediaAssetId: secondUpload.assetId,
        sortOrder: 0,
      },
    ]);
  } finally {
    if (secondAssetId) {
      await db.delete(mediaAssets).where(eq(mediaAssets.id, secondAssetId));
    }

    await db.delete(contentItems).where(eq(contentItems.id, createdContent.id));
    await rm(root, { recursive: true, force: true });
  }
});

test("removeVariantMediaAttachment keeps a shared asset when another variant still links to it", async () => {
  const db = getDb();
  const workspace = await getDefaultWorkspaceFixture();
  const root = await mkdtemp(path.join(os.tmpdir(), "cmd-social-media-assets-"));
  const storage = createLocalMediaStorage(root);
  const uniqueBody = `Media shared remove test ${Date.now()}`;
  const createdContentRows = await db
    .insert(contentItems)
    .values({
      workspaceId: workspace.id,
      title: null,
      body: uniqueBody,
      stage: "draft",
    })
    .returning({ id: contentItems.id });

  const createdContent = createdContentRows[0];
  let assetId: number | null = null;
  let linkedVariantId: number | null = null;

  try {
    const upload = await attachUploadedImageToVariant({
      workspaceId: workspace.id,
      contentItemId: createdContent.id,
      platform: "threads",
      file: new File([Buffer.from("shared-image")], "shared-image.png", {
        type: "image/png",
      }),
      storage,
    });

    assetId = upload.assetId;

    const createdVariantRows = await db
      .insert(variants)
      .values({
        contentItemId: createdContent.id,
        platform: "x",
        title: null,
        body: uniqueBody,
        status: "draft",
        validationIssues: [],
      })
      .returning({ id: variants.id });

    linkedVariantId = createdVariantRows[0].id;

    await db.insert(variantMedia).values({
      variantId: linkedVariantId,
      mediaAssetId: upload.assetId,
      sortOrder: 0,
    });

    const removal = await removeVariantMediaAttachment({
      workspaceId: workspace.id,
      contentItemId: createdContent.id,
      platform: "threads",
      mediaAssetId: upload.assetId,
      storage,
    });

    const assetRows = await db
      .select({
        id: mediaAssets.id,
      })
      .from(mediaAssets)
      .where(eq(mediaAssets.id, upload.assetId));
    const remainingLinks = await db
      .select({
        variantId: variantMedia.variantId,
      })
      .from(variantMedia)
      .where(eq(variantMedia.mediaAssetId, upload.assetId));

    assert.equal(removal.assetDeleted, false);
    assert.equal(assetRows.length, 1);
    assert.equal(await storage.exists(upload.storageKey), true);
    assert.deepEqual(remainingLinks, [{ variantId: linkedVariantId }]);
  } finally {
    if (assetId) {
      await db.delete(mediaAssets).where(eq(mediaAssets.id, assetId));
    }

    await db.delete(contentItems).where(eq(contentItems.id, createdContent.id));
    await rm(root, { recursive: true, force: true });
  }
});

test("removeContentMediaAttachment also clears linked platform selections and normalizes remaining sort order", async () => {
  const db = getDb();
  const workspace = await getDefaultWorkspaceFixture();
  const root = await mkdtemp(path.join(os.tmpdir(), "cmd-social-media-assets-"));
  const storage = createLocalMediaStorage(root);
  const uniqueBody = `Source remove cascade test ${Date.now()}`;
  const createdContentRows = await db
    .insert(contentItems)
    .values({
      workspaceId: workspace.id,
      title: null,
      body: uniqueBody,
      stage: "draft",
    })
    .returning({ id: contentItems.id });

  const createdContent = createdContentRows[0];
  let secondAssetId: number | null = null;

  try {
    const firstUpload = await attachUploadedImageToContent({
      workspaceId: workspace.id,
      contentItemId: createdContent.id,
      file: new File([Buffer.from("source-one")], "source-one.png", {
        type: "image/png",
      }),
      storage,
    });
    const secondUpload = await attachUploadedImageToContent({
      workspaceId: workspace.id,
      contentItemId: createdContent.id,
      file: new File([Buffer.from("source-two")], "source-two.png", {
        type: "image/png",
      }),
      storage,
    });

    secondAssetId = secondUpload.assetId;

    const firstSelection = await addContentMediaAssetToVariantSelection({
      workspaceId: workspace.id,
      contentItemId: createdContent.id,
      platform: "instagram",
      mediaAssetId: firstUpload.assetId,
    });
    const secondSelection = await addContentMediaAssetToVariantSelection({
      workspaceId: workspace.id,
      contentItemId: createdContent.id,
      platform: "instagram",
      mediaAssetId: secondUpload.assetId,
    });

    assert.equal(firstSelection.variantId, secondSelection.variantId);

    const removal = await removeContentMediaAttachment({
      workspaceId: workspace.id,
      contentItemId: createdContent.id,
      mediaAssetId: firstUpload.assetId,
      storage,
    });

    const remainingContentRows = await db
      .select({
        mediaAssetId: contentMedia.mediaAssetId,
        sortOrder: contentMedia.sortOrder,
      })
      .from(contentMedia)
      .where(eq(contentMedia.contentItemId, createdContent.id))
      .orderBy(contentMedia.sortOrder);
    const remainingVariantRows = await db
      .select({
        mediaAssetId: variantMedia.mediaAssetId,
        sortOrder: variantMedia.sortOrder,
      })
      .from(variantMedia)
      .where(eq(variantMedia.variantId, secondSelection.variantId))
      .orderBy(variantMedia.sortOrder);
    const deletedAssetRows = await db
      .select({
        id: mediaAssets.id,
      })
      .from(mediaAssets)
      .where(eq(mediaAssets.id, firstUpload.assetId));

    assert.equal(removal.assetDeleted, true);
    assert.equal(await storage.exists(firstUpload.storageKey), false);
    assert.equal(await storage.exists(secondUpload.storageKey), true);
    assert.equal(deletedAssetRows.length, 0);
    assert.deepEqual(remainingContentRows, [
      {
        mediaAssetId: secondUpload.assetId,
        sortOrder: 0,
      },
    ]);
    assert.deepEqual(remainingVariantRows, [
      {
        mediaAssetId: secondUpload.assetId,
        sortOrder: 0,
      },
    ]);
  } finally {
    if (secondAssetId) {
      await db.delete(mediaAssets).where(eq(mediaAssets.id, secondAssetId));
    }

    await db.delete(contentItems).where(eq(contentItems.id, createdContent.id));
    await rm(root, { recursive: true, force: true });
  }
});

test("removeContentMediaAttachment keeps an asset when a scheduled publication still references it", async () => {
  const db = getDb();
  const workspace = await getDefaultWorkspaceFixture();
  const root = await mkdtemp(path.join(os.tmpdir(), "cmd-social-media-assets-"));
  const storage = createLocalMediaStorage(root);
  const uniqueBody = `Source remove publication reference test ${Date.now()}`;
  const createdContentRows = await db
    .insert(contentItems)
    .values({
      workspaceId: workspace.id,
      title: null,
      body: uniqueBody,
      stage: "draft",
    })
    .returning({ id: contentItems.id });

  const createdContent = createdContentRows[0];
  let assetId: number | null = null;
  let authorizationId: number | null = null;

  try {
    const upload = await attachUploadedImageToContent({
      workspaceId: workspace.id,
      contentItemId: createdContent.id,
      file: new File([Buffer.from("source-publication")], "source-publication.png", {
        type: "image/png",
      }),
      storage,
    });

    assetId = upload.assetId;

    const variantRows = await db
      .insert(variants)
      .values({
        contentItemId: createdContent.id,
        platform: "instagram",
        title: null,
        body: uniqueBody,
        status: "ready",
        validationIssues: [],
      })
      .returning({ id: variants.id });
    const variantId = variantRows[0].id;

    const authorizationRows = await db
      .insert(providerAuthorizations)
      .values({
        workspaceId: workspace.id,
        provider: "instagram",
        providerUserId: `publication-reference-${Date.now()}`,
        providerUserName: "Publication reference auth",
        accessToken: "test-access-token",
        status: "active",
        scopes: [],
      })
      .returning({ id: providerAuthorizations.id });
    authorizationId = authorizationRows[0].id;

    const connectedAccountRows = await db
      .insert(connectedAccounts)
      .values({
        workspaceId: workspace.id,
        providerAuthorizationId: authorizationId,
        platform: "instagram",
        accountType: "instagram_business",
        platformAccountId: `publication-reference-account-${Date.now()}`,
        userLabel: `publication-reference-label-${Date.now()}`,
        status: "active",
        metadata: {},
      })
      .returning({ id: connectedAccounts.id });
    const connectedAccountId = connectedAccountRows[0].id;

    const publicationRows = await db
      .insert(publications)
      .values({
        variantId,
        connectedAccountId,
        titleSnapshot: null,
        bodySnapshot: uniqueBody,
        scheduledFor: new Date(Date.now() + 60_000),
        status: "scheduled",
      })
      .returning({ id: publications.id });
    const publicationId = publicationRows[0].id;

    await db.insert(publicationMedia).values({
      publicationId,
      mediaAssetId: upload.assetId,
      kind: "image",
      storageKey: upload.storageKey,
      originalFilename: "source-publication.png",
      mimeType: "image/png",
      byteSize: upload.byteSize,
      sortOrder: 0,
    });

    const removal = await removeContentMediaAttachment({
      workspaceId: workspace.id,
      contentItemId: createdContent.id,
      mediaAssetId: upload.assetId,
      storage,
    });

    const remainingContentRows = await db
      .select({
        mediaAssetId: contentMedia.mediaAssetId,
      })
      .from(contentMedia)
      .where(eq(contentMedia.contentItemId, createdContent.id));
    const publicationReferenceRows = await db
      .select({
        mediaAssetId: publicationMedia.mediaAssetId,
        storageKey: publicationMedia.storageKey,
      })
      .from(publicationMedia)
      .where(eq(publicationMedia.publicationId, publicationId));
    const assetRows = await db
      .select({
        id: mediaAssets.id,
      })
      .from(mediaAssets)
      .where(eq(mediaAssets.id, upload.assetId));

    assert.equal(removal.assetDeleted, false);
    assert.equal(await storage.exists(upload.storageKey), true);
    assert.equal(remainingContentRows.length, 0);
    assert.equal(assetRows.length, 1);
    assert.deepEqual(publicationReferenceRows, [
      {
        mediaAssetId: upload.assetId,
        storageKey: upload.storageKey,
      },
    ]);
  } finally {
    if (assetId) {
      await db.delete(mediaAssets).where(eq(mediaAssets.id, assetId));
    }
    if (authorizationId) {
      await db.delete(providerAuthorizations).where(eq(providerAuthorizations.id, authorizationId));
    }

    await db.delete(contentItems).where(eq(contentItems.id, createdContent.id));
    await rm(root, { recursive: true, force: true });
  }
});

test("moveVariantMediaAttachment reorders attachments within a variant safely", async () => {
  const db = getDb();
  const workspace = await getDefaultWorkspaceFixture();
  const root = await mkdtemp(path.join(os.tmpdir(), "cmd-social-media-assets-"));
  const storage = createLocalMediaStorage(root);
  const uniqueBody = `Media reorder test ${Date.now()}`;
  const createdContentRows = await db
    .insert(contentItems)
    .values({
      workspaceId: workspace.id,
      title: null,
      body: uniqueBody,
      stage: "draft",
    })
    .returning({ id: contentItems.id });

  const createdContent = createdContentRows[0];
  let assetIds: number[] = [];

  try {
    const firstUpload = await attachUploadedImageToVariant({
      workspaceId: workspace.id,
      contentItemId: createdContent.id,
      platform: "threads",
      file: new File([Buffer.from("one")], "one.png", { type: "image/png" }),
      storage,
    });
    const secondUpload = await attachUploadedImageToVariant({
      workspaceId: workspace.id,
      contentItemId: createdContent.id,
      platform: "threads",
      file: new File([Buffer.from("two")], "two.png", { type: "image/png" }),
      storage,
    });
    const thirdUpload = await attachUploadedImageToVariant({
      workspaceId: workspace.id,
      contentItemId: createdContent.id,
      platform: "threads",
      file: new File([Buffer.from("three")], "three.png", { type: "image/png" }),
      storage,
    });

    assetIds = [firstUpload.assetId, secondUpload.assetId, thirdUpload.assetId];

    const moveResult = await moveVariantMediaAttachment({
      workspaceId: workspace.id,
      contentItemId: createdContent.id,
      platform: "threads",
      mediaAssetId: thirdUpload.assetId,
      direction: "up",
    });

    const linkedMediaRows = await db
      .select({
        mediaAssetId: variantMedia.mediaAssetId,
        sortOrder: variantMedia.sortOrder,
      })
      .from(variantMedia)
      .where(eq(variantMedia.variantId, thirdUpload.variantId))
      .orderBy(variantMedia.sortOrder);

    assert.equal(moveResult.moved, true);
    assert.equal(moveResult.sortOrder, 1);
    assert.deepEqual(linkedMediaRows, [
      {
        mediaAssetId: firstUpload.assetId,
        sortOrder: 0,
      },
      {
        mediaAssetId: thirdUpload.assetId,
        sortOrder: 1,
      },
      {
        mediaAssetId: secondUpload.assetId,
        sortOrder: 2,
      },
    ]);
  } finally {
    if (assetIds.length > 0) {
      await db.delete(mediaAssets).where(inArray(mediaAssets.id, assetIds));
    }

    await db.delete(contentItems).where(eq(contentItems.id, createdContent.id));
    await rm(root, { recursive: true, force: true });
  }
});
