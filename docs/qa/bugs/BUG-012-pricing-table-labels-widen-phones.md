# BUG-012 (S3, CLOSED 2026-12-07): the pricing page is still wider than a phone: the table's hidden "Included" labels escape the scroll wrapper

| | |
|---|---|
| Task ID | M1-FE-01 Marketing (`apps/web/app/_marketing/_pages/pricing.tsx`, the comparison table wrapper at line 137; found after MSA-T32 / #129 `fd79dbc`, still present at #131 `f0e0ce9`) |
| Severity | **S3**: the page works, but it fails WCAG 2.1 AA 1.4.10 Reflow on `/pricing` and `/id/pricing`, which is the "Done when" of M1-QA-03. It is the same criterion as BUG-010 and keeps M1 open. |
| Owner (PLAN 1.1) | REYKI |
| Found by / date | DAVIN / 2026-12-07 (M1-QA-03 retest; CI E2E run 47728940471 shows the same two pages failing) |
| Environment | local `next dev` (also CI); Chromium; widths 320, 360, 375, 390; English and Indonesian; desktop and tablet projects |

## Steps
1. Open `/pricing` (or `/id/pricing`) in a window 320 to 390 px wide.
2. Swipe sideways.

## Expected
The page is exactly as wide as the window. The comparison table scrolls inside its own region (it does: `div.overflow-x-auto`, `role="region"`, focusable).

## Actual
The document is 534 px wide (517 px in Indonesian) at every phone width, so the whole page scrolls sideways.

Cause, measured: each table cell holds a visually hidden label (`span.sr-only`, "Included" / "Not included"). `.sr-only` is `position: absolute`. The scroll wrapper is `position: static`, so it is not the labels' containing block and does **not** clip them. They sit where their cell is, past the right edge, and widen the document. The table itself, the header and the cells are all correctly inside the scroller.

```
width 320..390, /pricing      scrollWidth 534   (fits after the change below: = window width)
width 320..390, /id/pricing   scrollWidth 517   (fits after: = window width)
offenders outside any clipping box: span.sr-only right=385, right=534 (and 379 for "Not included")
```
Quick check that proves it, no code change: adding `position: relative` to `div.overflow-x-auto` in the browser makes `scrollWidth` equal to the window width at 320, 360, 375 and 390 px, in both languages. So the fix is probably one class (`relative`) on the wrapper at `pricing.tsx:137`; the owner decides.

Why it was not seen earlier: REYKI's local run reported the page passing; my first test also missed it (it treated anything inside a scroller as safe). The test now treats an absolutely positioned element as clipped only when the scroller is its containing block or inside it, and prints the offending spans.

Failing tests: `public-qa.e2e.ts`, "reflow ..." for `/pricing [en]` and `/id/pricing [id]` at 320, 360, 375 and 390 px (16 runs over desktop and tablet).

## Retest (filled after the fix)
| Date | Commit | Result | Regression run on |
|---|---|---|---|
| 2026-12-07 | `e5f51e6` (fix: #132 `e5f51e6`) | **Fixed.** `/pricing` and `/id/pricing` fit the window at 320, 360, 375 and 390 px with the seeded plans, desktop and tablet (`public-qa` reflow, 144 of 144; the test would name any absolutely positioned element that escapes a scroller). | pricing matches the database (6 of 6), axe on both pricing pages at every width |
