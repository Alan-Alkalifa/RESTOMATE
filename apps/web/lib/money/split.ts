import { allocate } from "./allocate";
import { assertWholeNumber } from "./assert";
import { calculateBill, type BillInput, type TaxLine } from "./bill";

/** `count` shares that add up to `total`; the remainder goes one rupiah each to the first shares. */
export function splitEqually(total: number, count: number): number[] {
  assertWholeNumber(total, "total");
  assertWholeNumber(count, "count");
  if (count === 0) throw new RangeError("count must be 1 or more");
  const each = Math.floor(total / count);
  const left = total % count;
  return Array.from({ length: count }, (_, i) => each + (i < left ? 1 : 0));
}

/** Some units of one line of the bill. `line` is its index in `BillInput.lines`. */
export type SplitItem = { line: number; quantity: number };

export type SplitShare = {
  subtotal: number;
  /** Line and bill discounts together. */
  discount: number;
  serviceCharge: number;
  taxes: TaxLine[];
  tax: number;
  total: number;
};

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const share = (total: number, weights: number[]) =>
  allocate(
    BigInt(total),
    weights.map((w) => BigInt(w)),
  ).map(Number);

/**
 * Splits a bill by item. The bill is calculated once and every figure of it is shared out, so the
 * shares add up to the bill exactly. Every unit of every line must be in exactly one share.
 */
export function splitByItem(input: BillInput, parts: SplitItem[][]): SplitShare[] {
  const bill = calculateBill(input);

  // units[line][part]
  const units = input.lines.map(() => parts.map(() => 0));
  parts.forEach((items, p) => {
    if (items.length === 0) throw new RangeError("a share must have at least one item");
    for (const { line, quantity } of items) {
      if (!units[line]) throw new RangeError("line is not on the bill");
      assertWholeNumber(quantity, "quantity");
      if (quantity === 0) throw new RangeError("quantity must be 1 or more");
      units[line][p] += quantity;
    }
  });
  units.forEach((perPart, i) => {
    if (sum(perPart) !== input.lines[i].quantity) {
      throw new RangeError("every unit of a line must be in exactly one share");
    }
  });

  const gross = units.map((perPart, i) =>
    perPart.map((u) => u * (bill.lines[i].gross / input.lines[i].quantity)),
  );
  const net = units.map((perPart, i) => share(bill.lines[i].net, perPart));

  const rateShares = bill.taxes.map(({ taxBps, serviceCharge, tax }) => {
    const rateNet = parts.map((_, p) =>
      sum(net.filter((_, i) => input.lines[i].taxBps === taxBps).map((line) => line[p])),
    );
    const service = share(serviceCharge, rateNet);
    const bases = input.taxOnService ? rateNet.map((n, p) => n + service[p]) : rateNet;
    return { taxBps, service, bases, taxes: share(tax, bases) };
  });

  return parts.map((_, p) => {
    const subtotal = sum(gross.map((line) => line[p]));
    const discounted = sum(net.map((line) => line[p]));
    const serviceCharge = sum(rateShares.map((r) => r.service[p]));
    // Only the rates of this share's own items.
    const taxes = rateShares
      .filter((r) => input.lines.some((l, i) => l.taxBps === r.taxBps && units[i][p] > 0))
      .map((r) => ({
        taxBps: r.taxBps,
        serviceCharge: r.service[p],
        base: r.bases[p],
        tax: r.taxes[p],
      }));
    const tax = sum(taxes.map((t) => t.tax));
    return {
      subtotal,
      discount: subtotal - discounted,
      serviceCharge,
      taxes,
      tax,
      total: discounted + serviceCharge + (bill.taxInclusive ? 0 : tax),
    };
  });
}
