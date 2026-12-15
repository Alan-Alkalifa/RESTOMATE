import { z } from "zod";
import { UUID } from "../../auth/keys";

/*
 * The Zod schemas of the bill actions, shared by the screens and the server (no server-only import,
 * no secret). Messages are stable keys, never text.
 */

/** Orders on one bill. */
export const BILL_MAX_ORDERS = 50;
export const CANCEL_REASON_MAX = 500;

const id = (key: string) => z.string({ error: key }).regex(UUID, { error: key });
const version = z.coerce
  .number({ error: "bill.version.invalid" })
  .int({ error: "bill.version.invalid" })
  .positive({ error: "bill.version.invalid" });

export const createBillSchema = z.strictObject({
  orgId: id("bill.org.invalid"),
  locationId: id("bill.location.invalid"),
  /** The orders to bill, each with the version the screen is showing. */
  orders: z
    .array(z.strictObject({ id: id("bill.orders.invalid"), version }), {
      error: "bill.orders.invalid",
    })
    .min(1, { error: "bill.orders.invalid" })
    .max(BILL_MAX_ORDERS, { error: "bill.orders.invalid" })
    .refine((orders) => new Set(orders.map((o) => o.id)).size === orders.length, {
      error: "bill.orders.invalid",
    }),
});

export const cancelBillSchema = z.strictObject({
  orgId: id("bill.org.invalid"),
  billId: id("bill.invalid"),
  version,
  reason: z
    .string({ error: "bill.reason.invalid" })
    .trim()
    .max(CANCEL_REASON_MAX, { error: "bill.reason.invalid" })
    .optional(),
});

export const getBillSchema = z
  .strictObject({
    orgId: id("bill.org.invalid"),
    billId: id("bill.invalid").optional(),
    /** The open bill this order is on. */
    orderId: id("bill.orders.invalid").optional(),
  })
  .refine((v) => (v.billId === undefined) !== (v.orderId === undefined), {
    error: "bill.invalid",
  });

/** Zod issues as `fieldErrors`, by the first part of the path. */
export function fieldErrorsOf(error: z.ZodError): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? "form");
    const key = issue.message.startsWith("bill.") ? issue.message : "bill.invalid";
    const list = (out[field] ??= []);
    if (!list.includes(key)) list.push(key);
  }
  return out;
}
