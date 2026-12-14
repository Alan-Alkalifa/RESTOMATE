# M2 menu report (M2-QA-03, MVA-T28)

Date: 2026-12-14. Tester: DAVIN. Tree: `qa-m2-integration-2` = `main` plus the M2 stack tops, with #196 (MVA-T36) and REYKI's BUG-017 fix. Environment: local Supabase stack; the app as a **production build** (`next build`, `next start`, dummy values for outside services) and under `next dev`; Chromium. Desktop 1440x900 and **emulated** 1280x800 touch tablet. No physical tablet or staging. Never production.

## Verdict

**Paused.** MVA-T28 stopped on ALAN's order for the closed-phase hotfixes. So far: **FAIL** on one open bug, BUG-020 (S1, the item editor overwrites data, MVA-T38). The other menu rules pass, including M2-BE-10 ("a subscriber sees a change within 2 seconds").

Known limit, not a fail (ALAN): the admin screen repaints 1.8 to 3.0 s (median) after a change, because it re-reads the whole page (`router.refresh`). PLAN 4.1.3 is an M4 line, measured on the POS and customer screens on hosted staging.

The side check also found BUG-021 (S1), BUG-022 (S2) and BUG-023 (S4) in closed phases; they are filed separately, from `main`.

## Rules

| Rule | Test | Result |
|---|---|---|
| Categories, items, variants, one default, tax, dietary tags | `m2-menu.e2e.ts` authoring; `menu_actions`, `menu_schema` pgTAP | PASS |
| Modifier min and max | authoring (screen refuses max under min); `menu_schema`, `menu_actions` pgTAP | PASS |
| Image type and size; a fake PNG; upload, replace, remove | authoring; `menu_images` pgTAP | PASS: one stored object per item, served as `image/png` |
| Image tenant scope | `menu_images` pgTAP; `m2-isolation.e2e.ts` (MVA-T26) | PASS |
| Editing items | "adding a second item", "reopening an item" (marked `test.fail`) | **FAIL**: BUG-020 |
| Overrides and inheritance, hidden here, draft not shown as hidden | "location prices and hiding"; `menu_overrides` pgTAP | PASS |
| Cashier marks sold out, can't change prices or the menu | "location prices and hiding" | PASS |
| Sold out resets at the location's local midnight | `m2-menu-midnight.e2e.ts`; `menu_overrides` pgTAP | PASS, measured below |
| Reorder by keyboard and by drag; publish, archive, restore | "order by keyboard and by drag" | PASS for categories and items; variant and group order is covered by unit tests and pgTAP only |
| M2-BE-10: a subscriber sees a change within 2 s | "another open screen" | PASS: message 0.24 to 0.43 s median, 1.4 s at most. Screen repaint is slower (known limit, below) |
| Sample data runs once and respects the table limit; checklist | "sample data"; `sample_data` pgTAP | PASS: a second tab gets "added before"; "4 of 6 tables" on a nearly full plan; checklist 3 of 5 |

## Midnight, measured

A location was given a timezone whose real midnight was minutes away; nothing touched the open screen and nothing was written.

| Build | Timezone, midnight | Back on sale after |
|---|---|---|
| `next dev` | `Asia/Anadyr`, 12:00 UTC | 18 s |
| production build | `Antarctica/Macquarie`, 13:00 UTC | 5.0 s |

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

## Not covered

- A real tablet; hosted staging.
- A complete run of the menu tests under `next dev` (stopped when the task was paused).
- Deleting a category or modifier group that is in use, on screen (pgTAP covers the refusal).
- The reconnecting state after a dropped connection, in a browser (unit tests only).
- Search and filter beyond "Archived".

## Other results in this PR

- BUG-015 retest PASS (#191, #197). BUG-017 retest PASS on `31f4588`, button and drag, desktop and tablet (recorded in #198).
- New: BUG-019 (S3, B1-T30), BUG-020 (S1, MVA-T38), BUG-021 (S1, B1-T31), BUG-022 (S2, B1-T32), BUG-023 (S4, B1-T33).
