# BUG-027: A table added right after another is placed on top of it

| | |
|---|---|
| Task ID | M2-FE-03 floor plan (MVA-T19, #170), `venue/_components/floor-plan-screen.tsx` |
| PR / commit | M2 heads up to #179 `0bdf8ef` on `main` `b400062` |
| Severity | S3: the first table disappears under the second and can't be clicked until the second is dragged away. Nothing is lost |
| Owner (from PLAN 1.1) | REYKI |
| Found by / date | DAVIN / 2026-12-15 |
| Environment | local stack, `next dev` on a slow machine, Chromium, 1440x900 and 1280x800 touch |

## Steps
1. Open the floor plan of an area with no tables.
2. Add table T1.
3. As soon as the dialog closes, add table T2, before the plan has been read again.

## Expected
T2 is placed beside T1.

## Actual
Both are saved at the same position (500, 500). T2 covers T1. 2 of 2 under `next dev`. In the production-build runs T2 was placed beside T1 (350, 500): not reproduced there.

## Cause (read in the code, not proven)
The new table's place is `freeSpot()` of the tables on screen (`placeAt`). Until the re-read arrives, that list lacks the table just added. A slow connection in production could do the same; not tried.

## Evidence
`m2-return.e2e.ts`, "tables: a second add starts empty": the click on "T1, 2 seats" is retried until the test times out, "`T2` ... intercepts pointer events"; `public.tables` shows both at (500, 500).

## Retest (filled after the fix)
| Date | Commit | Result | Regression run on |
|---|---|---|---|
| | | | |
