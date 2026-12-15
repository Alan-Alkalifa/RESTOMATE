import { fail } from "../../auth/result";

/**
 * A database error from the bill functions as an action result: a stable code and message keys,
 * never the database's text. The keys are for REYKI's en and id message files (listed in
 * docs/contracts/bills.md).
 */
type DbError = { code?: unknown; message?: unknown } | null | undefined;

export function billErrorResult(error: DbError): ReturnType<typeof fail> {
  const code = typeof error?.code === "string" ? error.code : "";
  const message = typeof error?.message === "string" ? error.message : "";

  // No SQLSTATE: the request never got an answer from the database (network, timeout, abort).
  if (code === "") return fail("unavailable");
  if (code === "28000" || message === "UNAUTHENTICATED") return fail("unauthenticated");

  switch (message) {
    case "FORBIDDEN":
      return fail("forbidden");
    case "STALE":
      return fail("conflict", { form: ["bill.stale"] });
    case "ORDER_LOCKED":
      return fail("conflict", { form: ["bill.order.billed"] });
    case "ORDER_CANCELLED":
      return fail("conflict", { form: ["bill.order.cancelled"] });
    case "ORDER_EMPTY":
      return fail("conflict", { form: ["bill.order.empty"] });
    case "ORDER_NOT_SENT":
      return fail("conflict", { form: ["bill.order.not_sent"] });
    case "BILL_CANCELLED":
      return fail("conflict", { form: ["bill.cancelled"] });
    case "ORDER_NOT_FOUND":
      return fail("not_found", { form: ["bill.order.not_found"] });
    case "BILL_NOT_FOUND":
      return fail("not_found", { form: ["bill.not_found"] });
    case "LOCATION_NOT_FOUND":
      return fail("not_found", { form: ["bill.location.not_found"] });
  }
  if (code === "57014") return fail("unavailable"); // statement timeout
  return fail("unknown");
}
