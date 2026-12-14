# BUG-025: another "Add area" form stacks up on the Areas screen after every change

| | |
|---|---|
| Task ID | MVA-T39 (from MVA-T38 / MVA-T18, `venue/_components/areas-screen.tsx`; same pattern in `stations-screen.tsx`) |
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

## Test
`m2-return.e2e.ts`, "areas: there is one add form after changes" (marked `test.fail` until fixed).

## Retest (filled after the fix)
| Date | Commit | Result | Regression run on |
|---|---|---|---|
| | | | |
