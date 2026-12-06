/**
 * Server reads of the platform settings (M1-BE-07). Server only: the table has no client access,
 * so these use the service role and hand out only what is listed.
 *
 *   getPublicSettings()   signup flag and banner, for pages. Cached, refreshed on every write.
 *   isSignupEnabled()     the check the signup action makes. Never cached.
 */
import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { createAdminClient } from "../../../supabase/admin";
import type { PublicSettings } from "./schemas";
import { PLATFORM_SETTINGS_TAG, SETTING_KEYS, readSettingRows } from "./values";

async function loadRows(keys: string[]) {
  const { data, error } = await createAdminClient()
    .from("platform_settings")
    .select("key, value")
    .in("key", keys);
  if (error) throw new Error("settings_unavailable"); // thrown, so a failure is never cached
  return data;
}

async function loadPublicSettings(): Promise<PublicSettings> {
  "use cache";
  cacheTag(PLATFORM_SETTINGS_TAG);
  cacheLife("minutes");
  const settings = readSettingRows(
    await loadRows([SETTING_KEYS.signupEnabled, SETTING_KEYS.maintenanceBanner]),
  );
  const { enabled, level, message } = settings.maintenanceBanner;
  return {
    signupEnabled: settings.signupEnabled,
    maintenanceBanner: enabled ? { level, message } : null,
  };
}

/**
 * For the marketing site, the signup pages and the admin banner. If the settings can't be read it
 * answers "open, no banner": this is for display, and `isSignupEnabled` still guards signup.
 */
export async function getPublicSettings(): Promise<PublicSettings> {
  try {
    return await loadPublicSettings();
  } catch {
    return { signupEnabled: true, maintenanceBanner: null };
  }
}

/**
 * Whether new accounts may sign up now. Read from the database on every call, so a change applies
 * to the next request on every server. If it can't be read, the answer is `false`.
 */
export async function isSignupEnabled(): Promise<boolean> {
  try {
    return readSettingRows(await loadRows([SETTING_KEYS.signupEnabled])).signupEnabled;
  } catch {
    return false;
  }
}
