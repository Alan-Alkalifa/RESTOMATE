import { describe, expect, it } from "vitest";

import { billErrorResult } from "./errors";
import { buildBill, type OrderLine } from "./input";
import { cancelBillSchema, createBillSchema, fieldErrorsOf, getBillSchema } from "./schemas";

const line = (id: string, unit_price: number, extra: Partial<OrderLine> = {}): OrderLine => ({
  id,
  qty: 1,
  unit_price,
  tax_bps: 1000,
  order_item_modifiers: [],
  ...extra,
});
const location = { service_charge_bps: 500, tax_on_service: true, tax_inclusive: false };

describe("buildBill", () => {
  it("turns order lines and the location's settings into the create_bill payload (E1)", () => {
    const lines = [line("a", 25_000, { qty: 2, order_item_modifiers: [{ price_delta: 5000 }] })];
    expect(buildBill(location, lines)).toEqual({
      serviceChargeBps: 500,
      taxOnService: true,
      taxInclusive: false,
      subtotal: 60_000,
      itemDiscount: 0,
      billDiscount: 0,
      serviceCharge: 3000,
      tax: 6300,
      total: 69_300,
      taxes: [{ taxBps: 1000, serviceCharge: 3000, base: 63_000, tax: 6300 }],
      lines: [
        { orderItemId: "a", quantity: 2, gross: 60_000, discount: 0, billDiscount: 0, net: 60_000 },
      ],
    });
  });

  it("follows both tax settings (F8)", () => {
    const settings = { ...location, tax_on_service: false, tax_inclusive: true };
    const lines = [line("a", 40_000), line("b", 20_000, { tax_bps: 1100 })];
    expect(buildBill(settings, lines)).toMatchObject({ tax: 5618, total: 63_000 });
  });
});

describe("billErrorResult", () => {
  it.each([
    ["STALE", "conflict", "bill.stale"],
    ["ORDER_LOCKED", "conflict", "bill.order.billed"],
    ["ORDER_NOT_SENT", "conflict", "bill.order.not_sent"],
    ["ORDER_NOT_FOUND", "not_found", "bill.order.not_found"],
    ["BILL_CANCELLED", "conflict", "bill.cancelled"],
  ])("%s", (message, code, key) => {
    expect(billErrorResult({ code: "P0001", message })).toEqual({
      ok: false,
      error: { code, fieldErrors: { form: [key] } },
    });
  });

  it.each([
    [{ code: "42501", message: "FORBIDDEN" }, "forbidden"],
    [{ code: "", message: "fetch failed" }, "unavailable"],
    [{ code: "23514", message: "bills_total_adds_up" }, "unknown"],
  ])("maps %j", (error, code) => {
    expect(billErrorResult(error).error.code).toBe(code);
  });
});

describe("schemas", () => {
  const orgId = "00000000-0000-4000-8000-000000000001";
  const order = { id: orgId, version: 1 };

  it.each([
    ["no order", []],
    ["the same order twice", [order, order]],
    ["no version", [{ id: orgId }]],
  ])("refuses %s", (_, orders) => {
    const parsed = createBillSchema.safeParse({ orgId, locationId: orgId, orders });
    expect(parsed.success).toBe(false);
    expect(Object.keys(fieldErrorsOf(parsed.error!))).toEqual(["orders"]);
  });

  it("never takes amounts from the caller", () => {
    const input = { orgId, locationId: orgId, orders: [order], total: 1 };
    expect(createBillSchema.safeParse(input).success).toBe(false);
  });

  it("limits a cancel reason", () => {
    const input = { orgId, billId: orgId, version: 1, reason: "a".repeat(501) };
    expect(cancelBillSchema.safeParse(input).success).toBe(false);
  });

  it.each([{ orgId }, { orgId, billId: orgId, orderId: orgId }])(
    "wants a bill or an order, not %j",
    (input) => expect(getBillSchema.safeParse(input).success).toBe(false),
  );
});
