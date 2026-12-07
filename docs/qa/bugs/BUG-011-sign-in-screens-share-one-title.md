# BUG-011 (S3, CLOSED 2026-12-07): signup, login and forgot-password all have the page title "Restomate"

| | |
|---|---|
| Task ID | M0-FE-06 auth screens (`apps/web/app/(app)/(auth)/**`: `signup`, `login`, `forgot-password`, `reset-password` have no per-page title) |
| PR / commit | found on `msa-t27-public-pages-qa` over #124's head `6b50df6` plus `origin/main` `ac15283` (no product file differs) |
| Severity | **S3**: WCAG 2.1 Level A 2.4.2 Page Titled. A screen-reader user, or anyone with several tabs open, cannot tell the sign-in screens apart. Nothing is broken for a sighted user. |
| Owner (PLAN 1.1) | REYKI |
| Found by / date | DAVIN / 2026-12-06 (M1-QA-03) |
| Environment | local, `next dev`, Chromium |

## Steps
1. Open `/signup`, `/login` and `/forgot-password` and read the browser tab title of each.

## Expected
A title that says what the page is for, as the marketing pages do ("Pricing · Restomate"), for example "Log in · Restomate", "Create your account · Restomate", "Reset your password · Restomate", in both languages.

## Actual
```
/signup           -> <title>Restomate</title>
/login            -> <title>Restomate</title>
/forgot-password  -> <title>Restomate</title>
```
The marketing pages are fine (each has its own title). The test `each sign-in screen has its own title (WCAG 2.4.2)` fails on this and is marked as an expected failure until the fix.

Also noticed, not filed (S4): the English home page title is "Software for restaurants" without the " · Restomate" suffix that every other page, and the Indonesian home page, have.

## Retest (filled after the fix)
| Date | Commit | Result | Regression run on |
|---|---|---|---|
| 2026-12-07 | `e5f51e6` (fix: #130 `299ca15`) | **Fixed.** `/signup`, `/login`, `/forgot-password` are titled "Create your account · Restomate", "Log in · Restomate", "Reset your password · Restomate" (checked in the page source and by the test, both projects, 4 of 4). The English home title now ends in "· Restomate" (the S4 note). | the six marketing titles stay distinct and in both languages (16 of 16) |
