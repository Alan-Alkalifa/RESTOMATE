/**
 * What a restaurant's package allows, by org ID (M1-BE-06): for locked-feature screens
 * (M1-FE-09) and limit checks. Server only. It answers for the signed-in caller through
 * `getOrgContext`, so only an active member of an active org gets anything.
 *
 * With an `OrgContext` already in hand, use `hasFeature(ctx, key)` from `lib/auth` instead.
 * The database triggers stay the authority on limits.
 */
import "server-only";
import { type ActionResult, type FeatureKey, fail, getOrgContext, ok } from "../auth";
import { hasFeature as contextHasFeature } from "../auth/org";

/** `null` is unlimited. */
export type OrgLimits = {
  maxLocations: number | null;
  maxStaff: number | null;
  maxTables: number | null;
};

/** Whether the restaurant's package includes the feature. Any refusal or failure is `false`. */
export async function hasFeature(orgId: string, feature: FeatureKey): Promise<boolean> {
  const result = await getOrgContext({ orgId });
  return result.ok && contextHasFeature(result.ctx, feature);
}

/** The package's limits. No current subscription allows nothing (all zero). */
export async function getOrgLimits(orgId: string): Promise<ActionResult<OrgLimits>> {
  const result = await getOrgContext({ orgId });
  if (!result.ok) return fail(result.reason);
  const pkg = result.ctx.package;
  if (!pkg) return ok({ maxLocations: 0, maxStaff: 0, maxTables: 0 });
  return ok({
    maxLocations: pkg.max_locations,
    maxStaff: pkg.max_staff,
    maxTables: pkg.max_tables,
  });
}
