import "server-only";
import type { Database } from "@restomate/db";
import { cacheLife, cacheTag } from "next/cache";
import { getSupabaseEnv } from "../../env";
import { createStatelessAuthClient } from "../../supabase/stateless";
import { PUBLIC_PACKAGES_TAG, type PublicPackage } from "./types";

type Row = Database["public"]["Functions"]["get_public_packages"]["Returns"][number];

// The generated type can't say that a column of a function's result may be null.
type PackageRow = Omit<Row, "description" | "max_locations" | "max_staff" | "max_tables"> & {
  description: string | null;
  max_locations: number | null;
  max_staff: number | null;
  max_tables: number | null;
};

function toPublicPackage(row: PackageRow): PublicPackage {
  return {
    key: row.key,
    name: row.name,
    description: row.description,
    currency: row.currency,
    priceMonthly: row.price_monthly,
    priceYearly: row.price_yearly,
    trialDays: row.trial_days,
    limits: { locations: row.max_locations, staff: row.max_staff, tables: row.max_tables },
    features: {
      onlinePayments: row.feature_online_payments,
      reservations: row.feature_reservations,
      customers: row.feature_customers,
      customRoles: row.feature_custom_roles,
      staffSchedules: row.feature_staff_schedules,
      advancedReports: row.feature_advanced_reports,
      csvExport: row.feature_csv_export,
      themeCustomization: row.feature_theme_customization,
      customDomain: row.feature_custom_domain,
      loyalty: row.feature_loyalty,
    },
  };
}

/**
 * The active, public packages in `sort_order`, for anyone. No session and no cookies, so one cached
 * answer serves every visitor until `updateTag(PUBLIC_PACKAGES_TAG)`; the hourly lifetime only
 * covers changes made outside the app (SQL, seed).
 *
 * `[]` means no package is public. `null` means the list could not be read: that answer gets a
 * lifetime too short to keep, so a failure is never baked into a page or served after recovery.
 * Render it inside `<Suspense>`.
 */
async function readPublicPackages(): Promise<PublicPackage[] | null> {
  "use cache";
  cacheTag(PUBLIC_PACKAGES_TAG);
  try {
    const { data, error } = await createStatelessAuthClient().rpc("get_public_packages");
    if (error || !data) throw new Error("rpc_failed");
    const packages = (data as PackageRow[]).map(toPublicPackage);
    cacheLife("hours");
    return packages;
  } catch {
    console.error("[public] packages_unavailable");
    cacheLife("seconds");
    return null;
  }
}

/**
 * `readPublicPackages` behind one check: with no Supabase variables (a build with no database) the
 * answer is `null` without entering the cache at all. A cache entry with the "seconds" lifetime made
 * the prerender warn "Unexpected cache miss after cache warming" (B1-T14).
 */
export async function getPublicPackages(): Promise<PublicPackage[] | null> {
  try {
    getSupabaseEnv();
  } catch {
    console.error("[public] packages_unavailable");
    return null;
  }
  return readPublicPackages();
}
