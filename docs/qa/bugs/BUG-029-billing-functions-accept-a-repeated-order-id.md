# BUG-029: The billing functions accept a repeated order id, the contract says they refuse it

|                       |                                                                                                        |
| --------------------- | ------------------------------------------------------------------------------------------------------ |
| Task ID               | M3-BE-01 order schema (SMS-T01), `private.lock_orders_for_billing` and the two others                  |
| PR / commit           | #222 `100bbe2`                                                                                         |
| Severity              | S4: the order is handled once; only the contract (`docs/contracts/orders.md`) is wrong or the check is |
| Owner (from PLAN 1.1) | ADIT                                                                                                   |
| Found by / date       | DAVIN / 2026-12-15                                                                                     |
| Environment           | local stack, pgTAP                                                                                     |

## Steps

`select private.lock_orders_for_billing(array[<id>, <id>]);`

## Expected

`ORDER_NOT_FOUND` ("also a repeated id").

## Actual

The order is locked; no error.

## Cause

The count of orders found is compared with `count(distinct ...)` of the ids, so a repeat cancels out.

## Evidence

`m3_order_schema_check.test.sql`, "a repeated id is refused, as the contract says" (marked TODO), run on the lock function; unlock and complete use the same comparison (read in the code). CARLO builds on this contract, so fix the check or the sentence.

## Retest (filled after the fix)

| Date | Commit | Result | Regression run on |
| ---- | ------ | ------ | ----------------- |
|      |        |        |                   |
