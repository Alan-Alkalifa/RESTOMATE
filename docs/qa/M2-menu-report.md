# M2 menu report (M2-QA-03, MVA-T28)

Date: 2026-12-14. Tester: DAVIN. Tree: `qa-m2-integration-4` = `main` (`cc8e4db`) plus every M2 head, including #169 `130ac55`, #177 `e5daae6`, #179 `bc89031` and #196 (MVA-T36). Environment: local Supabase stack; the app as a **production build** (`next build`, `next start`, dummy values for outside services) and under `next dev`; Chromium. Desktop 1440x900 and **emulated** 1280x800 touch tablet. No physical tablet or staging. Never production.

## Verdict

**PASS.** No S1 or S2 bug found by this task is open. BUG-023 and BUG-024 (both S4) are planned for M3.

- BUG-020 (S1, item editor overwrites data): fixed by MVA-T38, retest PASS on all 8 create and edit screens.
- BUG-025 (S2, the add form stacks up on Areas): fixed by MVA-T39, retest PASS.
- M2-BE-10 ("a subscriber sees a change within 2 seconds"): PASS.
- Known limit, not a fail (ALAN): the admin screen repaints about 1.4 to 3.0 s after a change, because it re-reads the whole page (`router.refresh`). PLAN 4.1.3 is an M4 line, measured on the POS and customer screens on hosted staging.
- Found by the side check in closed phases and since handled: BUG-021 (S1) and BUG-022 (S2), retests PASS; BUG-023 (S4, M3).

## Rules

| Rule | Test | Result |
|---|---|---|
| Categories, items, variants, one default, tax, dietary tags | `m2-menu.e2e.ts` authoring; `menu_actions`, `menu_schema` pgTAP | PASS |
| Modifier min and max | authoring (screen refuses max under min); `menu_schema`, `menu_actions` pgTAP | PASS |
| Image type and size; a fake PNG; upload, replace, remove | authoring; `menu_images` pgTAP | PASS: one stored object per item, served as `image/png` |
| Image tenant scope | `menu_images` pgTAP; `m2-isolation.e2e.ts` (MVA-T26) | PASS |
| Editing items | "adding a second item", "reopening an item" | PASS since MVA-T38 |
| Every create and edit screen: a second add is empty; return shows stored values | `m2-return.e2e.ts`: locations, areas, tables, QR codes, categories, item editor and groups, location prices, stations | PASS (BUG-020 retest) |
| Areas and Stations keep one add form through 5 rounds of add, rename and move | `m2-return.e2e.ts` | PASS since MVA-T39 |
| Overrides and inheritance, hidden here, draft not shown as hidden | "location prices and hiding"; `menu_overrides` pgTAP | PASS |
| Cashier marks sold out, can't change prices or the menu | "location prices and hiding" | PASS |
| Sold out resets at the location's local midnight | `m2-menu-midnight.e2e.ts`; `menu_overrides` pgTAP | PASS, measured below |
| Reorder by keyboard and by drag; publish, archive, restore | "order by keyboard and by drag" | PASS for categories and items; variant and group order is covered by unit tests and pgTAP only |
| M2-BE-10: a subscriber sees a change within 2 s | "another open screen is told" | PASS: message 0.24 to 0.43 s median, 1.4 s at most. Screen repaint is slower (known limit, below) |
| Sample data runs once and respects the table limit; checklist | "sample data"; `sample_data` pgTAP | PASS: a second tab gets "added before"; "4 of 6 tables" on a nearly full plan; checklist 3 of 5 |

## Midnight, measured

A location was given a timezone whose real midnight was minutes away; nothing touched the open screen and nothing was written.

| Build | Timezone, midnight | Back on sale after |
|---|---|---|
| `next dev` | `Asia/Anadyr`, 12:00 UTC | 18 s |
| production build | `Antarctica/Macquarie`, 13:00 UTC | 5.0 s |
| production build, tree with MVA-T39 (tablet) | a midnight minutes away | 4.2 s |

The other location stayed sold out. The live test skips itself unless a midnight is near (`E2E_MIDNIGHT_WAIT_MIN`, default 6); a stored-date test on two calendars always runs.

## 2-second updates, measured (production build)

Click on one screen to the change visible on another: sold out, location price, unpublish.

| Round | Readings | Median | Range | Over 2 s |
|---|---|---|---|---|
| A | 16 | 1.98 s | 1.6 to 3.0 | 8 |
| B | 16 | 1.84 s | 1.2 to 2.5 | 2 |
| C (3 repeats, load average about 6) | 48 | about 2.7 s | 1.7 to 5.2 | 43 |
| D (3 repeats, desktop, load about 6) | 24 | 2.98 s | 2.0 to 4.9 | 24 |

Where the time goes (round D): realtime message 0.43 s median after the click (0.24 s in A and B, never over 2 s); the re-read is sent 0.19 s later; painting takes another 2.3 s median (1.6 to 4.0). Delivery meets M2-BE-10; re-rendering the whole page (`router.refresh`) is what makes the screen slower. Local times swing with machine load; hosted staging was not measured.

With MVA-T38 (four repeats over both profiles): every message 0.19 to 0.81 s. One earlier tablet reading under load was 3.2 s.

Latest run (tree with MVA-T39, one pass on each profile): messages 0.16 to 0.40 s; screen repaint 1.4 to 2.5 s.

## Runs and environment notes

The last full run was on the tree named above, production build, both profiles: 37 passed, 1 skipped (the desktop live-midnight test, because no timezone reached midnight within its wait then; the tablet run of it passed). pgTAP on a freshly reset database from that tree: 39 files, 1892 tests, all pass (the isolation tests of #194 are not in this tree). In the targeted BUG-025 run just before, one desktop stations test stopped at sign-in with the Auth error below and passed on rerun.

In an earlier run, four tablet tests of the return suite first stopped at sign-in or test-restaurant creation: the local Auth service returned 500 "database error on committing or rolling back transaction: timeout" (load about 6 on a small machine). All four passed on rerun.

One earlier signup (during the #201 retest, `next dev`) answered 200 and sent its email, but no account was saved; not seen again.

## Not covered

- A real tablet; hosted staging.
- The menu tests under `next dev` (only partly run before the MVA-T38 change).
- Deleting a category or modifier group that is in use, on screen (pgTAP covers the refusal).
- The reconnecting state after a dropped connection, in a browser (unit tests only).
- Search and filter beyond "Archived".

## Other results in this PR

- BUG-015 retest PASS (#191, #197). BUG-017 retest PASS on `31f4588`, button and drag, desktop and tablet (recorded in #198).
- Found: BUG-019 (S3, fixed with #201), BUG-020 (S1, fixed, MVA-T38), BUG-021 (S1, fixed, #201), BUG-022 (S2, retest PASS, #203), BUG-023 (S4, B1-T33), BUG-024 (S4, B1-T34), BUG-025 (S2, fixed, MVA-T39, retest PASS).
