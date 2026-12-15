# M2 isolation and limits report (M2-QA-01, MVA-T26)

Date: 2026-12-14. Tester: DAVIN. Tree: `mva-t25-sample-data` (#178, `932aa21`) plus this PR. Environment: local Supabase stack, `next dev`, Chromium. Never production.

## Verdict

**PASS** for cross-tenant access and over-limit writes. BUG-016 (S3) is fixed by MVA-T36 (#196) and retested; no open bug from this task.

## Done when

| Line | Result | Evidence |
|---|---|---|
| Cross-tenant reads and writes fail on every new table | PASS | `tenant_isolation.test.sql`: the 12 M2 tables are now in `pg_temp.tenant_tables()` (both directions, anon, outsider, positive control). `m2_isolation.test.sql` section 2: every M2 write RPC with the other restaurant's location or ids |
| Cross-tenant access to `menu-images` fails | PASS | `menu_images.test.sql` (SQL policies); `m2-isolation.e2e.ts` over the Storage API: add, upsert, update and delete by another restaurant and by anonymous leave the file unchanged. The bucket is public to read by design |
| A member without access to a location can't touch its rows | PASS with #196 | Reads hidden and all write paths forbidden. Before #196, `set_menu_override` and `set_menu_sold_out` accepted `menu.manage` without location access ([BUG-016](bugs/BUG-016-menu-overrides-skip-location-access.md)) |
| Over-limit writes fail | PASS | `m2_isolation.test.sql` section 4: tables (create and reactivate), locations, areas (51st), stations (21st); no direct write grant |
| QR tokens of another org or a rotated token don't resolve | PASS at the database | `m2_isolation.test.sql` section 3. `resolve_table_qr` returns the owning restaurant's slug; matching it against the visited host is M4's job (no route calls it yet) |
| Two `reorder_areas` at once: gap-free, duplicate-free | PASS | `m2-isolation.e2e.ts`, two psql sessions, the second proven to have waited; also reorder against `create_area` |
| Two table inserts at the `max_tables` edge | PASS | Same file, two locations so only the organization lock can serialize; also reactivate against create, and two `create_location` at the `max_locations` edge |
| Other restaurant's screens (UI) | PASS | `m2-isolation.e2e.ts` |
| B1-T09, B1-T16 done | PASS | #163, #173 merged |

## Results

- pgTAP, all files: 2135 tests, PASS; 2 are expected failures marked `todo('BUG-016')`.
- Retest with #196 on the integration tree (2026-12-14): 2164 tests, PASS, no `todo`. The BUG-016 assertions now need #196, which is not in this PR's base.
- Sensitivity check: with `areas_select` opened and the table-limit trigger disabled, 6 assertions failed; both restored.
- Playwright `m2-isolation.e2e.ts`: 14 passed (7 on desktop, 7 on the 1280x800 tablet profile)

## Not covered

- Realtime delivery across tenants was checked only at `can_join_menu_channel`, not with two live sockets (MVA-T28, 2-second updates).
- A custom role with `locations.manage` but restricted to some locations can still edit any location of its organization; treated as an organization-level permission.

## Bugs

- [BUG-016](bugs/BUG-016-menu-overrides-skip-location-access.md) (S3, CARLO): fixed by #196, retest PASS.
