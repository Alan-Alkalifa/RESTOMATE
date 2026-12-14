# BUG-021: After signing out, the login form still holds the previous user's email and password

| | |
|---|---|
| Task ID | M0/M1 auth screens (`app/(app)/(auth)/_components`, `use-auth-form.ts`); found by the MVA-T28 side check |
| PR / commit | on `main` (`a3dfb65`); tested on the M2 integration tree, whose auth code is the same |
| Severity | S1: account access on a shared device |
| Owner (from PLAN 1.1) | REYKI, task B1-T31 |
| Found by / date | DAVIN / 2026-12-14 |
| Environment | local stack, **production build**, Chromium, 1440x900 and 1280x800 touch |

## Steps
1. Log in with email and password.
2. Press Sign out.
3. On `/login`, type nothing and press Log in.

## Expected
An empty form. Nothing of the last person is kept.

## Actual
Both fields are filled with the previous user's email and password, and Log in signs into their account. Browser BACK shows the same. While signed in, the password is still in a hidden input in the DOM. Email and password typed but never sent also survive leaving and returning (by link or BACK), and so do the signup form's name, email and password. A full page load clears them.

## Cause (likely)
Cache Components keeps left screens mounted and hidden; the forms hold their values in React state (`useAuthForm`). Same family as BUG-020.

## Evidence
```
after login, on /app/<slug>: email="…" (hidden), password="<the password>" (hidden)
after sign out, on /login:    email="…", password="<the password>"
pressed Log in without typing: now on /app
```

## Retest (filled after the fix)
| Date | Commit | Result | Regression run on |
|---|---|---|---|
| 2026-12-14 | `00d7b475` (#201) | PASS, production build, desktop and emulated tablet: sign-out from restaurant admin, platform console and invite page; then login by link, BACK and FORWARD: fields empty, "Log in" with nothing typed signs nobody in, `/app` asks to log in. No password left in any input or the DOM after sign-out, login, reset or leaving. Typed-but-unsent signup, forgot and login details gone. Also with the browser's back/forward cache on. Control on `main` `69e85d3`: passwords stay in hidden inputs | normal signup, confirm, login, reset; typed before hydration, after a language switch and after a refused login is kept; offline sign-out stays signed in on the offline banner |
