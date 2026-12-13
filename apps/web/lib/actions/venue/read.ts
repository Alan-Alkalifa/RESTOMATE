import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { createAdminClient } from "../../supabase/admin";
import { areasTag, stationsTag, tablesTag } from "./keys";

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

export type FloorTable = {
  id: string;
  areaId: string;
  label: string;
  capacity: number;
  x: number;
  y: number;
  shape: string;
  rotation: number;
  isActive: boolean;
};

/** A location's tables by label. Same rule as `loadAreas`: only after `venueAccess`. */
export async function loadTables(orgId: string, locationId: string): Promise<FloorTable[]> {
  "use cache";
  cacheTag(tablesTag(locationId));
  cacheLife("minutes");
  const { data, error } = await createAdminClient()
    .from("tables")
    .select("id, area_id, label, capacity, pos_x, pos_y, shape, rotation, is_active") // never qr_token
    .eq("org_id", orgId)
    .eq("location_id", locationId)
    .order("label", { ascending: true });
  if (error) throw new Error("tables_unavailable");
  return data.map((t) => ({
    id: t.id,
    areaId: t.area_id,
    label: t.label,
    capacity: t.capacity,
    x: t.pos_x,
    y: t.pos_y,
    shape: t.shape,
    rotation: t.rotation,
    isActive: t.is_active,
  }));
}

/** The active tables of a location with their QR tokens. Never cached. Only after `venueAccess`. */
export async function loadTableTokens(orgId: string, locationId: string) {
  const { data, error } = await createAdminClient()
    .from("tables")
    .select("id, area_id, label, qr_token")
    .eq("org_id", orgId)
    .eq("location_id", locationId)
    .eq("is_active", true)
    .order("label", { ascending: true });
  if (error) throw new Error("tables_unavailable");
  return data.map((t) => ({ id: t.id, areaId: t.area_id, label: t.label, token: t.qr_token }));
}

export type Station = {
  id: string;
  name: string;
  sortOrder: number;
  isDefault: boolean;
  isActive: boolean;
};

/** A location's kitchen stations in order. Same rule as `loadAreas`: only after `venueAccess`. */
export async function loadStations(orgId: string, locationId: string): Promise<Station[]> {
  "use cache";
  cacheTag(stationsTag(locationId));
  cacheLife("minutes");
  const { data, error } = await createAdminClient()
    .from("kitchen_stations")
    .select("id, name, sort_order, is_default, is_active")
    .eq("org_id", orgId)
    .eq("location_id", locationId)
    .order("sort_order", { ascending: true });
  if (error) throw new Error("stations_unavailable");
  return data.map((s) => ({
    id: s.id,
    name: s.name,
    sortOrder: s.sort_order,
    isDefault: s.is_default,
    isActive: s.is_active,
  }));
}
