"use server";

import type { Database } from "@restomate/db";
import { updateTag } from "next/cache";
import { type ActionResult, FEATURE_KEYS, fail, ok, requirePlatformAdmin } from "../../../auth";
import { createAdminClient } from "../../../supabase/admin";
import { readInput } from "../../auth/schemas";
import { fieldErrorsOf } from "../tenants/schemas";
import {
  type AdminPackage,
  type PackageFields,
  createPackageSchema,
  packageIdSchema,
  updatePackageSchema,
} from "./schemas";
import { PUBLIC_PACKAGES_TAG } from "./tags";

/*
 * Platform admin: packages (M1-BE-06). Every export calls `requirePlatformAdmin()` before reading
 * its input. Writes go through the `admin_*_package` database functions with the service role,
 * which change the row and write the audit entry in one transaction, then refresh the public
 * pricing tag. Archiving never changes a subscription.
 */

type Row = Database["public"]["Tables"]["packages"]["Row"];

function toPackage(row: Row): AdminPackage {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    description: row.description,
    currency: row.currency,
    priceMonthly: row.price_monthly,
    priceYearly: row.price_yearly,
    trialDays: row.trial_days,
    maxLocations: row.max_locations,
    maxStaff: row.max_staff,
    maxTables: row.max_tables,
    features: Object.fromEntries(
      FEATURE_KEYS.map((key) => [key, row[`feature_${key}`]]),
    ) as AdminPackage["features"],
    isActive: row.is_active,
    isPublic: row.is_public,
    isDefault: row.is_default,
    sortOrder: row.sort_order,
  };
}

/** Column name -> value, as `admin_save_package` reads it. */
function toColumns(fields: PackageFields) {
  return {
    name: fields.name,
    description: fields.description,
    currency: fields.currency,
    price_monthly: fields.priceMonthly,
    price_yearly: fields.priceYearly,
    trial_days: fields.trialDays,
    max_locations: fields.maxLocations,
    max_staff: fields.maxStaff,
    max_tables: fields.maxTables,
    ...Object.fromEntries(FEATURE_KEYS.map((key) => [`feature_${key}`, fields.features[key]])),
    is_public: fields.isPublic,
    sort_order: fields.sortOrder,
  };
}

function writeError(error: { code?: unknown; message?: unknown }): ReturnType<typeof fail> {
  switch (error.message) {
    case "NOT_PLATFORM_ADMIN":
      return fail("not_platform_admin");
    case "PACKAGE_NOT_FOUND":
      return fail("not_found");
    case "PACKAGE_IS_DEFAULT":
      return fail("conflict", { form: ["platform.package.is_default"] });
    case "PACKAGE_ARCHIVED":
      return fail("conflict", { form: ["platform.package.archived"] });
  }
  if (error.code === "23505") return fail("conflict", { key: ["platform.key.taken"] });
  if (error.code === "23514") return fail("validation", { form: ["platform.field.invalid"] });
  // No SQLSTATE: no answer from the database. 57014: statement timeout.
  return fail(!error.code || error.code === "57014" ? "unavailable" : "unknown");
}

/** Every package, archived ones included, in display order. */
export async function listPackages(): Promise<ActionResult<{ packages: AdminPackage[] }>> {
  const admin = await requirePlatformAdmin();
  if (!admin.ok) return admin;
  const { data, error } = await createAdminClient()
    .from("packages")
    .select("*")
    .order("sort_order")
    .order("key");
  if (error) return writeError(error);
  return ok({ packages: data.map(toPackage) });
}

export async function createPackage(input: unknown): Promise<ActionResult<{ packageId: string }>> {
  const admin = await requirePlatformAdmin();
  if (!admin.ok) return admin;
  const parsed = createPackageSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const { key, ...fields } = parsed.data;

  const { data, error } = await createAdminClient().rpc("admin_save_package", {
    p_actor_id: admin.data.userId,
    p_package_id: null as unknown as string, // null creates; the generated type has no null
    p_values: { key, ...toColumns(fields) },
  });
  if (error) return writeError(error);
  updateTag(PUBLIC_PACKAGES_TAG);
  return ok({ packageId: data });
}

/** Replaces every editable field. The key, archived state and default are not editable here. */
export async function updatePackage(input: unknown): Promise<ActionResult<void>> {
  const admin = await requirePlatformAdmin();
  if (!admin.ok) return admin;
  const parsed = updatePackageSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const { packageId, ...fields } = parsed.data;

  const { error } = await createAdminClient().rpc("admin_save_package", {
    p_actor_id: admin.data.userId,
    p_package_id: packageId,
    p_values: toColumns(fields),
  });
  if (error) return writeError(error);
  updateTag(PUBLIC_PACKAGES_TAG);
  return ok();
}

async function changeState(
  fn: "admin_archive_package" | "admin_set_default_package",
  input: unknown,
): Promise<ActionResult<void>> {
  const admin = await requirePlatformAdmin();
  if (!admin.ok) return admin;
  const parsed = packageIdSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));

  const { error } = await createAdminClient().rpc(fn, {
    p_actor_id: admin.data.userId,
    p_package_id: parsed.data.packageId,
  });
  if (error) return writeError(error);
  updateTag(PUBLIC_PACKAGES_TAG);
  return ok();
}

/** Hides the package from new use. Restaurants already on it keep it. Not for the default. */
export async function archivePackage(input: unknown): Promise<ActionResult<void>> {
  return changeState("admin_archive_package", input);
}

/** The package new restaurants start their trial on. Not an archived one. */
export async function setDefaultPackage(input: unknown): Promise<ActionResult<void>> {
  return changeState("admin_set_default_package", input);
}
