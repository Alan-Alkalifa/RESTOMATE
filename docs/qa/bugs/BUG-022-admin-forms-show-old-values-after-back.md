# BUG-022: Plan editor and platform settings show old values after browser back, and Save writes them back

| | |
|---|---|
| Task ID | M1 platform screens (`/admin/packages/[packageId]`, `/admin/settings`) |
| PR / commit | on `main` (`a3dfb65`); tested on the M2 integration tree, whose admin code is the same |
| Severity | S2: an admin silently undoes a newer change (plan price, maintenance banner, and likewise the other settings). No money is charged on plan prices before M6 |
| Owner (from PLAN 1.1) | REYKI, task B1-T32 |
| Found by / date | DAVIN / 2026-12-14 |
| Environment | local stack, **production build**, Chromium 1440x900 |

## Steps
1. Open a plan (price 10000). Leave with browser BACK.
2. In another session, set the price to 55000.
3. Return with browser FORWARD (or: leave by the Settings link and return with BACK). Press Save without editing.

## Expected
The form shows 55000, and Save keeps it.

## Actual
The form shows 10000 and Save stores 10000. The banner message on `/admin/settings` behaves the same (`NEWER` overwritten by `OLD`). Returning by a link shows the current value.

## Cause (likely)
The hidden screen is restored without reading again; the forms are keyed by the values of that old read. Same family as BUG-020.

## Evidence
```
A by back then forward: form shows 10000, stored 55000  -> after Save, stored 10000
Settings by back then forward: form shows OLD, stored NEWER  -> after Save, stored OLD
```

## Retest (filled after the fix)
| Date | Commit | Result | Regression run on |
|---|---|---|---|
| 2026-12-14 | `ce441fad` (#203; head `ad36a718` changes only the e2e spec) | PASS, production build, desktop and emulated tablet: each setting (signup, banner, currencies, tax presets) and a plan's price changed in a second session, then back by BACK, FORWARD and a link: the new value shows and Save unchanged keeps it. While the re-read is held or offline, no old form is on screen | normal edits save; typed, unsaved text stays within one visit while other cards are saved |
