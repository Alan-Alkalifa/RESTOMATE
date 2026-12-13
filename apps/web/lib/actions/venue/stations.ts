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
  listStationsSchema,
  renameStationSchema,
  reorderStationsSchema,
  setDefaultStationSchema,
  setStationActiveSchema,
} from "./schemas";

/*
 * Kitchen stations (M2-BE-05). Each action: parse with the shared schema, `venueAccess`, then one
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
