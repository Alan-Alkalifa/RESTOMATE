"use server";

import { updateTag } from "next/cache";
import { type ActionResult, fail, ok } from "../../auth";
import { readInput } from "../organization/schemas";
import { venueAccess } from "./access";
import { venueErrorResult } from "./errors";
import { areasTag } from "./keys";
import { type Area, loadAreas } from "./read";
import {
  createAreaSchema,
  fieldErrorsOf,
  listAreasSchema,
  renameAreaSchema,
  reorderAreasSchema,
  setAreaActiveSchema,
} from "./schemas";

/*
 * Floor plan (M2-BE-02). Each action: parse with the shared schema, `venueAccess` (permission and
 * location), then one database function that runs as the caller and checks again.
 */

/** Every area of a location in order, inactive ones too. Needs `tables.view`. */
export async function listAreas(input: unknown): Promise<ActionResult<{ areas: Area[] }>> {
  const parsed = listAreasSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const access = await venueAccess(parsed.data, "tables.view");
  if (!access.ok) return access;
  try {
    return ok({ areas: await loadAreas(access.data.orgId, access.data.locationId) });
  } catch {
    return fail("unavailable");
  }
}

/** Add an area at the end. Not idempotent. */
export async function createArea(input: unknown): Promise<ActionResult<{ areaId: string }>> {
  const parsed = createAreaSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const access = await venueAccess(parsed.data, "tables.manage");
  if (!access.ok) return access;

  const { data, error } = await access.data.supabase.rpc("create_area", {
    p_location_id: access.data.locationId,
    p_name: parsed.data.name,
  });
  if (error) return venueErrorResult(error);
  if (!data) return fail("unknown");
  updateTag(areasTag(access.data.locationId));
  return ok({ areaId: data });
}

export async function renameArea(input: unknown): Promise<ActionResult> {
  const parsed = renameAreaSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const access = await venueAccess(parsed.data, "tables.manage");
  if (!access.ok) return access;

  const { error } = await access.data.supabase.rpc("rename_area", {
    p_location_id: access.data.locationId,
    p_area_id: parsed.data.areaId,
    p_name: parsed.data.name,
  });
  if (error) return venueErrorResult(error);
  updateTag(areasTag(access.data.locationId));
  return ok();
}

/** Save the whole order: every area ID of the location, each once. Send a plain object. */
export async function reorderAreas(input: unknown): Promise<ActionResult> {
  const parsed = reorderAreasSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const access = await venueAccess(parsed.data, "tables.manage");
  if (!access.ok) return access;

  const { error } = await access.data.supabase.rpc("reorder_areas", {
    p_location_id: access.data.locationId,
    p_area_ids: parsed.data.areaIds,
  });
  if (error) return venueErrorResult(error);
  updateTag(areasTag(access.data.locationId));
  return ok();
}

/** Deactivate or reactivate. Areas are never deleted. */
export async function setAreaActive(input: unknown): Promise<ActionResult> {
  const parsed = setAreaActiveSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const access = await venueAccess(parsed.data, "tables.manage");
  if (!access.ok) return access;

  const { error } = await access.data.supabase.rpc("set_area_active", {
    p_location_id: access.data.locationId,
    p_area_id: parsed.data.areaId,
    p_active: parsed.data.active,
  });
  if (error) return venueErrorResult(error);
  updateTag(areasTag(access.data.locationId));
  return ok();
}
