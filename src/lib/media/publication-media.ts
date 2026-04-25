import { createHmac, timingSafeEqual } from "node:crypto";

import { and, eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { publicationMedia } from "@/lib/db/schema";

const DEFAULT_APP_URL = "http://127.0.0.1:3000";
const PUBLICATION_MEDIA_TOKEN_MAX_AGE_SECONDS = 60 * 10;

type PublicationMediaTokenPayload = {
  mediaId: number;
  exp: number;
};

export type PublicationMediaFile = {
  id: number;
  kind: "image" | "video";
  storageKey: string;
  originalFilename: string | null;
  mimeType: string;
  byteSize: number | null;
};

function getPublicationMediaBaseUrl() {
  const configuredUrl =
    process.env.THREADS_APP_URL?.trim() ||
    process.env.META_APP_URL?.trim() ||
    process.env.APP_URL?.trim() ||
    DEFAULT_APP_URL;

  return configuredUrl.replace(/\/$/, "");
}

function getPublicationMediaSigningSecret() {
  const secret =
    process.env.THREADS_APP_SECRET?.trim() ||
    process.env.META_APP_SECRET?.trim() ||
    process.env.LINKEDIN_CLIENT_SECRET?.trim() ||
    process.env.X_CLIENT_SECRET?.trim() ||
    null;

  if (!secret) {
    throw new Error(
      "A provider app secret is required before signed publication media URLs can be generated.",
    );
  }

  return secret;
}

function encodePublicationMediaPayload(payload: PublicationMediaTokenPayload) {
  return Buffer.from(JSON.stringify(payload)).toString("base64url");
}

function signPublicationMediaPayload(encodedPayload: string) {
  return createHmac("sha256", getPublicationMediaSigningSecret())
    .update(encodedPayload)
    .digest("base64url");
}

function createPublicationMediaToken(mediaId: number, now = new Date()) {
  const encodedPayload = encodePublicationMediaPayload({
    mediaId,
    exp: Math.floor(now.getTime() / 1000) + PUBLICATION_MEDIA_TOKEN_MAX_AGE_SECONDS,
  });
  const signature = signPublicationMediaPayload(encodedPayload);

  return `${encodedPayload}.${signature}`;
}

export function validatePublicationMediaToken(params: {
  mediaId: number;
  token: string;
  now?: Date;
}) {
  const [encodedPayload, encodedSignature, ...remainder] = params.token.split(".");

  if (!encodedPayload || !encodedSignature || remainder.length > 0) {
    return false;
  }

  const expectedSignature = signPublicationMediaPayload(encodedPayload);
  const providedSignatureBuffer = Buffer.from(encodedSignature);
  const expectedSignatureBuffer = Buffer.from(expectedSignature);

  if (
    providedSignatureBuffer.length !== expectedSignatureBuffer.length ||
    !timingSafeEqual(providedSignatureBuffer, expectedSignatureBuffer)
  ) {
    return false;
  }

  let payload: PublicationMediaTokenPayload;

  try {
    payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8")) as PublicationMediaTokenPayload;
  } catch {
    return false;
  }

  if (
    !Number.isInteger(payload.mediaId) ||
    payload.mediaId <= 0 ||
    !Number.isInteger(payload.exp) ||
    payload.exp <= 0
  ) {
    return false;
  }

  if (payload.mediaId !== params.mediaId) {
    return false;
  }

  const nowSeconds = Math.floor((params.now ?? new Date()).getTime() / 1000);
  return nowSeconds <= payload.exp;
}

export function buildSignedPublicationMediaPath(mediaId: number) {
  if (!Number.isInteger(mediaId) || mediaId <= 0) {
    throw new Error("A valid publication media id is required before building a public URL.");
  }

  const routeUrl = new URL(`/api/publication-media/${mediaId}`, DEFAULT_APP_URL);
  routeUrl.searchParams.set("token", createPublicationMediaToken(mediaId));
  return `${routeUrl.pathname}${routeUrl.search}`;
}

export function buildSignedPublicationMediaUrl(mediaId: number) {
  if (!Number.isInteger(mediaId) || mediaId <= 0) {
    throw new Error("A valid publication media id is required before building a public URL.");
  }

  const routeUrl = new URL(buildSignedPublicationMediaPath(mediaId), getPublicationMediaBaseUrl());
  return routeUrl.toString();
}

export function buildSignedTikTokPublicationPhotoUrl(mediaId: number) {
  const routeUrl = new URL(buildSignedPublicationMediaUrl(mediaId));
  routeUrl.searchParams.set("normalize", "tiktok_photo");
  return routeUrl.toString();
}

export async function getPublicationMediaFileById(mediaId: number): Promise<PublicationMediaFile | null> {
  if (!Number.isInteger(mediaId) || mediaId <= 0) {
    throw new Error("A valid publication media id is required before reading media.");
  }

  const db = getDb();
  const rows = await db
    .select({
      id: publicationMedia.id,
      kind: publicationMedia.kind,
      storageKey: publicationMedia.storageKey,
      originalFilename: publicationMedia.originalFilename,
      mimeType: publicationMedia.mimeType,
      byteSize: publicationMedia.byteSize,
    })
    .from(publicationMedia)
    .where(and(eq(publicationMedia.id, mediaId)))
    .limit(1);

  return rows[0] ?? null;
}
