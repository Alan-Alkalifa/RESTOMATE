import { createHash } from "node:crypto";
import type { LogoType } from "./schemas";

/** Server only (node:crypto). Storage trusts the declared type, so the bytes are checked here. */

const EXTENSION: Record<LogoType, "png" | "jpg" | "webp"> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

const has = (bytes: Uint8Array, signature: number[], at = 0) =>
  signature.every((b, i) => bytes[at + i] === b);

/** The type the file's first bytes say it is, or null. */
export function sniffLogoType(bytes: Uint8Array): LogoType | null {
  if (has(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (has(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  // "RIFF" <size> "WEBP"
  if (has(bytes, [0x52, 0x49, 0x46, 0x46]) && has(bytes, [0x57, 0x45, 0x42, 0x50], 8))
    return "image/webp";
  return null;
}

/**
 * The object name: the organization's folder and a name made from the content. The same file again
 * (a double submit) is the same object, and another file is another name, so no stale cache.
 */
export function logoPath(orgId: string, bytes: Uint8Array, type: LogoType): string {
  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 32);
  return `${orgId}/${hash}.${EXTENSION[type]}`;
}
