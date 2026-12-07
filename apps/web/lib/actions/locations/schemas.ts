import { z } from "zod";
import { UUID } from "../../auth/keys";
import { ADDRESS_MAX, BPS_MAX, NAME_MAX, isValidTimezone } from "../organization/schemas";

/**
 * The Zod schema for saving or creating a location (M1-BE-13), shared by the form and the Server
 * Actions (no server-only import, no secret). The rules are the database's own. Messages are stable
 * keys, never text, and never echo what the user typed.
 */

const blankToUndefined = (v: unknown) =>
  v === null || (typeof v === "string" && v.trim() === "") ? undefined : v;

/** Basis points: 1100 is 11%. Blank means 0. */
const bps = z.preprocess(
  blankToUndefined,
  z.coerce
    .number({ error: "location.bps.invalid" })
    .int({ error: "location.bps.invalid" })
    .min(0, { error: "location.bps.invalid" })
    .max(BPS_MAX, { error: "location.bps.invalid" })
    .default(0),
);

/** A checkbox sends "on" (or nothing); a JSON caller sends a boolean. */
const checkbox = z.preprocess(
  (v) =>
    v === "on" || v === "true" ? true : v === "false" || v === undefined || v === "" ? false : v,
  z.boolean({ error: "location.field.invalid" }),
);

const id = (key: string) => z.string({ error: key }).regex(UUID, { error: key });

const orgRef = {
  // Which organization: exactly one of the two. Access comes from the signed-in membership.
  orgId: z
    .string({ error: "location.org.invalid" })
    .regex(UUID, { error: "location.org.invalid" })
    .optional(),
  orgSlug: z
    .string({ error: "location.org.invalid" })
    .trim()
    .min(1, { error: "location.org.invalid" })
    .max(64, { error: "location.org.invalid" })
    .optional(),
};

const oneOrg = (v: { orgId?: string; orgSlug?: string }) =>
  (v.orgId === undefined) !== (v.orgSlug === undefined);
const oneOrgError = { error: "location.org.invalid", path: ["orgId"] };

const fields = {
  name: z
    .string({ error: "location.name.required" })
    .trim()
    .min(1, { error: "location.name.required" })
    .max(NAME_MAX, { error: "location.name.too_long" }),
  address: z.preprocess(
    blankToUndefined,
    z
      .string({ error: "location.field.invalid" })
      .trim()
      .max(ADDRESS_MAX, { error: "location.address.too_long" })
      .optional(),
  ),
  /** Blank keeps the stored one (a new location takes the organization's). */
  timezone: z.preprocess(
    blankToUndefined,
    z
      .string({ error: "location.timezone.invalid" })
      .trim()
      .refine(isValidTimezone, { error: "location.timezone.invalid" })
      .optional(),
  ),
  /** As `timezone`. A three-letter code, upper-cased. */
  currency: z.preprocess(
    blankToUndefined,
    z
      .string({ error: "location.currency.invalid" })
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, { error: "location.currency.invalid" })
      .optional(),
  ),
  taxBps: bps,
  serviceChargeBps: bps,
  taxOnService: checkbox,
  taxInclusive: checkbox,
};

export const locationSchema = z.object({ ...orgRef, ...fields }).refine(oneOrg, oneOrgError);
export type LocationInput = z.input<typeof locationSchema>;

export const updateLocationSchema = z
  .object({ ...orgRef, locationId: id("location.id.invalid"), ...fields })
  .refine(oneOrg, oneOrgError);
export type UpdateLocationInput = z.input<typeof updateLocationSchema>;

export const REASON_MIN = 3;
export const REASON_MAX = 500;

export const setLocationActiveSchema = z
  .object({
    ...orgRef,
    locationId: id("location.id.invalid"),
    active: z.preprocess(
      (v) => (v === "true" ? true : v === "false" ? false : v),
      z.boolean({ error: "location.field.invalid" }),
    ),
    /** Needed to deactivate; ignored when reactivating. Kept in the audit log. */
    reason: z.preprocess(
      blankToUndefined,
      z
        .string({ error: "location.field.invalid" })
        .trim()
        .min(REASON_MIN, { error: "location.reason.too_short" })
        .max(REASON_MAX, { error: "location.reason.too_long" })
        .optional(),
    ),
  })
  .refine(oneOrg, oneOrgError)
  .refine((v) => v.active || v.reason !== undefined, {
    error: "location.reason.required",
    path: ["reason"],
  });
export type SetLocationActiveInput = z.input<typeof setLocationActiveSchema>;

export const listManagedLocationsSchema = z.object(orgRef).refine(oneOrg, oneOrgError);

/** Field name -> message keys. An unexpected Zod message becomes a generic key: no text, no value. */
export function fieldErrorsOf(error: z.ZodError): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? "form");
    const key = issue.message.startsWith("location.") ? issue.message : "location.field.invalid";
    const list = (out[field] ??= []);
    if (!list.includes(key)) list.push(key);
  }
  return out;
}
