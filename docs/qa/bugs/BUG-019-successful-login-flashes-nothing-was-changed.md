# BUG-019: A successful login or password reset flashes "We couldn't reach the service. Nothing was changed"

| | |
|---|---|
| Task ID | M0/M1 auth forms (`app/(app)/(auth)/_components/use-auth-form.ts`); found during B1-T28 QA. |
| PR / commit | on `main`; seen on #197 (`4f1aea09`), which does not change the file |
| Severity | S3: a false error, on screen for a moment on every successful sign-in and reset, saying nothing changed when it did |
| Owner (from PLAN 1.1) | REYKI, task B1-T30 |
| Found by / date | DAVIN / 2026-12-14 |
| Environment | local stack, `next dev`, Chromium 1280x720, en and id. A production build was not checked |

## Steps
1. Log in with a correct password, or save a new password on `/reset-password`.

## Expected
The next page, with no error.

## Actual
For a moment before the redirect the form shows the `error.unavailable` banner with "Try again". The login or new password did take effect. 3 of 3 logins and 3 of 3 resets.

## Cause (read in the code)
`run()` calls the Server Action inside `try { ... } catch { setError({ code: "unavailable" }) }`. An action that ends in `redirect()` appears to reject the call on the client, so the success lands in the `catch`.

## Evidence
A `MutationObserver` recording the first visible match of the message:
```
login ok -> /create-restaurant error flashed: {"at":1511,"path":"/login"}
reset ok -> /create-restaurant error flashed: {"at":2028,"path":"/reset-password"}
```

## Retest (filled after the fix)
| Date | Commit | Result | Regression run on |
|---|---|---|---|
