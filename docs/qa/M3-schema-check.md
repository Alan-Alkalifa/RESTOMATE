# M3-QA-00: order schema early check (SMS-T02)

**PASS.** M3-BE-01 (#222, head `100bbe2`) keeps its promises for snapshots, voids, deletes, order numbers, payment and tenant isolation. No S1 or S2 bug. Two small guard and contract gaps are open: BUG-028 (S3) and BUG-029 (S4). The migration is not on `main` yet, so both are cheapest to fix before the merge.

Checked 2026-12-15, local stack after `supabase db reset`.

## Runs

- `supabase test db`: 42 files, 2329 tests, PASS. Three assertions are marked TODO for BUG-028 and BUG-029.
- `supabase/tests/m3_order_schema_check.test.sql` (new, 48 tests), beside ADIT's `orders_schema.test.sql`.
- `supabase/tests/tenant_isolation.test.sql`: `orders`, `order_items`, `order_item_modifiers` and `order_events` added to `pg_temp.tenant_tables()`, with a row per tenant: tenant A against B, B against A, an outsider and anon.
- Two-session checks with parallel `psql` (pgTAP has one session; scripts not committed).

## What was checked

| Area                   | Result                                                                                                                                                                                                                                                                                           |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Snapshots              | PASS. After renaming, repricing, re-taxing and archiving the item, removing its variant and modifier, and changing the location's tax rate and the station's name, the order is unchanged                                                                                                        |
| Voids                  | PASS. Reason required (not blank); a voided order must be cancelled; voiding changes no name or amount; a member who voided can't be deleted                                                                                                                                                     |
| No deletes             | PASS (ADIT's tests, rerun); deleting the organization still removes everything                                                                                                                                                                                                                   |
| Order numbers          | PASS. Restart at local midnight in Asia/Jakarta, Asia/Jayapura and America/New_York, also across the clock change. 60 parallel orders on two locations got 1 to 30 each. A second order waited for an open one and, after its rollback, left no gap                                              |
| Billing lock           | PASS except BUG-028 and BUG-029. A line added while a lock was uncommitted was refused                                                                                                                                                                                                           |
| Sending a billed line  | PASS. Only `sent_at` and `station_id`, only once; quantity, note, void, unsend and a second send are refused                                                                                                                                                                                     |
| Payment and completion | PASS. A paid order completes when served; an unpaid served order stays served; a table needs cleaning only when none of its orders is open; two orders served at once by two sessions leave it `needs_cleaning`; a repeated payment changes nothing; a paid order can't be unlocked or cancelled |

## For the later tasks (not bugs in BE-01)

- A void can be undone by an update (run: it succeeds), and `voided_by` may be empty. M3-BE-04's functions are the only writers, so they decide this.
- A voided line can still be marked as sent (read in the code, not run): M3-BE-05 must leave voided lines off tickets.
- Cancelling the last open order of a table does not set `needs_cleaning` (stated in #222, for M3-BE-04 / 07).

## Not covered

Realtime (M3-BE-08), status transitions (M3-BE-02) and any app code: #222 has no screens or actions.
