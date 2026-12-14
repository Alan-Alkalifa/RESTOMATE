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
