# BUG-028: A modifier can be moved off a sent or billed line

|                       |                                                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Task ID               | M3-BE-01 order schema (SMS-T01), `private.guard_order_item_modifier`                                                     |
| PR / commit           | #222 `100bbe2`                                                                                                           |
| Severity              | S3: changes what a sent or billed line holds and costs. No client can write these tables and no function does this today |
| Owner (from PLAN 1.1) | ADIT                                                                                                                     |
| Found by / date       | DAVIN / 2026-12-15                                                                                                       |
| Environment           | local stack, pgTAP                                                                                                       |

## Steps

1. As the database owner (as a `security definer` function would), take a modifier of a sent line, or of a line on a billed order.
2. `update public.order_item_modifiers set order_item_id = <an unsent line of an unlocked order>`.

## Expected

`ORDER_FROZEN` for a sent line, `ORDER_LOCKED` for a billed order.

## Actual

The update succeeds. The billed or sent line loses the modifier and its price.

## Cause

The guard checks only the new `order_item_id`. On update it should also check the old line (or refuse changing `order_item_id`).

## Evidence

`supabase/tests/m3_order_schema_check.test.sql`, "nor moved off the sent line" and "nor off a billed order" (marked TODO): "caught: no exception". Remove the `todo` line with the fix.

## Retest (filled after the fix)

| Date | Commit | Result | Regression run on |
| ---- | ------ | ------ | ----------------- |
|      |        |        |                   |
