import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

export const DEFAULT_MEDIA_STORAGE_ROOT = path.join(process.cwd(), ".local", "media");
const DEFAULT_MEDIA_STORAGE_DRIVER = "local";

export type MediaStorageWriteInput = {
  storageKey: string;
  bytes: ArrayBuffer | Buffer | Uint8Array;
  contentType?: string;
};

export type MediaStorageWriteResult = {
  storageKey: string;
  byteSize: number;
  absolutePath: string;
};

export interface MediaStorage {
  save(input: MediaStorageWriteInput): Promise<MediaStorageWriteResult>;
  read(storageKey: string): Promise<Buffer | null>;
  delete(storageKey: string): Promise<void>;
  exists(storageKey: string): Promise<boolean>;
  getSignedReadUrl?(storageKey: string, options?: { expiresInSeconds?: number }): Promise<string | null>;
  resolvePath(storageKey: string): string;
}

type MediaStorageDriver = "local" | "s3";

type S3MediaStorageConfig = {
  bucket: string;
  region: string;
  endpoint?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  forcePathStyle?: boolean;
};

function hasOnlyHeaderSafeVisibleAscii(value: string) {
  return /^[\x21-\x7E]+$/.test(value);
}

function validateS3CredentialField(params: {
  fieldName: "MEDIA_STORAGE_ACCESS_KEY_ID" | "MEDIA_STORAGE_SECRET_ACCESS_KEY";
  value: string | undefined;
}) {
  const value = params.value?.trim();

  if (!value) {
    return undefined;
  }

  if (!hasOnlyHeaderSafeVisibleAscii(value)) {
    throw new Error(
      `${params.fieldName} contains invalid characters. Re-copy the S3/R2 credential value without spaces, quotes, unicode characters, or hidden line breaks.`,
    );
  }

  if (value.startsWith("cfat_")) {
    throw new Error(
      `${params.fieldName} looks like a generic Cloudflare API token (cfat_...). This app needs R2 S3-compatible access key credentials instead: an Access Key ID plus Secret Access Key.`,
    );
  }

  return value;
}

function toBuffer(bytes: ArrayBuffer | Buffer | Uint8Array): Buffer {
  if (Buffer.isBuffer(bytes)) {
    return bytes;
  }

  if (bytes instanceof Uint8Array) {
    return Buffer.from(bytes);
  }

  return Buffer.from(bytes);
}

function assertSafeStorageKey(storageKey: string) {
  const normalizedKey = storageKey.replace(/\\/g, "/").trim();

  if (normalizedKey.length === 0) {
    throw new Error("Media storage keys cannot be empty.");
  }

  if (normalizedKey.startsWith("/")) {
    throw new Error("Media storage keys must be relative paths.");
  }

  const segments = normalizedKey.split("/");
  const hasUnsafeSegment = segments.some((segment) => (
    segment.length === 0 || segment === "." || segment === ".."
  ));

  if (hasUnsafeSegment) {
    throw new Error("Media storage keys cannot contain empty, dot, or parent segments.");
  }
}

export function createLocalMediaStorage(rootPath = DEFAULT_MEDIA_STORAGE_ROOT): MediaStorage {
  function resolvePath(storageKey: string) {
    assertSafeStorageKey(storageKey);
    return path.join(rootPath, storageKey);
  }

  return {
    async save({ storageKey, bytes }) {
      const absolutePath = resolvePath(storageKey);
      const buffer = toBuffer(bytes);

      await mkdir(path.dirname(absolutePath), { recursive: true });
      await writeFile(absolutePath, buffer);

      return {
        storageKey,
        byteSize: buffer.byteLength,
        absolutePath,
      };
    },

    async read(storageKey) {
      try {
        return await readFile(resolvePath(storageKey));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          return null;
        }

        throw error;
      }
    },

    async delete(storageKey) {
      await rm(resolvePath(storageKey), { force: true });
    },

    async exists(storageKey) {
      try {
        await stat(resolvePath(storageKey));
        return true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          return false;
        }

        throw error;
      }
    },

    async getSignedReadUrl() {
      return null;
    },

    resolvePath,
  };
}

function isTruthy(value: string | undefined) {
  if (!value) {
    return false;
  }

  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes" || normalized === "on";
}

function isMissingObjectError(error: unknown) {
  const candidate = error as {
    name?: string;
    Code?: string;
    $metadata?: {
      httpStatusCode?: number;
    };
  };

  return (
    candidate?.name === "NoSuchKey"
    || candidate?.name === "NotFound"
    || candidate?.Code === "NoSuchKey"
    || candidate?.Code === "NotFound"
    || candidate?.$metadata?.httpStatusCode === 404
  );
}

function createS3Client(config: S3MediaStorageConfig) {
  return new S3Client({
    region: config.region,
    endpoint: config.endpoint,
    forcePathStyle: config.forcePathStyle,
    credentials:
      config.accessKeyId && config.secretAccessKey
        ? {
            accessKeyId: config.accessKeyId,
            secretAccessKey: config.secretAccessKey,
          }
        : undefined,
  });
}

export function createS3MediaStorage(config: S3MediaStorageConfig): MediaStorage {
  const bucket = config.bucket.trim();
  const client = createS3Client(config);

  if (!bucket) {
    throw new Error("MEDIA_STORAGE_BUCKET is required when MEDIA_STORAGE_DRIVER is set to s3.");
  }

  return {
    async save({ storageKey, bytes, contentType }) {
      assertSafeStorageKey(storageKey);
      const buffer = toBuffer(bytes);

      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: storageKey,
          Body: buffer,
          ContentType: contentType?.trim() || undefined,
        }),
      );

      return {
        storageKey,
        byteSize: buffer.byteLength,
        absolutePath: `s3://${bucket}/${storageKey}`,
      };
    },

    async read(storageKey) {
      assertSafeStorageKey(storageKey);

      try {
        const response = await client.send(
          new GetObjectCommand({
            Bucket: bucket,
            Key: storageKey,
          }),
        );

        if (!response.Body) {
          return null;
        }

        const bytes = await response.Body.transformToByteArray();
        return Buffer.from(bytes);
      } catch (error) {
        if (isMissingObjectError(error)) {
          return null;
        }

        throw error;
      }
    },

    async delete(storageKey) {
      assertSafeStorageKey(storageKey);

      await client.send(
        new DeleteObjectCommand({
          Bucket: bucket,
          Key: storageKey,
        }),
      );
    },

    async exists(storageKey) {
      assertSafeStorageKey(storageKey);

      try {
        await client.send(
          new HeadObjectCommand({
            Bucket: bucket,
            Key: storageKey,
          }),
        );
        return true;
      } catch (error) {
        if (isMissingObjectError(error)) {
          return false;
        }

        throw error;
      }
    },

    async getSignedReadUrl(storageKey, options) {
      assertSafeStorageKey(storageKey);

      const expiresInSeconds = options?.expiresInSeconds ?? 600;

      return getSignedUrl(
        client,
        new GetObjectCommand({
          Bucket: bucket,
          Key: storageKey,
        }),
        {
          expiresIn: expiresInSeconds,
        },
      );
    },

    resolvePath(storageKey) {
      assertSafeStorageKey(storageKey);
      return `s3://${bucket}/${storageKey}`;
    },
  };
}

export function getMediaStorageDriver(env: NodeJS.ProcessEnv = process.env): MediaStorageDriver {
  const configuredDriver = env.MEDIA_STORAGE_DRIVER?.trim().toLowerCase() || DEFAULT_MEDIA_STORAGE_DRIVER;

  if (configuredDriver === "local" || configuredDriver === "s3") {
    return configuredDriver;
  }

  throw new Error(`Unsupported MEDIA_STORAGE_DRIVER "${configuredDriver}". Use "local" or "s3".`);
}

export function createConfiguredMediaStorage(env: NodeJS.ProcessEnv = process.env) {
  const driver = getMediaStorageDriver(env);

  if (driver === "local") {
    return createLocalMediaStorage(env.MEDIA_STORAGE_LOCAL_ROOT?.trim() || DEFAULT_MEDIA_STORAGE_ROOT);
  }

  const region = env.MEDIA_STORAGE_REGION?.trim();

  if (!region) {
    throw new Error("MEDIA_STORAGE_REGION is required when MEDIA_STORAGE_DRIVER is set to s3.");
  }

  const accessKeyId = validateS3CredentialField({
    fieldName: "MEDIA_STORAGE_ACCESS_KEY_ID",
    value: env.MEDIA_STORAGE_ACCESS_KEY_ID,
  });
  const secretAccessKey = validateS3CredentialField({
    fieldName: "MEDIA_STORAGE_SECRET_ACCESS_KEY",
    value: env.MEDIA_STORAGE_SECRET_ACCESS_KEY,
  });

  if ((accessKeyId && !secretAccessKey) || (!accessKeyId && secretAccessKey)) {
    throw new Error(
      "MEDIA_STORAGE_ACCESS_KEY_ID and MEDIA_STORAGE_SECRET_ACCESS_KEY must either both be set or both be omitted when MEDIA_STORAGE_DRIVER is s3.",
    );
  }

  return createS3MediaStorage({
    bucket: env.MEDIA_STORAGE_BUCKET?.trim() || "",
    region,
    endpoint: env.MEDIA_STORAGE_ENDPOINT?.trim() || undefined,
    accessKeyId,
    secretAccessKey,
    forcePathStyle: isTruthy(env.MEDIA_STORAGE_FORCE_PATH_STYLE),
  });
}

let defaultMediaStorage: MediaStorage | null = null;

export function getMediaStorage() {
  if (defaultMediaStorage) {
    return defaultMediaStorage;
  }

  defaultMediaStorage = createConfiguredMediaStorage();
  return defaultMediaStorage;
}
