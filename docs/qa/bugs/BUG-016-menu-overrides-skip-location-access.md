# BUG-016: A member with `menu.manage` can change price, hiding and sold out at a location they don't work at

| | |
|---|---|
| Task ID | M2-BE-07 Overrides (`set_menu_override`, `set_menu_sold_out`); found by MVA-T26 M2-QA-01 |
| PR / commit | #141 (`mva-t07-overrides`); tested on the merged M2 stack tops, branch `qa-m2-integration` |
| Severity | S3: needs a custom role with `menu.manage` and location-restricted staff (Owner and Manager reach every location anyway). The same member may already change the shared base price of every location |
| Owner (from PLAN 1.1) | CARLO (`supabase/migrations/**` for M2-BE-07) |
| Found by / date | DAVIN / 2026-12-14 |
| Environment | local stack, pgTAP |

## Steps
1. Create a custom role with `menu.manage` and give it to a member who works at location A1 only.
2. As that member, call `set_menu_override(A2, item, null, 1, false)` and `set_menu_sold_out(A2, item, null, true)`.

## Expected
`FORBIDDEN`. `docs/contracts/menu.md` section 5 lists "a location the member doesn't work at" under `forbidden`, and MVA-T26 says members without access to a location can't touch its rows.

## Actual
Both succeed. A2 now sells the item at price 1, hidden, and sold out today. The member cannot even read the rows they wrote (`location_menu_overrides` select requires location access).

The permission column of the same contract table (`menu.manage`, or `pos.use` with access to that location) and the migration's header comment read the other way: `menu.manage` is organization-wide. Either the two functions add `has_location_access`, or the contract says so plainly; that is the lead's call.

## Evidence
`supabase/tests/m2_isolation.test.sql`, the two `todo('BUG-016')` assertions:
```
# Failed (TODO) test 31: "no access: set_menu_override on A2 is forbidden"
#                   'ok'
#    doesn't match: '42501%'
# Failed (TODO) test 32: "no access: set_menu_sold_out on A2 is forbidden"
#                   'ok'
#    doesn't match: '42501%'
```

## Retest (filled after the fix)
| Date | Commit | Result | Regression run on |
|---|---|---|---|
| 2026-12-14 | `4d16b8b` (#196, MVA-T36) | **PASS**: a custom `menu.manage` role restricted to one location gets `FORBIDDEN` from both functions elsewhere. Owner, Manager, `menu.manage` at its own location and Cashier sold out are unchanged. Apart from the location check, both function bodies behave as before | full pgTAP on the integration tree plus #196: 2164 tests PASS |
