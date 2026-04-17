import { execFile as execFileCallback } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFile = promisify(execFileCallback);

const TIKTOK_SAFE_FRAME_RATE = 30;

type ExecRunner = (file: string, args: string[]) => Promise<void>;

export type TikTokVideoNormalizationInput = {
  bytes: Buffer;
  mimeType: string;
  originalFilename: string | null;
  frameRate: number | null;
};

export type TikTokVideoNormalizationResult = {
  bytes: Buffer;
  mimeType: string;
  originalFilename: string | null;
  normalized: boolean;
};

function hasSupportedTikTokFrameRate(frameRate: number | null) {
  return typeof frameRate === "number" && Number.isFinite(frameRate) && frameRate >= 23 && frameRate <= 60;
}

function buildNormalizedFilename(originalFilename: string | null) {
  const baseName = originalFilename?.trim() || "video";
  const extension = path.extname(baseName);
  const withoutExtension = extension ? baseName.slice(0, -extension.length) : baseName;
  return `${withoutExtension || "video"}-tiktok.mp4`;
}

function resolveInputExtension(params: {
  mimeType: string;
  originalFilename: string | null;
}) {
  const fromFilename = params.originalFilename ? path.extname(params.originalFilename).trim().toLowerCase() : "";

  if (fromFilename) {
    return fromFilename;
  }

  if (params.mimeType === "video/quicktime") {
    return ".mov";
  }

  if (params.mimeType === "video/webm") {
    return ".webm";
  }

  return ".mp4";
}

function needsTikTokNormalization(params: {
  mimeType: string;
  frameRate: number | null;
}) {
  if (params.mimeType !== "video/mp4") {
    return true;
  }

  if (params.frameRate === null) {
    return false;
  }

  return !hasSupportedTikTokFrameRate(params.frameRate);
}

async function runFfmpeg(file: string, args: string[]) {
  await execFile(file, args);
}

export async function normalizeTikTokVideoForUpload(
  params: TikTokVideoNormalizationInput,
  options?: {
    runFfmpeg?: ExecRunner;
  },
): Promise<TikTokVideoNormalizationResult> {
  if (
    !needsTikTokNormalization({
      mimeType: params.mimeType,
      frameRate: params.frameRate,
    })
  ) {
    return {
      bytes: params.bytes,
      mimeType: params.mimeType,
      originalFilename: params.originalFilename,
      normalized: false,
    };
  }

  const tempInputPath = path.join(
    os.tmpdir(),
    `cmd-social-tiktok-input-${randomUUID()}${resolveInputExtension(params)}`,
  );
  const tempOutputPath = path.join(os.tmpdir(), `cmd-social-tiktok-output-${randomUUID()}.mp4`);

  try {
    await fs.writeFile(tempInputPath, params.bytes);

    await (options?.runFfmpeg ?? runFfmpeg)("ffmpeg", [
      "-y",
      "-i",
      tempInputPath,
      "-vf",
      `fps=${TIKTOK_SAFE_FRAME_RATE}`,
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      tempOutputPath,
    ]);

    const normalizedBytes = await fs.readFile(tempOutputPath);

    return {
      bytes: normalizedBytes,
      mimeType: "video/mp4",
      originalFilename: buildNormalizedFilename(params.originalFilename),
      normalized: true,
    };
  } finally {
    await fs.rm(tempInputPath, { force: true }).catch(() => undefined);
    await fs.rm(tempOutputPath, { force: true }).catch(() => undefined);
  }
}
