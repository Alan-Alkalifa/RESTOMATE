import { randomUUID } from "node:crypto";
import { sniffLogoType } from "../onboarding/logo";
import type { LogoType } from "../onboarding/schemas";

/** Server only (node:crypto). The same bytes check as the M1 logo, with the menu image limits. */

export const MENU_IMAGE_BUCKET = "menu-images";

const EXTENSION: Record<LogoType, "png" | "jpg" | "webp"> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

/** The type the file's first bytes say it is, or null. */
export const sniffMenuImageType = sniffLogoType;

/** `<org id>/<item id>/<random>.<ext>`: a new name for every upload, so a replace never overwrites. */
export function menuImagePath(orgId: string, itemId: string, type: LogoType): string {
  return `${orgId}/${itemId}/${randomUUID().replaceAll("-", "")}.${EXTENSION[type]}`;
}
