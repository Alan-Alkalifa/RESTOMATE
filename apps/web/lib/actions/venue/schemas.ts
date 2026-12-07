import { z } from "zod";
import { UUID } from "../../auth/keys";

/**
 * Floor plan schemas (M2-BE-02), shared by forms and Server Actions (no server-only import).
 * The rules are the database's own. Messages are stable keys, never text.
 */

export const AREA_NAME_MAX = 60;
export const AREAS_PER_LOCATION = 50;

const id = (key: string) => z.string({ error: key }).regex(UUID, { error: key });

const venue = {
  orgId: id("venue.org.invalid"),
  locationId: id("venue.location.invalid"),
};

const areaName = z
  .string({ error: "venue.area.name.required" })
  .trim()
  .min(1, { error: "venue.area.name.required" })
  .max(AREA_NAME_MAX, { error: "venue.area.name.too_long" });

export const listAreasSchema = z.object(venue);
export const createAreaSchema = z.object({ ...venue, name: areaName });
export const renameAreaSchema = z.object({
  ...venue,
  areaId: id("venue.area.invalid"),
  name: areaName,
});
export const reorderAreasSchema = z.object({
  ...venue,
  areaIds: z
    .array(id("venue.area.invalid"), { error: "venue.area.order.invalid" })
    .min(1, { error: "venue.area.order.invalid" })
    .max(AREAS_PER_LOCATION, { error: "venue.area.order.invalid" }),
});
export const setAreaActiveSchema = z.object({
  ...venue,
  areaId: id("venue.area.invalid"),
  active: z.preprocess(
    (v) => (v === "true" ? true : v === "false" ? false : v),
    z.boolean({ error: "venue.field.invalid" }),
  ),
});

export type CreateAreaInput = z.input<typeof createAreaSchema>;
export type RenameAreaInput = z.input<typeof renameAreaSchema>;
export type ReorderAreasInput = z.input<typeof reorderAreasSchema>;
export type SetAreaActiveInput = z.input<typeof setAreaActiveSchema>;

/** Field name -> message keys. An unexpected Zod message becomes a generic key: no text, no value. */
export function fieldErrorsOf(error: z.ZodError): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? "form");
    const key = issue.message.startsWith("venue.") ? issue.message : "venue.field.invalid";
    const list = (out[field] ??= []);
    if (!list.includes(key)) list.push(key);
  }
  return out;
}
