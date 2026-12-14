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

export const STATION_NAME_MAX = 40;
export const STATIONS_PER_LOCATION = 20;

const stationName = z
  .string({ error: "venue.station.name.required" })
  .trim()
  .min(1, { error: "venue.station.name.required" })
  .max(STATION_NAME_MAX, { error: "venue.station.name.too_long" });

export const listStationsSchema = z.object(venue);
export const createStationSchema = z.object({ ...venue, name: stationName });
export const renameStationSchema = z.object({
  ...venue,
  stationId: id("venue.station.invalid"),
  name: stationName,
});
export const reorderStationsSchema = z.object({
  ...venue,
  stationIds: z
    .array(id("venue.station.invalid"), { error: "venue.station.order.invalid" })
    .min(1, { error: "venue.station.order.invalid" })
    .max(STATIONS_PER_LOCATION, { error: "venue.station.order.invalid" }),
});
export const setDefaultStationSchema = z.object({
  ...venue,
  stationId: id("venue.station.invalid"),
});
export const setStationActiveSchema = z.object({
  ...venue,
  stationId: id("venue.station.invalid"),
  active: z.preprocess(
    (v) => (v === "true" ? true : v === "false" ? false : v),
    z.boolean({ error: "venue.field.invalid" }),
  ),
});

export const listCategoryStationsSchema = z.object(venue);
export const setCategoryStationSchema = z.object({
  ...venue,
  categoryId: id("venue.category.invalid"),
  // Empty or null: no route, the category follows the default station.
  stationId: z.preprocess((v) => (v === "" ? null : v), id("venue.station.invalid").nullable()),
});

export const TABLE_LABEL_MAX = 20;
export const CAPACITY_MAX = 50;
export const GRID_MAX = 1000;
export const TABLE_SHAPES = ["square", "round", "rect"] as const;
export const POSITIONS_PER_SAVE = 500;

const int = (key: string, min: number, max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() !== "" ? Number(v) : v),
    z.number({ error: key }).int({ error: key }).min(min, { error: key }).max(max, { error: key }),
  );

const position = {
  x: int("venue.table.position.invalid", 0, GRID_MAX),
  y: int("venue.table.position.invalid", 0, GRID_MAX),
  shape: z.enum(TABLE_SHAPES, { error: "venue.table.position.invalid" }),
  rotation: z.preprocess(
    (v) => (typeof v === "string" && v.trim() !== "" ? Number(v) : v),
    z.union([z.literal(0), z.literal(90)], { error: "venue.table.position.invalid" }),
  ),
};

const tableFields = {
  areaId: id("venue.area.invalid"),
  label: z
    .string({ error: "venue.table.label.required" })
    .trim()
    .min(1, { error: "venue.table.label.required" })
    .max(TABLE_LABEL_MAX, { error: "venue.table.label.too_long" }),
  capacity: int("venue.table.capacity.invalid", 1, CAPACITY_MAX),
};

export const listTablesSchema = z.object(venue);
export const listTableQrSchema = z.object(venue);
export const rotateTableQrSchema = z.object({ ...venue, tableId: id("venue.table.invalid") });
export const createTableSchema = z.object({
  ...venue,
  ...tableFields,
  x: position.x.default(0),
  y: position.y.default(0),
  shape: position.shape.default("square"),
  rotation: position.rotation.default(0),
});
export const updateTableSchema = z.object({
  ...venue,
  tableId: id("venue.table.invalid"),
  ...tableFields,
});
export const saveTablePositionsSchema = z.object({
  ...venue,
  areaId: id("venue.area.invalid"),
  positions: z
    .array(z.object({ tableId: id("venue.table.invalid"), ...position }), {
      error: "venue.table.position.invalid",
    })
    .min(1, { error: "venue.table.position.invalid" })
    .max(POSITIONS_PER_SAVE, { error: "venue.table.position.invalid" }),
});
export const setTableActiveSchema = z.object({
  ...venue,
  tableId: id("venue.table.invalid"),
  active: z.preprocess(
    (v) => (v === "true" ? true : v === "false" ? false : v),
    z.boolean({ error: "venue.field.invalid" }),
  ),
});

export type CreateTableInput = z.input<typeof createTableSchema>;
export type UpdateTableInput = z.input<typeof updateTableSchema>;
export type SaveTablePositionsInput = z.input<typeof saveTablePositionsSchema>;
export type SetTableActiveInput = z.input<typeof setTableActiveSchema>;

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
