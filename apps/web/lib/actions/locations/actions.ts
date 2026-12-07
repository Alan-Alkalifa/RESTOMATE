"use server";

import { updateTag } from "next/cache";
import { type ActionResult, fail, getOrgContext, ok, requirePermission } from "../../auth";
import { createClient } from "../../supabase/server";
import { readInput } from "../organization/schemas";
import { locationErrorResult } from "./errors";
import { locationsTag } from "./keys";
import {
  fieldErrorsOf,
  listManagedLocationsSchema,
  locationSchema,
  setLocationActiveSchema,
  updateLocationSchema,
} from "./schemas";

/*
 * Locations (M1-BE-13, M2-BE-01). Each action: parse with the shared schema, find the caller's membership
 * (`getOrgContext`), `requirePermission("locations.manage")`, then one database function that runs
 * as the caller and checks again, enforces the plan limit and writes the audit row. `input` is a
 * `FormData` or a plain object; with `useActionState`, wrap it:
 * `(_prev, formData) => saveFirstLocation(formData)`. Nothing is logged or sent to analytics.
 */

async function manager(v: { orgId?: string; orgSlug?: string }) {
  const access = await getOrgContext(
    v.orgId !== undefined ? { orgId: v.orgId } : { slug: v.orgSlug! },
  );
  if (!access.ok) return fail(access.reason);
  const denied = requirePermission(access.ctx, "locations.manage");
  if (!denied.ok) return denied;
  return ok({ orgId: access.ctx.org.id });
}

async function write(
  fn: "save_first_location" | "create_location",
  input: unknown,
): Promise<ActionResult<{ locationId: string }>> {
  const parsed = locationSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const v = parsed.data;

  const access = await manager(v);
  if (!access.ok) return access;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, {
    p_org_id: access.data.orgId, // the verified org, never the caller's value
    p_name: v.name,
    // Left out, these take the database default (null).
    p_address: v.address,
    p_timezone: v.timezone,
    p_currency: v.currency,
    p_tax_bps: v.taxBps,
    p_service_charge_bps: v.serviceChargeBps,
    p_tax_on_service: v.taxOnService,
    p_tax_inclusive: v.taxInclusive,
  });
  if (error) return locationErrorResult(error);
  if (!data) return fail("unknown");
  updateTag(locationsTag(access.data.orgId));
  return ok({ locationId: data });
}

/**
 * Onboarding step 3: save the organization's first location (the one `createOrganization` made),
 * or create it if there is none. It replaces every field with what is sent (a blank address clears
 * it; a blank timezone or currency keeps the stored one). Running it again is safe, and it never
 * adds a second location, so it never meets the plan limit.
 */
export async function saveFirstLocation(
  input: unknown,
): Promise<ActionResult<{ locationId: string }>> {
  return write("save_first_location", input);
}

/**
 * Add another location. Past the package's `max_locations` the answer is `feature_unavailable`.
 * Not idempotent: each success is a new location.
 */
export async function createLocation(
  input: unknown,
): Promise<ActionResult<{ locationId: string }>> {
  return write("create_location", input);
}

/** Edit a location. Replaces every field, as `saveFirstLocation` does: send the whole form. */
export async function updateLocation(
  input: unknown,
): Promise<ActionResult<{ locationId: string }>> {
  const parsed = updateLocationSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const v = parsed.data;

  const access = await manager(v);
  if (!access.ok) return access;

  const supabase = await createClient();
  const { error } = await supabase.rpc("update_location", {
    p_org_id: access.data.orgId,
    p_location_id: v.locationId,
    p_name: v.name,
    p_address: v.address,
    p_timezone: v.timezone,
    p_currency: v.currency,
    p_tax_bps: v.taxBps,
    p_service_charge_bps: v.serviceChargeBps,
    p_tax_on_service: v.taxOnService,
    p_tax_inclusive: v.taxInclusive,
  });
  if (error) return locationErrorResult(error);
  updateTag(locationsTag(access.data.orgId));
  return ok({ locationId: v.locationId });
}

/** Deactivate (with a reason) or reactivate a location. Locations are never deleted. */
export async function setLocationActive(
  input: unknown,
): Promise<ActionResult<{ locationId: string; active: boolean }>> {
  const parsed = setLocationActiveSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const v = parsed.data;

  const access = await manager(v);
  if (!access.ok) return access;

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_location_active", {
    p_org_id: access.data.orgId,
    p_location_id: v.locationId,
    p_active: v.active,
    p_reason: v.active ? undefined : v.reason,
  });
  if (error) return locationErrorResult(error);
  updateTag(locationsTag(access.data.orgId));
  return ok({ locationId: v.locationId, active: v.active });
}

export type ManagedLocation = {
  id: string;
  name: string;
  address: string | null;
  timezone: string;
  currency: string;
  taxBps: number;
  serviceChargeBps: number;
  taxOnService: boolean;
  taxInclusive: boolean;
  isActive: boolean;
};

/** Every location with its settings, inactive ones too, for the management screen. */
export async function listManagedLocations(
  input: unknown,
): Promise<ActionResult<{ locations: ManagedLocation[] }>> {
  const parsed = listManagedLocationsSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));

  const access = await manager(parsed.data);
  if (!access.ok) return access;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("locations")
    .select(
      "id, name, address, timezone, currency, tax_bps, service_charge_bps, tax_on_service, tax_inclusive, is_active",
    )
    .eq("org_id", access.data.orgId)
    .order("is_active", { ascending: false })
    .order("name", { ascending: true })
    .limit(500);
  if (error) return fail("unavailable");
  return ok({
    locations: (data ?? []).map((l) => ({
      id: l.id,
      name: l.name,
      address: l.address,
      timezone: l.timezone,
      currency: l.currency,
      taxBps: l.tax_bps,
      serviceChargeBps: l.service_charge_bps,
      taxOnService: l.tax_on_service,
      taxInclusive: l.tax_inclusive,
      isActive: l.is_active,
    })),
  });
}
