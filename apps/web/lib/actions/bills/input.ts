import { type BillInput, calculateBill } from "../../money";

/*
 * From the database rows to the money of a bill: the one place an order becomes amounts. Pure.
 */

export type LocationTax = {
  service_charge_bps: number;
  tax_on_service: boolean;
  tax_inclusive: boolean;
};

/** A live (not voided) order line with its modifiers. */
export type OrderLine = {
  id: string;
  qty: number;
  unit_price: number;
  tax_bps: number;
  order_item_modifiers: { price_delta: number }[];
};

/** What `public.create_bill` takes as `p_bill`. Lines keep the order given. */
export function buildBill(location: LocationTax, lines: OrderLine[]) {
  const input: BillInput = {
    serviceChargeBps: location.service_charge_bps,
    taxOnService: location.tax_on_service,
    taxInclusive: location.tax_inclusive,
    lines: lines.map((line) => ({
      quantity: line.qty,
      unitPrice: line.unit_price,
      modifierDeltas: line.order_item_modifiers.map((m) => m.price_delta),
      taxBps: line.tax_bps,
    })),
  };
  const bill = calculateBill(input);
  return {
    serviceChargeBps: input.serviceChargeBps,
    taxOnService: input.taxOnService,
    taxInclusive: input.taxInclusive,
    subtotal: bill.subtotal,
    itemDiscount: bill.itemDiscount,
    billDiscount: bill.billDiscount,
    serviceCharge: bill.serviceCharge,
    tax: bill.tax,
    total: bill.total,
    taxes: bill.taxes,
    lines: bill.lines.map((amounts, i) => ({
      orderItemId: lines[i].id,
      quantity: lines[i].qty,
      ...amounts,
    })),
  };
}
