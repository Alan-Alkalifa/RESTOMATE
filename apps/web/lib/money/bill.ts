import { allocate } from "./allocate";
import { assertWholeNumber } from "./assert";
import { roundHalfUp } from "./rounding";

const ZERO = BigInt(0);
const BPS_PER_WHOLE = BigInt(10_000);

/** A percentage in basis points (1000 is 10%, at most 10000), or a fixed amount of rupiah. */
export type Discount = { type: "percent"; bps: number } | { type: "fixed"; amount: number };

export type PricedLine = {
  /** Whole units, 1 or more. */
  quantity: number;
  /** Price of one unit, in the smallest currency unit, before modifiers. */
  unitPrice: number;
  /** Price added by each chosen modifier, per unit. */
  modifierDeltas?: number[];
};

export type BillLine = PricedLine & {
  /** The line's resolved rate in basis points (the item's, or else the location's). */
  taxBps: number;
  /** A discount on the whole line, not on each unit. */
  discount?: Discount;
};

export type BillInput = {
  lines: BillLine[];
  /** A discount on the bill, taken after the line discounts. */
  discount?: Discount;
  serviceChargeBps: number;
  /** The location's `tax_on_service`: tax is charged on the service charge too. */
  taxOnService: boolean;
  /** The location's `tax_inclusive`: prices already contain the tax. */
  taxInclusive: boolean;
};

export type TaxLine = {
  taxBps: number;
  /** This rate's share of the service charge. */
  serviceCharge: number;
  /**
   * What the rate applies to: its lines after discounts, plus `serviceCharge` with tax on service.
   * With inclusive prices the tax is part of this amount.
   */
  base: number;
  tax: number;
};

export type BillLineAmounts = {
  gross: number;
  discount: number;
  /** This line's share of the bill discount. */
  billDiscount: number;
  /** gross - discount - billDiscount. */
  net: number;
};

export type Bill = {
  lines: BillLineAmounts[];
  /** Before any discount. */
  subtotal: number;
  itemDiscount: number;
  billDiscount: number;
  /** subtotal - itemDiscount - billDiscount. */
  discountedSubtotal: number;
  serviceCharge: number;
  /** True: `tax` is already inside the prices and is not added to `total`. */
  taxInclusive: boolean;
  /** One entry per rate on the bill, lowest rate first. */
  taxes: TaxLine[];
  tax: number;
  total: number;
};

export function toSafeNumber(value: bigint, name: string): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError(`${name} must be a non-negative safe integer`);
  }
  return Number(value);
}

const add = (values: bigint[]) => values.reduce((a, b) => a + b, ZERO);

function grossOf({ quantity, unitPrice, modifierDeltas = [] }: PricedLine): bigint {
  assertWholeNumber(quantity, "quantity");
  if (quantity === 0) throw new RangeError("quantity must be 1 or more");
  assertWholeNumber(unitPrice, "unitPrice");
  for (const delta of modifierDeltas) assertWholeNumber(delta, "modifierDelta");
  return BigInt(quantity) * add([unitPrice, ...modifierDeltas].map((v) => BigInt(v)));
}

/** The discount in rupiah: never more than the amount it is taken from. */
function discountOn(amount: bigint, discount: Discount | undefined): bigint {
  if (!discount) return ZERO;
  if (discount.type === "percent") {
    assertWholeNumber(discount.bps, "discount.bps");
    if (discount.bps > 10_000) throw new RangeError("discount.bps must be at most 10000");
    return roundHalfUp(amount * BigInt(discount.bps), BPS_PER_WHOLE);
  }
  if (discount.type !== "fixed") throw new TypeError("discount.type must be percent or fixed");
  assertWholeNumber(discount.amount, "discount.amount");
  const fixed = BigInt(discount.amount);
  return fixed < amount ? fixed : amount;
}

/** The sum of the lines before discounts, service and tax: a table's running total. */
export function calculateSubtotal(lines: PricedLine[]): number {
  return toSafeNumber(add(lines.map(grossOf)), "subtotal");
}

/**
 * Line discounts, then the bill discount, then service charge on what is left, then tax on that
 * (plus the service charge with `taxOnService`), each rounded half up to whole rupiah. With
 * `taxInclusive` the tax is taken out of that amount instead of added to it. With several tax
 * rates, the service charge is shared between the rates by their amounts and each rate's tax is
 * rounded once.
 *
 * Throws a RangeError if an amount, rate or quantity is invalid or a figure is not a safe integer,
 * and a TypeError if a flag is not a boolean.
 */
export function calculateBill(input: BillInput): Bill {
  const { lines, discount, serviceChargeBps, taxOnService, taxInclusive } = input;
  assertWholeNumber(serviceChargeBps, "serviceChargeBps");
  // A string "false" is truthy and would change the bill without an error.
  if (typeof taxOnService !== "boolean") throw new TypeError("taxOnService must be a boolean");
  if (typeof taxInclusive !== "boolean") throw new TypeError("taxInclusive must be a boolean");

  const gross = lines.map(grossOf);
  const lineDiscounts = lines.map((line, i) => discountOn(gross[i], line.discount));
  const afterLine = gross.map((g, i) => g - lineDiscounts[i]);
  const billDiscount = discountOn(add(afterLine), discount);
  const billShares = allocate(billDiscount, afterLine);
  const net = afterLine.map((a, i) => a - billShares[i]);
  const discounted = add(net);
  const serviceCharge = roundHalfUp(discounted * BigInt(serviceChargeBps), BPS_PER_WHOLE);

  for (const line of lines) assertWholeNumber(line.taxBps, "taxBps");
  const rates = [...new Set(lines.map((line) => line.taxBps))].sort((a, b) => a - b);
  const rateNet = rates.map((rate) => add(net.filter((_, i) => lines[i].taxBps === rate)));
  const rateService = allocate(serviceCharge, rateNet);
  const taxes = rates.map((taxBps, r) => {
    const service = rateService[r];
    const base = taxOnService ? rateNet[r] + service : rateNet[r];
    const rate = BigInt(taxBps);
    // Inclusive: base = price before tax + tax, so the tax is base * rate / (1 + rate).
    const whole = taxInclusive ? BPS_PER_WHOLE + rate : BPS_PER_WHOLE;
    return { taxBps, service, base, tax: roundHalfUp(base * rate, whole) };
  });
  const tax = add(taxes.map((t) => t.tax));
  const subtotal = add(gross);
  const total = discounted + serviceCharge + (taxInclusive ? ZERO : tax);

  // Every other figure is at most one of these two.
  toSafeNumber(subtotal, "subtotal");
  toSafeNumber(total, "total");

  return {
    lines: gross.map((g, i) => ({
      gross: Number(g),
      discount: Number(lineDiscounts[i]),
      billDiscount: Number(billShares[i]),
      net: Number(net[i]),
    })),
    subtotal: Number(subtotal),
    itemDiscount: Number(add(lineDiscounts)),
    billDiscount: Number(billDiscount),
    discountedSubtotal: Number(discounted),
    serviceCharge: Number(serviceCharge),
    taxInclusive,
    taxes: taxes.map((t) => ({
      taxBps: t.taxBps,
      serviceCharge: Number(t.service),
      base: Number(t.base),
      tax: Number(t.tax),
    })),
    tax: Number(tax),
    total: Number(total),
  };
}
