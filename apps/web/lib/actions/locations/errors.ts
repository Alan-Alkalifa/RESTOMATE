import { fail } from "../../auth/result";

/**
 * A database error from a location function as an action result: a stable
 * code and message keys, never the database's text.
 */
type DbError = { code?: unknown; message?: unknown } | null | undefined;

export function locationErrorResult(error: DbError): ReturnType<typeof fail> {
  const code = typeof error?.code === "string" ? error.code : "";
  const message = typeof error?.message === "string" ? error.message : "";

  // No SQLSTATE: the request never got an answer from the database (network, timeout, abort).
  if (code === "") return fail("unavailable");
  if (code === "28000" || message === "UNAUTHENTICATED") return fail("unauthenticated");

  switch (message) {
    case "FORBIDDEN":
      return fail("forbidden");
    case "NAME_INVALID":
      return fail("validation", { name: ["location.name.invalid"] });
    case "PLAN_LIMIT:locations":
      // The same key createOrganization uses for this limit.
      return fail("feature_unavailable", { form: ["org.plan_limit.locations"] });
    case "LAST_LOCATION":
      return fail("conflict", { form: ["location.last_active"] });
    case "CURRENCY_UNSUPPORTED":
      return fail("validation", { currency: ["location.currency.unsupported"] });
    case "REASON_INVALID":
      return fail("validation", { reason: ["location.reason.required"] });
  }
  // The only unique rule a client can break: an active location's name.
  if (code === "23505" && message.includes("locations_active_name_key")) {
    return fail("conflict", { name: ["location.name.taken"] });
  }
  if (code === "22023" && message === "invalid timezone") {
    return fail("validation", { timezone: ["location.timezone.invalid"] });
  }
  if (code === "23514" || code === "22001")
    return fail("validation", { form: ["location.field.invalid"] });
  if (code === "57014") return fail("unavailable"); // statement timeout
  return fail("unknown");
}
