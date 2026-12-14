# BUG-026: "Plan saved." on the plan editor vanishes at once when a value changed

| | |
|---|---|
| Task ID | M1 platform plans (`/admin/packages/[packageId]`); same cause as BUG-024, so it fits B1-T34 |
| PR / commit | on `main` `cc8e4db` |
| Severity | S4: the change is saved and the form shows it, but the confirmation only flashes |
| Owner (from PLAN 1.1) | REYKI |
| Found by / date | DAVIN / 2026-12-14 |
| Environment | local stack, production build, Chromium 1440x900 and 1280x800 touch |

## Steps
1. Sign in as a platform admin and open a plan.
2. Flip "Show on the pricing page", press Save changes (confirm if asked).
3. Press Save changes again without changing anything.

## Expected
"Plan saved." stays on screen after both.

## Actual
After step 2 it appears and is gone within 4 s. After step 3 it stays. 6 of 6 changed and 6 of 6 unchanged saves (3 of each per profile).

## Cause (read in the code)
The form is keyed by the saved values (`<PackageForm key={JSON.stringify(pkg)}>`), so a changed value remounts it and drops its "saved" state.

## Effect on tests
The B1-T27 long plan name test waited for this line in its cleanup after a changed save. It can miss it and time out after 60 s. It now waits for the save's reply.

## Retest (filled after the fix)
| Date | Commit | Result | Regression run on |
|---|---|---|---|
| | | | |
