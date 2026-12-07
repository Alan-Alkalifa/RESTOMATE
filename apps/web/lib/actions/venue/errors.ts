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
  }
  if (code === "23505" && message.includes("areas_location_name_key")) {
    return fail("conflict", { name: ["venue.area.name.taken"] });
  }
  return fail("unknown");
}
