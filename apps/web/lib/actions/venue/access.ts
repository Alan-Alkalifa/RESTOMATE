import "server-only";
import { type PermissionKey, fail, getOrgContext, ok, requirePermission } from "../../auth";
import { createClient } from "../../supabase/server";

/**
 * The checks before any floor plan read or write: an active member with the permission, and a
 * location of that org they can reach (row level security answers that). A location that is unknown,
 * in another org or out of reach is `forbidden` alike. The database functions check again.
 */
export async function venueAccess(
  input: { orgId: string; locationId: string },
  permission: PermissionKey | readonly PermissionKey[], // any one of them
) {
  const access = await getOrgContext({ orgId: input.orgId });
  if (!access.ok) return fail(access.reason);
  const checks = [permission].flat().map((key) => requirePermission(access.ctx, key));
  if (!checks.some((check) => check.ok)) return fail("forbidden");

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("locations")
    .select("id")
    .eq("id", input.locationId)
    .eq("org_id", access.ctx.org.id)
    .maybeSingle();
  if (error) return fail("unavailable");
  if (!data) return fail("forbidden");
  return ok({
    orgId: access.ctx.org.id,
    orgSlug: access.ctx.org.slug,
    locationId: data.id,
    supabase,
  });
}
