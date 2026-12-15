# Bills

The money rules (M3-BE-09a), and the stored bills and their actions (M3-BE-09). Discounts, splits
and payments arrive with M3-BE-10 to 12.

## Money

Every screen and server action computes bill money with these functions from `@/lib/money`. They are
pure and safe to import in a client component. Amounts are whole rupiah and rates are basis points
(1000 is 10%), all as safe integers. The server computes what is stored and charged; a client uses
the same functions only to show it.

### Rules

1. A line is `quantity × (unit price + modifier deltas)`.
2. A **line discount** applies to the whole line, not to each unit. A percentage (at most 10000 bps)
   is rounded half up. A fixed amount larger than the line takes the whole line, never more.
3. The **bill discount** comes after line discounts, on what is left, with the same two kinds.
4. **Service charge** is on the subtotal after discounts.
5. **Tax** follows two location settings. With `taxOnService` it is on the subtotal after
   discounts plus the service charge (PB1 style); without it, on the subtotal after discounts only.
   With `taxInclusive`, prices already contain the tax.
6. Service charge and tax are each rounded half up to whole rupiah. An included tax is
   `amount × rate / (100% + rate)`, taken out of the amount, so the total is the subtotal after
   discounts plus service charge. The service charge is the same either way: its rate applies to the
   subtotal as priced. With `taxInclusive` and `taxOnService`, the service charge is treated as
   containing tax too.
7. **Several tax rates** on one bill: the bill discount is shared between the lines by their
   amounts, and the service charge between the rates by their amounts. Each rate's tax is rounded
   once. Shares are whole rupiah that add up exactly: rupiah left over after rounding down go to the
   largest remainders, to the earlier one on a tie (rates are ordered lowest first).
8. Each line's `taxBps` is already resolved: the item's rate, or else the location's.
9. Voided lines are left out by the caller.
10. Negative amounts (discounts, refunds) are shown as `−Rp 5.000` (minus sign U+2212), in both
    languages. `formatMoney` does this; pass it a negative number.

### Functions

| Function                       | Gives                                                                      |
| ------------------------------ | -------------------------------------------------------------------------- |
| `calculateBill(input)`         | Every figure of a bill: per line, per tax rate and the totals.             |
| `calculateSubtotal(lines)`     | The lines before discounts, service and tax: a table's running "Subtotal". |
| `splitEqually(total, count)`   | `count` shares of `total`; the remainder goes to the first shares.         |
| `splitByItem(input, parts)`    | One share per part, each naming lines and how many units of each.          |
| `calculateCash(due, tendered)` | `{ applied, change }`. `applied` below `due` is a part payment.            |
| `formatMoney(amount)`          | `Rp 25.000` or `−Rp 5.000`.                                                |

```ts
type Discount = { type: "percent"; bps: number } | { type: "fixed"; amount: number };

type BillInput = {
  lines: {
    quantity: number; // 1 or more
    unitPrice: number;
    modifierDeltas?: number[];
    taxBps: number;
    discount?: Discount;
  }[];
  discount?: Discount; // the bill discount
  serviceChargeBps: number;
  taxOnService: boolean; // locations.tax_on_service
  taxInclusive: boolean; // locations.tax_inclusive
};

type Bill = {
  lines: { gross: number; discount: number; billDiscount: number; net: number }[];
  subtotal: number; // before any discount
  itemDiscount: number;
  billDiscount: number;
  discountedSubtotal: number;
  serviceCharge: number;
  taxInclusive: boolean; // true: show "includes tax"; `tax` is not added to `total`
  // Lowest rate first. `base` is what the rate applies to (with included tax, it contains the tax).
  taxes: { taxBps: number; serviceCharge: number; base: number; tax: number }[];
  tax: number;
  total: number;
};
```

`splitByItem` calculates the bill once and shares every figure out, so the shares add up to the bill
exactly. Every unit of every line must be in exactly one share. A share shows one `discount` (line
and bill together), and its tax can differ by a rupiah or so from its rate times its own base.

**Errors.** Bad input (a negative or fractional number, a zero quantity, a percentage over 10000,
units missing from or repeated in a split, a figure past `Number.MAX_SAFE_INTEGER`) throws a
`RangeError`; an unknown discount type throws a `TypeError`. Validate user input with Zod first.

### Worked examples

Service charge 5% and tax 10% unless the row says otherwise. The E and S examples have
`taxOnService` on and `taxInclusive` off, except S6. `lib/money/bill.test.ts` checks every one of
them under the same number.

#### The four tax settings

| #   | Bill                        | `taxOnService` | `taxInclusive` | Service |   Tax |  Total |
| --- | --------------------------- | -------------- | -------------- | ------: | ----: | -----: |
| F1  | 2 × 30.000                  | on             | off            |   3.000 | 6.300 | 69.300 |
| F2  | 2 × 30.000                  | off            | off            |   3.000 | 6.000 | 69.000 |
| F3  | 2 × 30.000                  | on             | on             |   3.000 | 5.727 | 63.000 |
| F4  | 2 × 30.000                  | off            | on             |   3.000 | 5.455 | 63.000 |
| F5  | E9 (rates 10% and 11%)      | on             | off            |   3.000 | 6.510 | 69.510 |
| F6  | E9                          | off            | off            |   3.000 | 6.200 | 69.200 |
| F7  | E9                          | on             | on             |   3.000 | 5.899 | 63.000 |
| F8  | E9                          | off            | on             |   3.000 | 5.618 | 63.000 |
| F9  | E8 (both kinds of discount) | on             | on             |   2.700 | 5.155 | 56.700 |

#### Bills

| #   | Lines and discounts                                             | Subtotal | Line disc. | Bill disc. | Service |   Tax |  Total |
| --- | --------------------------------------------------------------- | -------: | ---------: | ---------: | ------: | ----: | -----: |
| E1  | 2 × (25.000 + 5.000)                                            |   60.000 |          0 |          0 |   3.000 | 6.300 | 69.300 |
| E2  | 10.010. Service 500,5 rounds to 501                             |   10.010 |          0 |          0 |     501 | 1.051 | 11.562 |
| E3  | 10.005, no service. Tax 1.000,5 rounds to 1.001                 |   10.005 |          0 |          0 |       0 | 1.001 | 11.006 |
| E4  | 12.345 with 10% off. Discount 1.234,5 rounds to 1.235           |   12.345 |      1.235 |          0 |     556 | 1.167 | 12.833 |
| E5  | 2 × 20.000, 100% off the bill                                   |   40.000 |          0 |     40.000 |       0 |     0 |      0 |
| E6  | 15.000 with 20.000 off; 10.000                                  |   25.000 |     15.000 |          0 |     500 | 1.050 | 11.550 |
| E7  | 8.000 with 10.000 off the bill                                  |    8.000 |          0 |      8.000 |       0 |     0 |      0 |
| E8  | 2 × 30.000 with 10% off; 6.000; then 10% off the bill           |   66.000 |      6.000 |      6.000 |   2.700 | 5.670 | 62.370 |
| E9  | 40.000 at 10%; 20.000 at 11%. Service 2.000 + 1.000             |   60.000 |          0 |          0 |   3.000 | 6.510 | 69.510 |
| E10 | 10.000 each at 0%, 10% and 11%, 10.000 off the bill (see below) |   30.000 |          0 |     10.000 |   1.000 | 1.470 | 22.470 |
| E11 | 3 × (18.000 + 3.000 + 2.000), no service                        |   69.000 |          0 |          0 |       0 | 6.900 | 75.900 |

E10: the bill discount is 3.334 + 3.333 + 3.333, service is 333 + 334 + 333, so the bases are
6.999 (0%), 7.001 (10%, tax 700) and 7.000 (11%, tax 770).

#### Splits

| #   | Split                                                                     | Shares                                                                 |
| --- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| S1  | 100.000 equally by 3                                                      | 33.334, 33.333, 33.333                                                 |
| S2  | 10.001 equally by 3                                                       | 3.334, 3.334, 3.333                                                    |
| S3  | 3 × 25.000 (total 86.625) by item, 1 and 2 units                          | 28.875, 57.750                                                         |
| S4  | 3 × 10.000 with 1.000 off the bill (total 33.495), 1 unit each            | 11.166, 11.165, 11.164 (discount 333, 333, 334; service 484, 483, 483) |
| S5  | E9 by item, one line each                                                 | 46.200 (10%), 23.310 (11%)                                             |
| S6  | 3 × 25.000, tax included and not on service, 1 and 2 units (total 78.750) | 26.250 (tax 2.273), 52.500 (tax 4.545)                                 |

#### Cash

| #   |    Due | Handed over | Applied | Change |
| --- | -----: | ----------: | ------: | -----: |
| C1  | 69.300 |     100.000 |  69.300 | 30.700 |
| C2  | 69.300 |      50.000 |  50.000 |      0 |
| C3  | 69.300 |      69.300 |  69.300 |      0 |

## Bills

A bill links to one or more orders of one location, never to a table. It copies the order lines, the
amounts and the location's tax settings, so it never changes when the menu or the settings do.

### Actions (`@/lib/actions/bills/actions`)

| Action       | Input                                               | Output     | Permission                   |
| ------------ | --------------------------------------------------- | ---------- | ---------------------------- |
| `createBill` | `orgId`, `locationId`, `orders: [{ id, version }]`  | `{ id }`   | `pos.use`                    |
| `cancelBill` | `orgId`, `billId`, `version`, `reason?` (500 chars) | nothing    | `pos.use`                    |
| `getBill`    | `orgId`, and `billId` or `orderId`                  | `BillView` | `pos.use` or `payments.view` |

All need access to the location. `orders` is 1 to 50 orders, each with the `version` the screen is
showing. No action takes an amount.

- **`createBill`** bills every live line of the orders (voided lines never appear), computes the
  amounts with `lib/money` and **locks the orders**: their lines can't be changed, voided or
  cancelled until the bill is cancelled. It is all or nothing, so a repeat answers
  `bill.order.billed` instead of making a second bill. Every live line must have been sent to the
  kitchen, because a locked order can't be sent. Service charge applies to every channel.
- **`cancelBill`** unlocks the orders, which can then be changed and billed again. Cancelling raises
  the orders' versions. From M3-BE-12 a bill with a payment can't be cancelled.
- **`getBill`** with `orderId` gives the **open** bill that order is on, or `bill.not_found`.

`BillView`: `id`, `locationId`, `status` (`open`, `cancelled`), `version`, `createdAt`, `orderIds`,
`serviceChargeBps`, `taxOnService`, `taxInclusive`, `subtotal`, `itemDiscount`, `billDiscount`,
`serviceCharge`, `tax`, `total`, `taxes` (as above), and `lines`: `id`, `orderItemId`, `quantity`,
`itemName`, `variantName`, `unitPrice`, `modifiers` (`{ name, priceDelta }`), `taxBps`, `gross`,
`discount`, `billDiscount`, `net`.

A change to a bill is broadcast on the location's service channel as `{ kind: "bill", id }`
([orders.md](./orders.md)).

### Errors

Codes are those of the shared table ([README.md](./README.md)). The keys are in `fieldErrors.form`
and need English and Indonesian texts.

| Code          | Key                       | When                                                      |
| ------------- | ------------------------- | --------------------------------------------------------- |
| `conflict`    | `bill.stale`              | An order, the settings or the bill changed. Read again.   |
| `conflict`    | `bill.order.billed`       | An order is already on a bill.                            |
| `conflict`    | `bill.order.cancelled`    | An order is cancelled.                                    |
| `conflict`    | `bill.order.empty`        | An order has no line left to bill.                        |
| `conflict`    | `bill.order.not_sent`     | A line has not been sent to the kitchen.                  |
| `conflict`    | `bill.cancelled`          | The bill is already cancelled.                            |
| `not_found`   | `bill.order.not_found`    | No such order at this location.                           |
| `not_found`   | `bill.location.not_found` | No such location.                                         |
| `not_found`   | `bill.not_found`          | No such bill, or the order is on no open bill.            |
| `forbidden`   | none                      | No permission, or no access to the location.              |
| `unavailable` | none                      | No answer. A change may have happened: read before retry. |

`validation` uses the field names with `bill.org.invalid`, `bill.location.invalid`,
`bill.orders.invalid`, `bill.version.invalid`, `bill.reason.invalid` or `bill.invalid`.

### Tables

`bills`, `bill_orders` and `bill_items` are read only for clients (`pos.use` or `payments.view`, and
the location). `public.create_bill` is for `service_role` only, because it stores amounts computed by
the server. `public.cancel_bill` is called by the member.
