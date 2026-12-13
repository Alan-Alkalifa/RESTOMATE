import { fail } from "../../auth/result";

/** A database error from a floor plan function as a stable code and message keys. */
type DbError = { code?: unknown; message?: unknown } | null | undefined;

export function venueErrorResult(error: DbError): ReturnType<typeof fail> {
  const code = typeof error?.code === "string" ? error.code : "";
  const message = typeof error?.message === "string" ? error.message : "";

  // No SQLSTATE: the request never got an answer from the database.
  if (code === "" || code === "57014") return fail("unavailable");
  if (code === "28000") return fail("unauthenticated");

  switch (message) {
    case "FORBIDDEN":
      return fail("forbidden");
    case "NAME_INVALID":
      return fail("validation", { name: ["venue.area.name.required"] });
    case "AREA_LIMIT":
      return fail("conflict", { form: ["venue.area.limit"] });
    case "ORDER_INVALID":
      // The list on screen is out of date: reload and try again.
      return fail("conflict", { form: ["venue.area.order.stale"] });
    case "AREA_INVALID":
      return fail("validation", { areaId: ["venue.area.invalid"] });
    case "LABEL_INVALID":
      return fail("validation", { label: ["venue.table.label.required"] });
    case "CAPACITY_INVALID":
      return fail("validation", { capacity: ["venue.table.capacity.invalid"] });
    case "POSITION_INVALID":
      return fail("validation", { positions: ["venue.table.position.invalid"] });
    case "TABLE_INVALID":
      // A table moved or the plan on screen is out of date: reload and try again.
      return fail("conflict", { form: ["venue.table.position.stale"] });
    case "STATION_NAME_INVALID":
      return fail("validation", { name: ["venue.station.name.required"] });
    case "STATION_LIMIT":
      return fail("conflict", { form: ["venue.station.limit"] });
    case "STATION_ORDER_INVALID":
      return fail("conflict", { form: ["venue.station.order.stale"] });
    case "STATION_DEFAULT":
      return fail("conflict", { form: ["venue.station.default_required"] });
    case "STATION_INACTIVE":
      return fail("conflict", { form: ["venue.station.inactive"] });
    case "STATION_INVALID":
      return fail("validation", { stationId: ["venue.station.invalid"] });
    case "CATEGORY_INVALID":
      return fail("validation", { categoryId: ["venue.category.invalid"] });
    case "PLAN_LIMIT:tables":
      return fail("feature_unavailable", { form: ["venue.table.limit"] });
  }
  if (code === "23505" && message.includes("tables_location_label_key")) {
    return fail("conflict", { label: ["venue.table.label.taken"] });
  }
  if (code === "23505" && message.includes("areas_location_name_key")) {
    return fail("conflict", { name: ["venue.area.name.taken"] });
  }
  if (code === "23505" && message.includes("kitchen_stations_location_name_key")) {
    return fail("conflict", { name: ["venue.station.name.taken"] });
  }
  return fail("unknown");
}
