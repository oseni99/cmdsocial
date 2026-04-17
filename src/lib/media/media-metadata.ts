import { execFile as execFileCallback } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { mediaAssets } from "@/lib/db/schema";
import { getMediaStorage } from "./storage";

const execFile = promisify(execFileCallback);

export type ExtractedMediaMetadata = {
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  frameRate: number | null;
};

export type MediaMetadataBackfillRow = {
  mediaAssetId: number;
  kind: "image" | "video";
  storageKey: string;
  mimeType: string;
  originalFilename: string | null;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
};

type FfprobePayload = {
  streams?: Array<{
    width?: number;
    height?: number;
    duration?: string | number;
    avg_frame_rate?: string | number;
    r_frame_rate?: string | number;
  }>;
  format?: {
    duration?: string | number;
  };
};

type ProbeRunner = (filePath: string) => Promise<string>;

const MIME_EXTENSION_MAP: Record<string, string> = {
  "image/gif": ".gif",
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "video/mp4": ".mp4",
  "video/quicktime": ".mov",
  "video/webm": ".webm",
};

function getProbeFileExtension(params: {
  mimeType: string;
  originalFilename?: string | null;
}) {
  const filenameExtension = params.originalFilename
    ? path.extname(params.originalFilename).trim().toLowerCase()
    : "";

  if (filenameExtension) {
    return filenameExtension;
  }

  return MIME_EXTENSION_MAP[params.mimeType.trim().toLowerCase()] ?? "";
}

function parsePositiveInteger(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return Math.round(value);
  }

  return null;
}

function parseDurationSeconds(value: unknown) {
  const numericValue =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number.parseFloat(value)
        : Number.NaN;

  if (!Number.isFinite(numericValue) || numericValue <= 0) {
    return null;
  }

  return Math.max(1, Math.round(numericValue));
}

function parseFrameRate(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return Number(value.toFixed(2));
  }

  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();

  if (!trimmed) {
    return null;
  }

  if (trimmed.includes("/")) {
    const [numeratorText, denominatorText] = trimmed.split("/", 2);
    const numerator = Number.parseFloat(numeratorText ?? "");
    const denominator = Number.parseFloat(denominatorText ?? "");

    if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
      return null;
    }

    const frameRate = numerator / denominator;
    return frameRate > 0 ? Number(frameRate.toFixed(2)) : null;
  }

  const numeric = Number.parseFloat(trimmed);
  return Number.isFinite(numeric) && numeric > 0 ? Number(numeric.toFixed(2)) : null;
}

function toProbeBuffer(bytes: ArrayBuffer | Buffer | Uint8Array) {
  if (Buffer.isBuffer(bytes)) {
    return bytes;
  }

  if (bytes instanceof Uint8Array) {
    return Buffer.from(bytes);
  }

  return Buffer.from(new Uint8Array(bytes));
}

function parseFfprobeOutput(output: string): ExtractedMediaMetadata {
  const payload = JSON.parse(output) as FfprobePayload;
  const stream = payload.streams?.find((candidate) => {
    return (
      parsePositiveInteger(candidate.width) !== null
      || parsePositiveInteger(candidate.height) !== null
      || parseDurationSeconds(candidate.duration) !== null
      || parseFrameRate(candidate.avg_frame_rate ?? candidate.r_frame_rate) !== null
    );
  });

  return {
    width: parsePositiveInteger(stream?.width),
    height: parsePositiveInteger(stream?.height),
    durationSeconds: parseDurationSeconds(stream?.duration ?? payload.format?.duration),
    frameRate: parseFrameRate(stream?.avg_frame_rate ?? stream?.r_frame_rate),
  };
}

async function runFfprobe(filePath: string) {
  const { stdout } = await execFile("ffprobe", [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "stream=width,height,duration,avg_frame_rate,r_frame_rate:format=duration",
    "-of",
    "json",
    filePath,
  ]);

  return stdout;
}

export async function extractMediaMetadata(
  params: {
    bytes: ArrayBuffer | Buffer | Uint8Array;
    mimeType: string;
    originalFilename?: string | null;
  },
  options?: {
    runProbe?: ProbeRunner;
  },
): Promise<ExtractedMediaMetadata> {
  const tempFilePath = path.join(
    os.tmpdir(),
    `cmd-social-media-${randomUUID()}${getProbeFileExtension(params)}`,
  );

  try {
    await fs.writeFile(tempFilePath, toProbeBuffer(params.bytes));
    const probeOutput = await (options?.runProbe ?? runFfprobe)(tempFilePath);
    return parseFfprobeOutput(probeOutput);
  } catch {
    return {
      width: null,
      height: null,
      durationSeconds: null,
      frameRate: null,
    };
  } finally {
    await fs.rm(tempFilePath, { force: true }).catch(() => undefined);
  }
}

function needsMetadataBackfill(row: MediaMetadataBackfillRow) {
  if (row.kind === "video") {
    return row.width == null || row.height == null || row.durationSeconds == null;
  }

  return row.width == null || row.height == null;
}

export async function backfillMissingMediaMetadata<T extends MediaMetadataBackfillRow>(
  rows: T[],
  options?: {
    readStorage?: (storageKey: string) => Promise<Buffer | null>;
    persistMetadata?: (params: {
      mediaAssetId: number;
      metadata: ExtractedMediaMetadata;
    }) => Promise<void>;
    runProbe?: ProbeRunner;
  },
): Promise<T[]> {
  const candidateRows = rows.filter(needsMetadataBackfill);

  if (candidateRows.length === 0) {
    return rows;
  }

  const readStorage = options?.readStorage ?? ((storageKey: string) => getMediaStorage().read(storageKey));
  const persistMetadata =
    options?.persistMetadata
    ?? (async (params: { mediaAssetId: number; metadata: ExtractedMediaMetadata }) => {
      await getDb()
        .update(mediaAssets)
        .set({
          width: params.metadata.width,
          height: params.metadata.height,
          durationSeconds: params.metadata.durationSeconds,
          updatedAt: new Date(),
        })
        .where(eq(mediaAssets.id, params.mediaAssetId));
    });

  const updates = new Map<number, ExtractedMediaMetadata>();

  for (const row of candidateRows) {
    const bytes = await readStorage(row.storageKey);

    if (!bytes) {
      continue;
    }

    const extractedMetadata = await extractMediaMetadata(
      {
        bytes,
        mimeType: row.mimeType,
        originalFilename: row.originalFilename,
      },
      {
        runProbe: options?.runProbe,
      },
    );

    const nextMetadata = {
      width: row.width ?? extractedMetadata.width,
      height: row.height ?? extractedMetadata.height,
      durationSeconds: row.durationSeconds ?? extractedMetadata.durationSeconds,
      frameRate: extractedMetadata.frameRate,
    };

    if (
      nextMetadata.width === row.width
      && nextMetadata.height === row.height
      && nextMetadata.durationSeconds === row.durationSeconds
    ) {
      continue;
    }

    await persistMetadata({
      mediaAssetId: row.mediaAssetId,
      metadata: nextMetadata,
    });
    updates.set(row.mediaAssetId, nextMetadata);
  }

  if (updates.size === 0) {
    return rows;
  }

  return rows.map((row) => {
    const nextMetadata = updates.get(row.mediaAssetId);

    if (!nextMetadata) {
      return row;
    }

    return {
      ...row,
      width: nextMetadata.width,
      height: nextMetadata.height,
      durationSeconds: nextMetadata.durationSeconds,
    };
  });
}
