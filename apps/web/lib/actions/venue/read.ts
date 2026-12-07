import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { createAdminClient } from "../../supabase/admin";
import { areasTag } from "./keys";

export type Area = { id: string; name: string; sortOrder: number; isActive: boolean };

/**
 * A location's areas in order. Cached for everyone who may see them, so call it only after
 * `venueAccess` has passed: it reads with the service role, pinned to the verified org and location.
 */
export async function loadAreas(orgId: string, locationId: string): Promise<Area[]> {
  "use cache";
  cacheTag(areasTag(locationId));
  cacheLife("minutes");
  const { data, error } = await createAdminClient()
    .from("areas")
    .select("id, name, sort_order, is_active")
    .eq("org_id", orgId)
    .eq("location_id", locationId)
    .order("sort_order", { ascending: true });
  if (error) throw new Error("areas_unavailable"); // thrown, so a failure is never cached
  return data.map((a) => ({
    id: a.id,
    name: a.name,
    sortOrder: a.sort_order,
    isActive: a.is_active,
  }));
}
