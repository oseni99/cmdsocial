import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCallback);
const SALT_BYTES = 16;
const KEY_LENGTH = 64;

function encodeBuffer(value: Buffer) {
  return value.toString("base64url");
}

function decodeBuffer(value: string) {
  return Buffer.from(value, "base64url");
}

export async function hashPassword(password: string) {
  const salt = randomBytes(SALT_BYTES);
  const derivedKey = (await scrypt(password, salt, KEY_LENGTH)) as Buffer;

  return `scrypt$${encodeBuffer(salt)}$${encodeBuffer(derivedKey)}`;
}

export async function verifyPassword(password: string, storedHash: string | null | undefined) {
  if (!storedHash?.startsWith("scrypt$")) {
    return false;
  }

  const [, saltValue, hashValue] = storedHash.split("$");

  if (!saltValue || !hashValue) {
    return false;
  }

  const salt = decodeBuffer(saltValue);
  const expectedHash = decodeBuffer(hashValue);
  const actualHash = (await scrypt(password, salt, expectedHash.length)) as Buffer;

  if (actualHash.length !== expectedHash.length) {
    return false;
  }

  return timingSafeEqual(actualHash, expectedHash);
}

export function isValidPassword(password: string) {
  return password.trim().length >= 8;
}
