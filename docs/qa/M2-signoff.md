# M2 sign-off (M2-QA-04, MVA-T29)

| | |
|---|---|
| Milestone | M2 Venue and menu |
| Tester | DAVIN |
| Date | 2026-12-14 |
| Tested | `qa-m2-integration-4` (`1a7dfe1`): `main` `cc8e4db` plus every M2 head (#138–#179 stacks, #196), with the tests of #194 (`1f5e065`), #198 (`e8ffdbb`) and #206 (`4db3606`) |
| Environment | **local**: local Supabase stack, production build (`next build`, `next start`, dummy values for outside services), Chromium. `desktop` 1440x900 and **emulated** `tablet` 1280x800 touch. No physical tablet, phone or printer, no hosted staging. Never production |

## Verdict

**PASS (local).** Every PLAN §6.4 line and the phase exit pass, and no S1 or S2 bug is open. Open bugs: S4 (BUG-018, BUG-023, BUG-024, BUG-026) and S3 (BUG-027).

**Before Close: CI's E2E job does not finish on the M2 tree.** The job stops at 25 minutes (`ci.yml`). On #198 (`c6647de`, based on `qa-m2-integration-4`) it was cancelled after about 234 of 296 tests, and #206's E2E was cancelled the same way. `main` already takes about 22 minutes, and the menu specs of #206 add much more, so E2E will not complete on `main` after Close as the job stands. ALAN has assigned sharding it (B1-T35, ADIT); Close waits on that. This is a CI limit, not a product bug; nothing below rests on a CI run.

In the cancelled #198 run, all 8 venue tests passed, BUG-017 included (its `test.fail` mark is removed). The B1-T27 long plan name test failed twice on tablet; the error text was lost with the cancel, and it passed in the full local run above. It waited for "Plan saved.", which only flashes after a save that changes a value (BUG-026, S4, on `main`); that is the likely cause, inferred, and the test is fixed in #211.

**Final retest, 2026-12-15** (heads #168 `a0870c4` to #179 `0bdf8ef` on `main` `b400062`): production build, new item, edit item, item editor, Locations add and return, tables and Availability 14 of 14 PASS; `next dev`, Locations return and Availability PASS with no stall, item editor PASS with no prerender error, tables FAIL on both profiles because a second table added before the list was re-read landed on the first (BUG-027, S3). The CI trial on #210 with these heads is green.

## Acceptance lines

Reports: [isolation](M2-isolation-report.md) (#194), [venue](M2-venue-report.md) (#198), [menu](M2-menu-report.md) (#206). The first two reports are on their own PRs and were written on earlier trees; their tests were run again on the tree above.

PRs (head): T18 #169 `130ac55` · T19 #170 `de61778` · T20 #171 `8e48da2` · T21 #174 `791b2af` · T22 #175 `583c069` · T23 #176 `6e382b3` · backend #139 `0fa9ff4` (menu schema), #141 `f6eab51` (overrides), #142 `ae8ba7c` (areas), #145 `d6bf527` (menu actions), #147 `da5688f` (images), #150 `8fdc001` (tables), #154 `4df0902` (QR tokens).

| Line | Verdict | Evidence | PRs |
|---|---|---|---|
| 4.1.US1 Create categories, items, variants and modifier groups | PASS | `m2-menu` "authoring: category, item with tax, tags, variants, a modifier group and an image" | #139, #145, #174, #175 |
| 4.1.US2 One menu across locations, price or availability per location | PASS | `m2-menu` "location prices and hiding inherit from the menu; a cashier only marks sold out"; `menu_overrides` pgTAP | #141, #176, #196 |
| 4.1.1 Name, description, image, price, tax rate, variants, modifier min/max, dietary tags, published flag | PASS | "authoring" (all but description; image type and size refused, upload, replace, remove); `menu_schema`, `menu_actions`, `menu_images` pgTAP. **Description** is not asserted by a committed test: checked for this sign-off on screen, stored and shown again (probe below) | #139, #145, #147, #175 |
| 4.1.2 Per-location overrides for price, availability and sold out | PASS | "location prices and hiding"; `m2-menu-midnight` (sold out ends at the location's local midnight, 4.2 to 5 s after it on a production build); `menu_overrides` pgTAP | #141, #176 |
| 4.1.4 Reorder categories and items by drag and drop | PASS | `m2-menu` "order by keyboard and by drag, publish, archive and restore" | #145, #174 |
| 4.7.US2 A manager downloads and prints QR codes for every table | PASS | `m2-venue` walkthrough, as the owner: downloaded PNG and printed A4 sheet and table tents decode to each table's URL. **As a Manager** (probe below): download, opening the A4 print sheet, and regenerate work | #154, #171 |
| 4.7.1 Each table has its own code; codes can be regenerated | PASS | `m2-venue` walkthrough: distinct codes; after regenerate the old token no longer resolves and the new one does; `qr_tokens` pgTAP | #154, #171 |
| 4.10.1 Floor plan per area with drag-and-drop placement | PASS | `m2-venue` walkthrough: drag by finger (tablet) or mouse (desktop), saved and kept after reload; offline save fails without losing the layout | #150, #170 |
| 4.11.1 Create, rename, reorder and disable areas per location | PASS | Create and reorder: `m2-venue`; rename: `m2-return` "areas"; one add form: `m2-return` BUG-025 tests; per location and disable: `areas`, `qr_tokens` pgTAP. **Disable and enable on screen** are not in a committed test: checked for this sign-off (probe below) | #142, #169 |
| 4.11.2 Tables belong to exactly one area | PASS | `tables` pgTAP (one required area in the same location); `m2_isolation` (another restaurant's area refused) | #150 |
| Exit: locations, a full menu, a floor plan and printable QR codes | PASS | Shown by the walkthroughs together (`m2-venue`: locations, floor plan, QR; `m2-menu`: authoring, location prices, sample data). No single test builds all four in one restaurant | #168–#179 |

**Probe.** A temporary spec, not committed, run for this sign-off on both profiles (6 of 6 passed): the item description is stored and shown again; an area is disabled (its table's QR code stops resolving) and enabled again (resolves); a Manager downloads both tables' PNGs, opens the A4 print sheet and regenerates a code.

M2 QA tasks: isolation and limits (M2-QA-01) PASS, venue (M2-QA-02) PASS, menu (M2-QA-03) PASS.

## Runs on the tested tree

| Run | Result |
|---|---|
| pgTAP, freshly reset database | 40 files, 2164 tests, PASS, no `todo` |
| Unit tests | 1828 passed, 34 skipped |
| Playwright, menu specs (`m2-menu`, `m2-menu-midnight`, `m2-return`) | 37 passed, 1 skipped (desktop live-midnight: no midnight near enough then; passed on tablet) |
| Playwright, all other specs | 294 committed tests passed, 12 skipped, 4 failed (below) |

The 4 failures, none a product bug:

- 2: `m2-venue` BUG-017, desktop and tablet: "expected to fail, but passed" (the fix is in). The mark is now removed (`c6647de`), and the test's first click is repeated until saved, because it could land before hydration under `next dev`: 4 of 4 passed on the fixed screen, 2 of 2 failed on the unfixed one.
- 2: `onboarding-journey`, desktop and tablet: "Invitation sent." did not appear. My production-build server was set to send real mail with a dummy key and the send was refused (403). Run again the way CI serves the app (`next dev`, mail logged): 2 of 2 passed.

Skipped, on each profile: the funnel journey, the typed-before-hydration case, three live rate-limit tests and the timed preview run. They skip themselves in this setup.

## Bug verdicts

| Bug | Sev | Verdict | Checked on |
|---|---|---|---|
| BUG-016 overrides skip location access | S3 | Fixed, PASS | `4d16b8b` (#196); full pgTAP above |
| BUG-017 area moved back is not saved | S3 | Fixed, PASS | `31f4588` (#169, MVA-T37); again on the tested tree |
| BUG-020 item editor overwrites data | S1 | Fixed, PASS on all 8 create and edit screens | MVA-T38: #168 `fc6c8977`, #169 `d2c0076a`, #170 `c8c38e67`, #171 `11b654cf`, #174 `de480294`, #175 `eeb897f8`, #176 `6f232dc8`, #177 `5b43a3c3`; `m2-return` again on the tested tree |
| BUG-021 login keeps the last password | S1 | Fixed, PASS | `00d7b475` (#201), production build |
| BUG-022 admin forms restore old values | S2 | Fixed, PASS | `ce441fad` (#203), production build |
| BUG-025 add form stacks up on Areas | S2 | Fixed, PASS: 5 rounds of add, rename and move on Areas and Stations, click and tap | #169 `130ac55`, #177 `e5daae6` |

## 2-second updates (M2-BE-10)

PASS. From a click on one screen to the realtime message on another: medians 0.24 to 0.43 s, 1.4 s at most in the measured rounds; 0.16 to 0.40 s in the latest run. The admin menu screens then repaint with `router.refresh`, which renders the whole page again: 1.8 to 3.0 s median in the measured rounds (1.4 to 2.5 s in the latest run), often over 2 s and worse under load. Accepted for M2 as a known limit of the admin screens (PLAN §14). 4.1.3 (POS and customer site) is an M4 line: it is not met by this approach and is to be measured there on hosted staging. Details in the menu report.

## Carried to M3

| Item | Severity | Where |
|---|---|---|
| BUG-018 "Could not validate `instant`" in dev and CI server logs on redirect or 404 | S4 | B1-T29 |
| BUG-023 onboarding wizard saves old values | S4 | B1-T33 |
| BUG-024 platform settings "Saved." vanishes | S4 | B1-T34 |
| BUG-026 plan editor "Plan saved." vanishes after a change (same cause as BUG-024; write-up in #211) | S4 | B1-T34 |
| `next dev` only: one extra re-read on first mount (#175 note); on a slow machine this was seen to stall Locations return and Availability for minutes (REYKI, T39 dev run), cause not confirmed; production unaffected; B1-T32's `FreshOnReturn` copy may fix it at Close. Not reproduced by QA | dev only | Carried to M3; adopt B1-T32's copy at Close; ALAN checks again after Close |
| BUG-027 a table added right after another lands on top of it (write-up in #206) | S3 | suggested: M3, REYKI |
| Optimistic concurrency: refuse a save when the record changed since it was opened (needs a contract change) | open decision | M3 Plan |

## Seen, not filed

- The production server log showed `Date.now()` "while prerendering" errors for `/invite/accept`, raised inside the Arcjet library while my dummy Arcjet settings made every check fail. The accept tests passed. Not investigated, and not known to happen with a real key: worth a look at the staging log in M2-CL-01.
- Local Auth returned 500 "database error on committing or rolling back transaction: timeout" at sign-in or test-restaurant creation a few times during M2 QA on this small machine; reruns passed.

## Not covered

- **A real 10" tablet**, and scanning a printed sheet with a phone: the project owner's check.
- **Hosted staging**: ALAN checks it at Close (M2-CL-01). Nothing here was run on hosted Supabase or a Vercel preview.
- The customer page behind a table's QR code (M4).
- Deleting a category or modifier group that is in use, on screen (pgTAP covers the refusal); reordering variants and groups on screen (unit and pgTAP only); the reconnecting state after a dropped connection (unit tests only).
- Accepting an invitation from a delivered email.
