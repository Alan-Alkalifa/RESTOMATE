# BUG-017: Moving an area and straight back again shows the new order but keeps the old one

| | |
|---|---|
| Task ID | M2-FE-02 Areas (`venue/_components/areas-screen.tsx`, `save()`); found by MVA-T27 M2-QA-02 |
| PR / commit | #169; tested on `main` plus the M2 stack tops, branch `qa-m2-integration` |
| Severity | S3: the screen shows an order that was not saved, with no message; a reload shows the other order. Needs a second move before the first one's re-read arrives, so it takes a slow connection or quick taps |
| Owner (from PLAN 1.1) | REYKI |
| Found by / date | DAVIN / 2026-12-14 |
| Environment | local stack, `next dev`, Chromium, 1280x800 touch profile and desktop |

## Steps
1. Have two areas: Indoor, Terrace.
2. On a slow connection (the test holds the page's re-read for 8 s), press "Move Terrace up" and wait for the save.
3. Press "Move Terrace down" before the list has been re-read.

## Expected
Screen and database both say Indoor, Terrace.

## Actual
The screen says Indoor, Terrace. The database says Terrace, Indoor. No error is shown.

## Cause (read in the code)
`save(next)` returns early when `next` equals `serverOrder`, which is the order from the last render's props. Until the refresh arrives, that is the order from before the first move, so moving back looks like "no change" and no call is made. The same applies to dragging back.

## Evidence
`apps/web/e2e/m2-venue.e2e.ts`, "areas: moving one up and straight back down ... (BUG-017)", marked `test.fail` until fixed. With the mark removed:
```
Error: expect(received).toBe(expected)
Expected: "Indoor,Terrace"
Received: "Terrace,Indoor"
```

## Retest (filled after the fix)
| Date | Commit | Result | Regression run on |
|---|---|---|---|
| 2026-12-14 | `31f4588` (#169, MVA-T37) | PASS: moving an area down and back saves, by button and by drag, desktop and emulated tablet, with the page's re-read held 8 s (4 of 4) | reorder by button and drag |
