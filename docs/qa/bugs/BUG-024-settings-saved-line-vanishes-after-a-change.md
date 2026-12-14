# BUG-024: "Saved." on platform settings vanishes at once when the value changed

| | |
|---|---|
| Task ID | M1 platform settings (`/admin/settings`) |
| PR / commit | on `main` `69e85d3`; the same on #203 (`ce441fad`) |
| Severity | S4: the change is saved and the form shows it, but the confirmation only flashes |
| Owner (from PLAN 1.1) | REYKI, task B1-T34 (M3) |
| Found by / date | DAVIN / 2026-12-14 |
| Environment | local stack, production build, Chromium 1440x900 |

## Steps
1. Sign in as a platform admin and open `/admin/settings`.
2. Flip "Allow new signups" and press Save.
3. Press Save again without changing anything.

## Expected
"Saved." stays on screen after both.

## Actual
After step 2 it shows for a moment and disappears. After step 3 it stays. 3 of 3 changed saves and 2 of 2 unchanged, on `main` and on #203.

## Cause (read in the code)
Each card is keyed by its stored value (`settings/page.tsx`), so a changed value remounts the card and drops the "saved" state.

## Retest (filled after the fix)
| Date | Commit | Result | Regression run on |
|---|---|---|---|
| | | | |
