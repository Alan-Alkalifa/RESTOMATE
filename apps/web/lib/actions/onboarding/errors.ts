import { fail } from "../../auth/result";

/**
 * A database error from `onboarding_save_branding` or `onboarding_complete` as an action result: a
 * stable code and message keys, never the database's text.
 */
type DbError = { code?: unknown; message?: unknown } | null | undefined;

export function onboardingErrorResult(error: DbError): ReturnType<typeof fail> {
  const code = typeof error?.code === "string" ? error.code : "";
  const message = typeof error?.message === "string" ? error.message : "";

  // No SQLSTATE: the request never got an answer from the database (network, timeout, abort).
  if (code === "") return fail("unavailable");
  if (code === "28000" || message === "UNAUTHENTICATED") return fail("unauthenticated");

  switch (message) {
    case "FORBIDDEN":
      return fail("forbidden");
    case "LANGUAGE_INVALID":
      return fail("validation", { language: ["onboarding.language.invalid"] });
    case "LOCATION_NOT_FOUND":
      return fail("not_found", { form: ["onboarding.sample.location_not_found"] });
    case "ONBOARDING_STEP":
      return fail("conflict", { form: ["onboarding.step.not_ready"] });
    case "ONBOARDING_COMPLETE":
      return fail("conflict", { form: ["onboarding.completed"] });
    case "PACKAGE_UNAVAILABLE":
      return fail("validation", { packageKey: ["onboarding.package.unavailable"] });
    case "PACKAGE_NO_TRIAL":
      return fail("validation", { packageKey: ["onboarding.package.no_trial"] });
    case "SUBSCRIPTION_NOT_TRIAL":
      return fail("conflict", { form: ["onboarding.plan.not_trial"] });
    // The keys the other modules use for these limits.
    case "PLAN_LIMIT:locations":
      return fail("feature_unavailable", { form: ["org.plan_limit.locations"] });
    case "PLAN_LIMIT:staff":
      return fail("feature_unavailable", { form: ["org.plan_limit.staff"] });
    case "PLAN_LIMIT:tables": // active tables (M2-BE-18)
      return fail("feature_unavailable", { form: ["org.plan_limit.tables"] });
  }
  if (code === "23514" || code === "22001")
    return fail("validation", { form: ["onboarding.field.invalid"] });
  if (code === "57014") return fail("unavailable"); // statement timeout
  return fail("unknown");
}
