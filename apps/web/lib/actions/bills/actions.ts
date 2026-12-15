"use server";

import {
  type ActionResult,
  type OrgContext,
  fail,
  getOrgContext,
  hasPermission,
  ok,
} from "../../auth";
import { createAdminClient } from "../../supabase/admin";
import { createClient } from "../../supabase/server";
import { billErrorResult } from "./errors";
import { buildBill } from "./input";
import { cancelBillSchema, createBillSchema, fieldErrorsOf, getBillSchema } from "./schemas";
import type { z } from "zod";

/*
 * Bill actions (M3-BE-09). The money is computed here with lib/money, never taken from the caller.
 * `createBill` therefore writes through a function only the service role can call: the action
 * checks the permission first, and the function checks the member, the location and the orders
 * again. Contract: docs/contracts/bills.md.
 */

type Entered<T> =
  { ok: true; data: T; ctx: OrgContext } | { ok: false; result: ReturnType<typeof fail> };

async function enter<S extends z.ZodType<{ orgId: string }>>(
  schema: S,
  input: unknown,
  allow: (ctx: OrgContext) => boolean,
): Promise<Entered<z.output<S>>> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, result: fail("validation", fieldErrorsOf(parsed.error)) };
  }
  const access = await getOrgContext({ orgId: parsed.data.orgId });
  if (!access.ok) return { ok: false, result: fail(access.reason) };
  if (!allow(access.ctx)) return { ok: false, result: fail("forbidden") };
  return { ok: true, data: parsed.data, ctx: access.ctx };
}

const canSell = (ctx: OrgContext) => hasPermission(ctx, "pos.use");
const canRead = (ctx: OrgContext) => canSell(ctx) || hasPermission(ctx, "payments.view");

/** Bills the orders: computes the amounts, stores them and locks the orders, all or nothing. */
export async function createBill(input: unknown): Promise<ActionResult<{ id: string }>> {
  const entered = await enter(createBillSchema, input, canSell);
  if (!entered.ok) return entered.result;
  const { data: v, ctx } = entered;
  const orgId = ctx.org.id; // the verified org, never the caller's value

  const admin = createAdminClient();
  const [location, lines] = await Promise.all([
    admin
      .from("locations")
      .select("service_charge_bps, tax_on_service, tax_inclusive")
      .eq("org_id", orgId)
      .eq("id", v.locationId)
      .maybeSingle(),
    admin
      .from("order_items")
      .select("id, qty, unit_price, tax_bps, order_item_modifiers (price_delta)")
      .eq("org_id", orgId)
      .eq("location_id", v.locationId)
      .in(
        "order_id",
        v.orders.map((o) => o.id),
      )
      .is("voided_at", null)
      // The order of the lines decides who gets a leftover rupiah, so it must not vary.
      .order("order_id")
      .order("sort_order")
      .order("created_at")
      .order("id"),
  ]);
  if (location.error) return billErrorResult(location.error);
  if (lines.error) return billErrorResult(lines.error);
  if (!location.data) return billErrorResult({ code: "P0001", message: "LOCATION_NOT_FOUND" });

  const { data, error } = await admin.rpc("create_bill", {
    p_actor_id: ctx.user.id,
    p_org_id: orgId,
    p_location_id: v.locationId,
    p_orders: v.orders,
    p_bill: buildBill(location.data, lines.data),
  });
  if (error) return billErrorResult(error);
  return ok({ id: data });
}

/** Cancels an unpaid bill and unlocks its orders, so they can be changed or billed again. */
export async function cancelBill(input: unknown): Promise<ActionResult<void>> {
  const entered = await enter(cancelBillSchema, input, canSell);
  if (!entered.ok) return entered.result;
  const { data: v, ctx } = entered;

  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_bill", {
    p_org_id: ctx.org.id,
    p_bill_id: v.billId,
    p_version: v.version,
    p_reason: v.reason,
  });
  if (error) return billErrorResult(error);
  return ok();
}

export type BillView = {
  id: string;
  locationId: string;
  status: "open" | "cancelled";
  version: number;
  createdAt: string;
  orderIds: string[];
  serviceChargeBps: number;
  taxOnService: boolean;
  taxInclusive: boolean;
  subtotal: number;
  itemDiscount: number;
  billDiscount: number;
  serviceCharge: number;
  tax: number;
  total: number;
  taxes: { taxBps: number; serviceCharge: number; base: number; tax: number }[];
  lines: {
    id: string;
    orderItemId: string;
    quantity: number;
    itemName: string;
    variantName: string | null;
    unitPrice: number;
    modifiers: { name: string; priceDelta: number }[];
    taxBps: number;
    gross: number;
    discount: number;
    billDiscount: number;
    net: number;
  }[];
};

/** A bill as stored, by its id or by an order on an open bill. */
export async function getBill(input: unknown): Promise<ActionResult<BillView>> {
  const entered = await enter(getBillSchema, input, canRead);
  if (!entered.ok) return entered.result;
  const { data: v, ctx } = entered;
  const notFound = () => billErrorResult({ code: "P0001", message: "BILL_NOT_FOUND" });

  const supabase = await createClient(); // RLS: the caller's locations only
  let billId = v.billId;
  if (billId === undefined) {
    const found = await supabase
      .from("bill_orders")
      .select("bill_id, bills!inner (status)")
      .eq("org_id", ctx.org.id)
      .eq("order_id", v.orderId!)
      .eq("bills.status", "open")
      .maybeSingle();
    if (found.error) return billErrorResult(found.error);
    if (!found.data) return notFound();
    billId = found.data.bill_id;
  }

  const { data: bill, error } = await supabase
    .from("bills")
    .select("*, bill_orders (order_id), bill_items (*)")
    .eq("org_id", ctx.org.id)
    .eq("id", billId)
    .order("sort_order", { referencedTable: "bill_items" })
    .maybeSingle();
  if (error) return billErrorResult(error);
  if (!bill) return notFound();

  return ok({
    id: bill.id,
    locationId: bill.location_id,
    status: bill.status as BillView["status"],
    version: bill.version,
    createdAt: bill.created_at,
    orderIds: bill.bill_orders.map((o) => o.order_id),
    serviceChargeBps: bill.service_charge_bps,
    taxOnService: bill.tax_on_service,
    taxInclusive: bill.tax_inclusive,
    subtotal: bill.subtotal,
    itemDiscount: bill.item_discount,
    billDiscount: bill.bill_discount,
    serviceCharge: bill.service_charge,
    tax: bill.tax,
    total: bill.total,
    taxes: bill.taxes as BillView["taxes"],
    lines: bill.bill_items.map((line) => ({
      id: line.id,
      orderItemId: line.order_item_id,
      quantity: line.quantity,
      itemName: line.item_name,
      variantName: line.variant_name,
      unitPrice: line.unit_price,
      modifiers: line.modifiers as BillView["lines"][number]["modifiers"],
      taxBps: line.tax_bps,
      gross: line.gross,
      discount: line.discount,
      billDiscount: line.bill_discount,
      net: line.net,
    })),
  });
}
