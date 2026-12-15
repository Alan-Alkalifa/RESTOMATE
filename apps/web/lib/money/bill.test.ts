// The numbered examples are the ones in docs/contracts/bills.md. Change both together.
import { describe, expect, it } from "vitest";

import {
  calculateBill,
  calculateCash,
  calculateSubtotal,
  splitByItem,
  splitEqually,
  type BillInput,
  type BillLine,
} from ".";

const SC = 500;
const PB1 = 1000;

const line = (unitPrice: number, extra: Partial<BillLine> = {}): BillLine => ({
  quantity: 1,
  unitPrice,
  taxBps: PB1,
  ...extra,
});
const percent = (bps: number) => ({ type: "percent", bps }) as const;
const fixed = (amount: number) => ({ type: "fixed", amount }) as const;

/** [subtotal, item discount, bill discount, service charge, tax, total] */
type Figures = [number, number, number, number, number, number];

type Input = Omit<BillInput, "taxOnService" | "taxInclusive">;
/** The E and S examples: tax on service, prices without tax. */
const usual = (input: Input): BillInput => ({ taxOnService: true, taxInclusive: false, ...input });

const examples: [string, Input, Figures][] = [
  [
    "E1 quantity and a modifier",
    { lines: [line(25_000, { quantity: 2, modifierDeltas: [5000] })], serviceChargeBps: SC },
    [60_000, 0, 0, 3000, 6300, 69_300],
  ],
  [
    "E2 service charge rounds up at .5",
    { lines: [line(10_010)], serviceChargeBps: SC },
    [10_010, 0, 0, 501, 1051, 11_562],
  ],
  [
    "E3 tax rounds up at .5",
    { lines: [line(10_005)], serviceChargeBps: 0 },
    [10_005, 0, 0, 0, 1001, 11_006],
  ],
  [
    "E4 percent line discount rounds up at .5",
    { lines: [line(12_345, { discount: percent(1000) })], serviceChargeBps: SC },
    [12_345, 1235, 0, 556, 1167, 12_833],
  ],
  [
    "E5 100% bill discount",
    { lines: [line(20_000, { quantity: 2 })], discount: percent(10_000), serviceChargeBps: SC },
    [40_000, 0, 40_000, 0, 0, 0],
  ],
  [
    "E6 line discount larger than the line",
    { lines: [line(15_000, { discount: fixed(20_000) }), line(10_000)], serviceChargeBps: SC },
    [25_000, 15_000, 0, 500, 1050, 11_550],
  ],
  [
    "E7 bill discount larger than the bill",
    { lines: [line(8000)], discount: fixed(10_000), serviceChargeBps: SC },
    [8000, 0, 8000, 0, 0, 0],
  ],
  [
    "E8 line discount, then bill discount",
    {
      lines: [line(30_000, { quantity: 2, discount: percent(1000) }), line(6000)],
      discount: percent(1000),
      serviceChargeBps: SC,
    },
    [66_000, 6000, 6000, 2700, 5670, 62_370],
  ],
  [
    "E9 two tax rates",
    { lines: [line(40_000), line(20_000, { taxBps: 1100 })], serviceChargeBps: SC },
    [60_000, 0, 0, 3000, 6510, 69_510],
  ],
  [
    "E10 three rates and a fixed bill discount",
    {
      lines: [line(10_000, { taxBps: 0 }), line(10_000), line(10_000, { taxBps: 1100 })],
      discount: fixed(10_000),
      serviceChargeBps: SC,
    },
    [30_000, 0, 10_000, 1000, 1470, 22_470],
  ],
  [
    "E11 two modifiers, no service charge",
    { lines: [line(18_000, { quantity: 3, modifierDeltas: [3000, 2000] })], serviceChargeBps: 0 },
    [69_000, 0, 0, 0, 6900, 75_900],
  ],
];

describe("calculateBill", () => {
  it.each(examples)("%s", (_, input, expected) => {
    const bill = calculateBill(usual(input));
    expect([
      bill.subtotal,
      bill.itemDiscount,
      bill.billDiscount,
      bill.serviceCharge,
      bill.tax,
      bill.total,
    ]).toEqual(expected);
  });

  it("shows what each rate is charged on (E10)", () => {
    const bill = calculateBill(usual(examples[9][1]));
    expect(bill.lines.map((l) => l.billDiscount)).toEqual([3334, 3333, 3333]);
    expect(bill.taxes).toEqual([
      { taxBps: 0, serviceCharge: 333, base: 6999, tax: 0 },
      { taxBps: 1000, serviceCharge: 334, base: 7001, tax: 700 },
      { taxBps: 1100, serviceCharge: 333, base: 7000, tax: 770 },
    ]);
  });

  it("is all zero with no lines", () => {
    const input = usual({ lines: [], discount: fixed(100), serviceChargeBps: SC });
    expect(calculateBill(input)).toMatchObject({
      subtotal: 0,
      billDiscount: 0,
      taxes: [],
      total: 0,
    });
  });

  it.each<[string, Partial<BillInput>]>([
    ["a zero quantity", { lines: [line(1, { quantity: 0 })] }],
    ["a fraction of a unit", { lines: [line(1, { quantity: 1.5 })] }],
    ["a negative price", { lines: [line(-1)] }],
    ["a negative modifier", { lines: [line(1, { modifierDeltas: [-1] })] }],
    ["a negative rate", { lines: [line(1, { taxBps: -1 })] }],
    ["a discount over 100%", { discount: percent(10_001) }],
    ["a negative discount", { discount: fixed(-1) }],
    ["a negative service rate", { serviceChargeBps: -1 }],
    ["a total past the safe limit", { lines: [line(Number.MAX_SAFE_INTEGER)] }],
  ])("rejects %s", (_, input) => {
    const bad = usual({ lines: [line(1)], serviceChargeBps: 0, ...input });
    expect(() => calculateBill(bad)).toThrow(RangeError);
  });

  it("rejects an unknown discount type", () => {
    const discount = { type: "half" } as unknown as BillInput["discount"];
    const input = usual({ lines: [line(1)], discount, serviceChargeBps: 0 });
    expect(() => calculateBill(input)).toThrow(TypeError);
  });

  it.each(["taxOnService", "taxInclusive"] as const)("rejects a %s that is no boolean", (flag) => {
    const input = { ...usual({ lines: [line(1)], serviceChargeBps: 0 }), [flag]: "false" };
    expect(() => calculateBill(input)).toThrow(TypeError);
  });
});

describe("tax on service and tax-inclusive prices", () => {
  const plain = { lines: [line(30_000, { quantity: 2 })], serviceChargeBps: SC };
  const mixed = examples[8][1];
  const discounted = examples[7][1];

  /** [name, bill, taxOnService, taxInclusive, service charge, tax, total] */
  it.each([
    ["F1", plain, true, false, 3000, 6300, 69_300],
    ["F2", plain, false, false, 3000, 6000, 69_000],
    ["F3", plain, true, true, 3000, 5727, 63_000],
    ["F4", plain, false, true, 3000, 5455, 63_000],
    ["F5", mixed, true, false, 3000, 6510, 69_510],
    ["F6", mixed, false, false, 3000, 6200, 69_200],
    ["F7", mixed, true, true, 3000, 5899, 63_000],
    ["F8", mixed, false, true, 3000, 5618, 63_000],
    ["F9 with discounts", discounted, true, true, 2700, 5155, 56_700],
  ])("%s", (_, input, taxOnService, taxInclusive, serviceCharge, tax, total) => {
    const bill = calculateBill({ ...input, taxOnService, taxInclusive });
    expect(bill).toMatchObject({ serviceCharge, tax, total });
  });

  it("takes an included tax out half up", () => {
    // 4 * 60% / 160% is 1.5.
    const input = usual({ lines: [line(4, { taxBps: 6000 })], serviceChargeBps: 0 });
    expect(calculateBill({ ...input, taxInclusive: true }).tax).toBe(2);
  });

  it("S6 splits a bill with included tax", () => {
    const input = {
      lines: [line(25_000, { quantity: 3 })],
      serviceChargeBps: SC,
      taxOnService: false,
      taxInclusive: true,
    };
    const shares = splitByItem(input, [[{ line: 0, quantity: 1 }], [{ line: 0, quantity: 2 }]]);
    expect(shares.map((s) => [s.serviceCharge, s.tax, s.total])).toEqual([
      [1250, 2273, 26_250],
      [2500, 4545, 52_500],
    ]);
  });
});

describe("calculateSubtotal", () => {
  it("adds the lines before discounts, service and tax", () => {
    expect(
      calculateSubtotal([
        { quantity: 2, unitPrice: 25_000, modifierDeltas: [5000] },
        { quantity: 1, unitPrice: 8000 },
      ]),
    ).toBe(68_000);
  });
});

describe("splitEqually", () => {
  it.each([
    ["S1", 100_000, 3, [33_334, 33_333, 33_333]],
    ["S2", 10_001, 3, [3334, 3334, 3333]],
    ["more shares than rupiah", 2, 3, [1, 1, 0]],
    ["one share", 500, 1, [500]],
  ])("%s", (_, total, count, expected) => {
    expect(splitEqually(total, count)).toEqual(expected);
  });

  it("rejects no shares", () => {
    expect(() => splitEqually(100, 0)).toThrow(RangeError);
  });
});

describe("splitByItem", () => {
  const three = (unitPrice: number, discount?: BillInput["discount"]) =>
    usual({ lines: [line(unitPrice, { quantity: 3 })], discount, serviceChargeBps: SC });

  it("S3 shares a line of 3 as 1 and 2", () => {
    const shares = splitByItem(three(25_000), [
      [{ line: 0, quantity: 1 }],
      [{ line: 0, quantity: 2 }],
    ]);
    expect(shares.map((s) => [s.subtotal, s.serviceCharge, s.tax, s.total])).toEqual([
      [25_000, 1250, 2625, 28_875],
      [50_000, 2500, 5250, 57_750],
    ]);
  });

  it("S4 shares a discounted line of 3 one each", () => {
    const one = [{ line: 0, quantity: 1 }];
    const shares = splitByItem(three(10_000, fixed(1000)), [one, one, one]);
    expect(shares.map((s) => [s.discount, s.serviceCharge, s.tax, s.total])).toEqual([
      [333, 484, 1015, 11_166],
      [333, 483, 1015, 11_165],
      [334, 483, 1015, 11_164],
    ]);
  });

  it("S5 gives each share only its own tax rates", () => {
    const shares = splitByItem(usual(examples[8][1]), [
      [{ line: 0, quantity: 1 }],
      [{ line: 1, quantity: 1 }],
    ]);
    expect(shares.map((s) => s.taxes)).toEqual([
      [{ taxBps: 1000, serviceCharge: 2000, base: 42_000, tax: 4200 }],
      [{ taxBps: 1100, serviceCharge: 1000, base: 21_000, tax: 2310 }],
    ]);
    expect(shares.map((s) => s.total)).toEqual([46_200, 23_310]);
  });

  // Every figure adds up to the bill and none goes below zero.
  it.each([
    [true, false],
    [false, false],
    [true, true],
    [false, true],
  ])("adds up with tax on service %s, inclusive %s", (taxOnService, taxInclusive) => {
    // Small odd amounts leave a remainder at almost every step.
    for (let price = 1; price <= 40; price++) {
      for (let off = 0; off <= 12; off++) {
        const input: BillInput = {
          lines: [
            line(price, { quantity: 3, discount: fixed(off) }),
            line(price + 7, { quantity: 2, taxBps: 1100 }),
          ],
          discount: fixed(off + 1),
          serviceChargeBps: 750,
          taxOnService,
          taxInclusive,
        };
        const bill = calculateBill(input);
        const shares = splitByItem(input, [
          [{ line: 0, quantity: 1 }],
          [
            { line: 0, quantity: 1 },
            { line: 1, quantity: 1 },
          ],
          [
            { line: 0, quantity: 1 },
            { line: 1, quantity: 1 },
          ],
        ]);
        const sum = (pick: (s: (typeof shares)[number]) => number) =>
          shares.reduce((a, s) => a + pick(s), 0);
        expect(sum((s) => s.subtotal)).toBe(bill.subtotal);
        expect(sum((s) => s.discount)).toBe(bill.itemDiscount + bill.billDiscount);
        expect(sum((s) => s.serviceCharge)).toBe(bill.serviceCharge);
        expect(sum((s) => s.tax)).toBe(bill.tax);
        expect(sum((s) => s.total)).toBe(bill.total);
        for (const s of shares) {
          expect(Math.min(s.discount, s.serviceCharge, s.tax, s.total)).toBeGreaterThanOrEqual(0);
          expect(s.subtotal - s.discount).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });

  it.each([
    ["a unit left out", [[{ line: 0, quantity: 2 }]]],
    ["a unit twice", [[{ line: 0, quantity: 3 }], [{ line: 0, quantity: 1 }]]],
    ["a line that is not there", [[{ line: 1, quantity: 3 }]]],
    ["an empty share", [[{ line: 0, quantity: 3 }], []]],
    [
      "a zero quantity",
      [
        [
          { line: 0, quantity: 3 },
          { line: 0, quantity: 0 },
        ],
      ],
    ],
  ])("rejects %s", (_, parts) => {
    expect(() => splitByItem(three(1000), parts)).toThrow(RangeError);
  });
});

describe("calculateCash", () => {
  it.each([
    ["C1 change", 69_300, 100_000, 69_300, 30_700],
    ["C2 part payment", 69_300, 50_000, 50_000, 0],
    ["C3 exact", 69_300, 69_300, 69_300, 0],
  ])("%s", (_, due, tendered, applied, change) => {
    expect(calculateCash(due, tendered)).toEqual({ applied, change });
  });

  it("rejects a negative amount", () => {
    expect(() => calculateCash(100, -1)).toThrow(RangeError);
  });
});
