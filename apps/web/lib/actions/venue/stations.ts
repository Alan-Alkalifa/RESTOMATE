"use server";

import { updateTag } from "next/cache";
import { type ActionResult, fail, ok } from "../../auth";
import { readInput } from "../organization/schemas";
import { venueAccess } from "./access";
import { venueErrorResult } from "./errors";
import { stationsTag } from "./keys";
import { type Station, loadStations } from "./read";
import {
  createStationSchema,
  fieldErrorsOf,
  listCategoryStationsSchema,
  listStationsSchema,
  renameStationSchema,
  reorderStationsSchema,
  setCategoryStationSchema,
  setDefaultStationSchema,
  setStationActiveSchema,
} from "./schemas";

/*
 * Kitchen stations and category routing (M2-BE-05). Each action: parse with the shared schema, `venueAccess`, then one
 * database function that runs as the caller and checks again.
 */

const SET_UP = ["menu.manage", "settings.manage"] as const;
const SEE = ["kitchen.view", ...SET_UP] as const;

/** Every station of a location in order, inactive ones too. */
export async function listStations(input: unknown): Promise<ActionResult<{ stations: Station[] }>> {
  const parsed = listStationsSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const access = await venueAccess(parsed.data, SEE);
  if (!access.ok) return access;
  try {
    return ok({ stations: await loadStations(access.data.orgId, access.data.locationId) });
  } catch {
    return fail("unavailable");
  }
}

/** Add a station at the end. A location's first one is its default. Not idempotent. */
export async function createStation(input: unknown): Promise<ActionResult<{ stationId: string }>> {
  const parsed = createStationSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const access = await venueAccess(parsed.data, SET_UP);
  if (!access.ok) return access;

  const { data, error } = await access.data.supabase.rpc("create_station", {
    p_location_id: access.data.locationId,
    p_name: parsed.data.name,
  });
  if (error) return venueErrorResult(error);
  if (!data) return fail("unknown");
  updateTag(stationsTag(access.data.locationId));
  return ok({ stationId: data });
}

export async function renameStation(input: unknown): Promise<ActionResult> {
  const parsed = renameStationSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const access = await venueAccess(parsed.data, SET_UP);
  if (!access.ok) return access;

  const { error } = await access.data.supabase.rpc("rename_station", {
    p_location_id: access.data.locationId,
    p_station_id: parsed.data.stationId,
    p_name: parsed.data.name,
  });
  if (error) return venueErrorResult(error);
  updateTag(stationsTag(access.data.locationId));
  return ok();
}

/** Save the whole order: every station ID of the location, each once. Send a plain object. */
export async function reorderStations(input: unknown): Promise<ActionResult> {
  const parsed = reorderStationsSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const access = await venueAccess(parsed.data, SET_UP);
  if (!access.ok) return access;

  const { error } = await access.data.supabase.rpc("reorder_stations", {
    p_location_id: access.data.locationId,
    p_station_ids: parsed.data.stationIds,
  });
  if (error) return venueErrorResult(error);
  updateTag(stationsTag(access.data.locationId));
  return ok();
}

export async function setDefaultStation(input: unknown): Promise<ActionResult> {
  const parsed = setDefaultStationSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const access = await venueAccess(parsed.data, SET_UP);
  if (!access.ok) return access;

  const { error } = await access.data.supabase.rpc("set_default_station", {
    p_location_id: access.data.locationId,
    p_station_id: parsed.data.stationId,
  });
  if (error) return venueErrorResult(error);
  updateTag(stationsTag(access.data.locationId));
  return ok();
}

/** Deactivate or reactivate. The default can't be deactivated: choose another one first. */
export async function setStationActive(input: unknown): Promise<ActionResult> {
  const parsed = setStationActiveSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const access = await venueAccess(parsed.data, SET_UP);
  if (!access.ok) return access;

  const { error } = await access.data.supabase.rpc("set_station_active", {
    p_location_id: access.data.locationId,
    p_station_id: parsed.data.stationId,
    p_active: parsed.data.active,
  });
  if (error) return venueErrorResult(error);
  updateTag(stationsTag(access.data.locationId));
  return ok();
}

export type CategoryStation = {
  categoryId: string;
  /** Where the category goes: its route, else the default. `null`: unassigned, no station yet. */
  stationId: string | null;
  /** The route that was set. It stays when its station is deactivated. */
  routedStationId: string | null;
};

/** Every menu category of the organization and its station at this location. Not cached. */
export async function listCategoryStations(
  input: unknown,
): Promise<ActionResult<{ categories: CategoryStation[] }>> {
  const parsed = listCategoryStationsSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const access = await venueAccess(parsed.data, SEE);
  if (!access.ok) return access;

  const { data, error } = await access.data.supabase.rpc("category_stations", {
    p_location_id: access.data.locationId,
  });
  if (error) return venueErrorResult(error);
  return ok({
    categories: (data ?? []).map((row) => ({
      categoryId: row.category_id,
      stationId: row.station_id,
      routedStationId: row.routed_station_id,
    })),
  });
}

/** Route a category to a station here, or clear the route with a `null` station. */
export async function setCategoryStation(input: unknown): Promise<ActionResult> {
  const parsed = setCategoryStationSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const access = await venueAccess(parsed.data, SET_UP);
  if (!access.ok) return access;

  const { error } = await access.data.supabase.rpc("set_category_station", {
    p_location_id: access.data.locationId,
    p_category_id: parsed.data.categoryId,
    // The generated type has no null argument; the function takes it to clear the route.
    p_station_id: parsed.data.stationId as string,
  });
  if (error) return venueErrorResult(error);
  updateTag(stationsTag(access.data.locationId));
  return ok();
}
