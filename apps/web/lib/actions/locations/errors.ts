import { fail } from "../../auth/result";

/**
 * A database error from `save_first_location` or `create_location` as an action result: a stable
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
  }
  if (code === "22023" && message === "invalid timezone") {
    return fail("validation", { timezone: ["location.timezone.invalid"] });
  }
  if (code === "23514" || code === "22001")
    return fail("validation", { form: ["location.field.invalid"] });
  if (code === "57014") return fail("unavailable"); // statement timeout
  return fail("unknown");
}
