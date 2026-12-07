"use server";

import { type ActionResult, fail, getOrgContext, ok, requirePermission } from "../../auth";
import { createClient } from "../../supabase/server";
import { readInput } from "../organization/schemas";
import { locationErrorResult } from "./errors";
import { fieldErrorsOf, locationSchema } from "./schemas";

/*
 * Locations (M1-BE-13). Each action: parse with the shared schema, find the caller's membership
 * (`getOrgContext`), `requirePermission("locations.manage")`, then one database function that runs
 * as the caller and checks again, enforces the plan limit and writes the audit row. `input` is a
 * `FormData` or a plain object; with `useActionState`, wrap it:
 * `(_prev, formData) => saveFirstLocation(formData)`. Nothing is logged or sent to analytics.
 */

async function write(
  fn: "save_first_location" | "create_location",
  input: unknown,
): Promise<ActionResult<{ locationId: string }>> {
  const parsed = locationSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const v = parsed.data;

  const access = await getOrgContext(
    v.orgId !== undefined ? { orgId: v.orgId } : { slug: v.orgSlug! },
  );
  if (!access.ok) return fail(access.reason);
  const denied = requirePermission(access.ctx, "locations.manage");
  if (!denied.ok) return denied;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, {
    p_org_id: access.ctx.org.id, // the verified org, never the caller's value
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
