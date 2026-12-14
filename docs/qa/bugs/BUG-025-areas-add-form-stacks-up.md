# BUG-025: another "Add area" form stacks up on the Areas screen after every change

| | |
|---|---|
| Task ID | MVA-T39 (from MVA-T18, `venue/_components/areas-screen.tsx`; same pattern from MVA-T24 in `stations-screen.tsx`) |
| PR / commit | #169 `d2c0076a`, #177 `5b43a3c3` |
| Severity | S2: a main setup screen visibly breaks on ordinary use; no data lost, a reload clears it |
| Owner (from PLAN 1.1) | REYKI |
| Found by / date | DAVIN / 2026-12-14 |
| Environment | integration tree of the M2 heads, local stack, production build, desktop 1440x900 and tablet 1280x800 (emulated) |

## Steps
1. As the owner, open `/app/<slug>/venue`.
2. Add areas "One", "Two", "Three".
3. Rename one, then move one up.

## Expected
One "New area name" field with one "Add area" button.

## Actual
One more copy of the form after each change: 1, 2, 3, 4 after a rename, 5 after a move. One copy's button can stay spinning. A reload shows one again. Stations did not multiply in the same steps.

## Cause (read in the code)
`AddAreaForm` and `AreasList` are siblings with the same `key={signature}` (`areas-screen.tsx` about lines 94 and 116). `stations-screen.tsx` (about 120 and 146) has the same duplicate keys.

The keys date from the original Areas and Stations commits (`9441488`, `3e6dea4`), not from the BUG-020 fix (noted by REYKI, checked in git). The Stations pair was never seen to collide, so its change is a safeguard.

## Test
`m2-return.e2e.ts`, "one add form through five rounds of add, rename and move", for areas and for stations.

## Retest (filled after the fix)
| Date | Commit | Result | Regression run on |
|---|---|---|---|
| 2026-12-14 | #169 `130ac55`, #177 `e5daae6` (tree with every M2 head up to #179 `bc89031`) | PASS: Areas and Stations each keep one add form and list each row once through 5 rounds of add, rename and move; production build, desktop (click) and tablet (tap) | full menu e2e: 37 passed, 1 skipped; pgTAP 39 files, 1892 tests |
