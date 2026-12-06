"use server";

import type { Json } from "@restomate/db";
import { updateTag } from "next/cache";
import type { z } from "zod";
import { type ActionResult, fail, ok, requirePlatformAdmin } from "../../../auth";
import { createAdminClient } from "../../../supabase/admin";
import { readInput } from "../../auth/schemas";
import {
  type PlatformSettings,
  defaultCurrenciesSchema,
  maintenanceBannerSchema,
  settingFieldErrors,
  signupEnabledSchema,
  taxPresetsSchema,
} from "./schemas";
import { PLATFORM_SETTINGS_TAG, SETTING_KEYS, readSettingRows } from "./values";

/*
 * Platform admin: settings (M1-BE-07). Every export calls `requirePlatformAdmin()` before reading
 * its input. A write goes through `admin_set_platform_setting`, which stores the value and the
 * audit entry (before and after) in one transaction, then refreshes the settings tag.
 */

function databaseError(error: { code?: unknown; message?: unknown }): ReturnType<typeof fail> {
  if (error.message === "NOT_PLATFORM_ADMIN") return fail("not_platform_admin");
  if (error.message === "SETTING_INVALID") return fail("validation");
  // No SQLSTATE: no answer from the database. 57014: statement timeout.
  return fail(!error.code || error.code === "57014" ? "unavailable" : "unknown");
}

/** Every setting, read fresh for the admin's form. */
export async function getPlatformSettings(): Promise<ActionResult<PlatformSettings>> {
  const admin = await requirePlatformAdmin();
  if (!admin.ok) return admin;
  const { data, error } = await createAdminClient()
    .from("platform_settings")
    .select("key, value")
    .in("key", Object.values(SETTING_KEYS));
  if (error) return databaseError(error);
  return ok(readSettingRows(data));
}

async function write<S extends z.ZodType>(
  key: string,
  schema: S,
  input: unknown,
  value: (parsed: z.output<S>) => Json,
): Promise<ActionResult<void>> {
  const admin = await requirePlatformAdmin();
  if (!admin.ok) return admin;
  const parsed = schema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", settingFieldErrors(parsed.error));

  const { error } = await createAdminClient().rpc("admin_set_platform_setting", {
    p_actor_id: admin.data.userId,
    p_key: key,
    p_value: value(parsed.data),
  });
  if (error) return databaseError(error);
  updateTag(PLATFORM_SETTINGS_TAG);
  return ok();
}

/** `input`: `{ enabled }`. */
export async function setSignupEnabled(input: unknown): Promise<ActionResult<void>> {
  return write(SETTING_KEYS.signupEnabled, signupEnabledSchema, input, (v) => v.enabled);
}

/** `input`: `{ enabled, level, message: { en, id } }`. */
export async function setMaintenanceBanner(input: unknown): Promise<ActionResult<void>> {
  return write(SETTING_KEYS.maintenanceBanner, maintenanceBannerSchema, input, (v) => v);
}

/** `input`: `{ currencies }`, in the order to offer them. */
export async function setDefaultCurrencies(input: unknown): Promise<ActionResult<void>> {
  return write(SETTING_KEYS.defaultCurrencies, defaultCurrenciesSchema, input, (v) => v.currencies);
}

/** `input`: `{ presets: [{ name, rateBps, inclusive }] }`, replacing the list. */
export async function setTaxPresets(input: unknown): Promise<ActionResult<void>> {
  return write(SETTING_KEYS.taxPresets, taxPresetsSchema, input, (v) => v.presets);
}
