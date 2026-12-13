"use server";

import { updateTag } from "next/cache";
import { type ActionResult, fail, ok } from "../../auth";
import { readInput } from "../organization/schemas";
import { venueAccess } from "./access";
import { venueErrorResult } from "./errors";
import { areasTag, tablesTag } from "./keys";
import { tableQrUrl } from "./qr";
import { type Area, type FloorTable, loadAreas, loadTableTokens, loadTables } from "./read";
import {
  createAreaSchema,
  createTableSchema,
  fieldErrorsOf,
  listAreasSchema,
  listTableQrSchema,
  listTablesSchema,
  renameAreaSchema,
  reorderAreasSchema,
  rotateTableQrSchema,
  saveTablePositionsSchema,
  setAreaActiveSchema,
  setTableActiveSchema,
  updateTableSchema,
} from "./schemas";

/*
 * Floor plan (M2-BE-02 to M2-BE-04). Each action: parse with the shared schema, `venueAccess` (permission and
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

/** Every table of a location, inactive ones too. Needs `tables.view`. */
export async function listTables(input: unknown): Promise<ActionResult<{ tables: FloorTable[] }>> {
  const parsed = listTablesSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const access = await venueAccess(parsed.data, "tables.view");
  if (!access.ok) return access;
  try {
    return ok({ tables: await loadTables(access.data.orgId, access.data.locationId) });
  } catch {
    return fail("unavailable");
  }
}

/** Add a table to an area. Not idempotent. */
export async function createTable(input: unknown): Promise<ActionResult<{ tableId: string }>> {
  const parsed = createTableSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const v = parsed.data;
  const access = await venueAccess(v, "tables.manage");
  if (!access.ok) return access;

  const { data, error } = await access.data.supabase.rpc("create_table", {
    p_location_id: access.data.locationId,
    p_area_id: v.areaId,
    p_label: v.label,
    p_capacity: v.capacity,
    p_x: v.x,
    p_y: v.y,
    p_shape: v.shape,
    p_rotation: v.rotation,
  });
  if (error) return venueErrorResult(error);
  if (!data) return fail("unknown");
  updateTag(tablesTag(access.data.locationId));
  return ok({ tableId: data });
}

/** Change a table's area, label and capacity. */
export async function updateTable(input: unknown): Promise<ActionResult> {
  const parsed = updateTableSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const v = parsed.data;
  const access = await venueAccess(v, "tables.manage");
  if (!access.ok) return access;

  const { error } = await access.data.supabase.rpc("update_table", {
    p_location_id: access.data.locationId,
    p_table_id: v.tableId,
    p_area_id: v.areaId,
    p_label: v.label,
    p_capacity: v.capacity,
  });
  if (error) return venueErrorResult(error);
  updateTag(tablesTag(access.data.locationId));
  return ok();
}

/** Save positions for tables of one area, all or nothing. Send a plain object. */
export async function saveTablePositions(input: unknown): Promise<ActionResult> {
  const parsed = saveTablePositionsSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const v = parsed.data;
  const access = await venueAccess(v, "tables.manage");
  if (!access.ok) return access;

  const { error } = await access.data.supabase.rpc("save_table_positions", {
    p_location_id: access.data.locationId,
    p_area_id: v.areaId,
    p_positions: v.positions.map(({ tableId, ...rest }) => ({ id: tableId, ...rest })),
  });
  if (error) return venueErrorResult(error);
  updateTag(tablesTag(access.data.locationId));
  return ok();
}

/** Deactivate or reactivate. Reactivating needs a free plan slot. */
export async function setTableActive(input: unknown): Promise<ActionResult> {
  const parsed = setTableActiveSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const v = parsed.data;
  const access = await venueAccess(v, "tables.manage");
  if (!access.ok) return access;

  const { error } = await access.data.supabase.rpc("set_table_active", {
    p_location_id: access.data.locationId,
    p_table_id: v.tableId,
    p_active: v.active,
  });
  if (error) return venueErrorResult(error);
  updateTag(tablesTag(access.data.locationId));
  return ok();
}

export type TableQrCode = { tableId: string; areaId: string; label: string; url: string };

/** What to print: every active table of a location with its code's URL. Needs `tables.manage`. */
export async function listTableQrCodes(
  input: unknown,
): Promise<ActionResult<{ codes: TableQrCode[] }>> {
  const parsed = listTableQrSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const access = await venueAccess(parsed.data, "tables.manage");
  if (!access.ok) return access;
  const { orgId, orgSlug, locationId } = access.data;
  try {
    const tables = await loadTableTokens(orgId, locationId);
    return ok({
      codes: tables.map(({ id, areaId, label, token }) => ({
        tableId: id,
        areaId,
        label,
        url: tableQrUrl(orgSlug, token),
      })),
    });
  } catch {
    return fail("unavailable");
  }
}

/** Give a table a new code. The printed one stops working at once. */
export async function rotateTableQr(input: unknown): Promise<ActionResult> {
  const parsed = rotateTableQrSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const access = await venueAccess(parsed.data, "tables.manage");
  if (!access.ok) return access;

  const { error } = await access.data.supabase.rpc("rotate_table_qr", {
    p_location_id: access.data.locationId,
    p_table_id: parsed.data.tableId,
  });
  if (error) return venueErrorResult(error);
  updateTag(tablesTag(access.data.locationId));
  return ok();
}
