# BUG-023: The setup wizard can save an older tax over a newer one

| | |
|---|---|
| Task ID | M1 onboarding wizard (`(onboarding)/_components/wizard.tsx`) |
| PR / commit | on `main` (`a3dfb65`) |
| Severity | S4: needs a second session changing the location while the first setup is open |
| Owner (from PLAN 1.1) | REYKI, task B1-T33 |
| Found by / date | DAVIN / 2026-12-14 |
| Environment | local stack, production build, Chromium 1280x800 touch |

## Steps
1. New restaurant: save the location step with tax 10.
2. In another session, set the location's tax to 25%.
3. Press Back in the wizard, then Save and continue.

## Expected
The newer tax is shown, or kept.

## Actual
The field still shows 10 and saving stores 1000 bps over 2500. Browser BACK then FORWARD (the URL stays the wizard's) does the same.

## Cause
By design the answers live in the wizard's state ("Going back keeps every answer"), read once. Not the same cause as BUG-020.

## Retest (filled after the fix)
| Date | Commit | Result | Regression run on |
|---|---|---|---|
