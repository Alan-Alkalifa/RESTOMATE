# BUG-014: A slow signup says "Nothing was changed", but the account is created

| | |
|---|---|
| Task ID | M0-BE-20 Auth actions (the fix will be a B1 task that ALAN plans) |
| PR / commit | main bc9c73c |
| Severity | S3 wrong message; the account is created and the confirmation email is sent |
| Owner (from PLAN 1.1) | CARLO (`lib/actions/auth`, `lib/supabase/fetch`) |
| Found by / date | DAVIN / 2026-12-14 |
| Environment | local stack, `signup` action, visitor; first seen in Chromium on `next dev` |

## Steps
1. Make Supabase Auth take more than 2.5 s to answer `POST /auth/v1/signup` (a cold stack or slow mail server does it; below, a local proxy holds the reply for 3 s).
2. Sign up with a new address.
3. Sign up again with the same address.

## Expected
The visitor is not told that nothing changed when the account may exist. For example: "Check your email", or a message that says the request may have gone through and to check the inbox before trying again.

## Actual
The action returns `unavailable`, shown as "We couldn't reach the service. Nothing was changed. Try again." The user exists (unconfirmed) and a confirmation email was sent. Each retry sends another email and shows the same message while Auth stays slow.

## Evidence
`SUPABASE_DEADLINE_MS = 2500` (`apps/web/lib/supabase/fetch.ts`) is the deadline for Auth calls. `signup` returns `fail("unavailable")` whenever the guarded call does not finish in time.

First seen (cold local stack, no proxy): the Auth log shows `/signup` status 200 after 3.62 s; the form showed the "Nothing was changed" message.

Reproduced with the real `signup` action against the local stack, reply held 3 s:

```
auth answered /auth/v1/signup 200 held ms 3000
attempt 1: 2566 ms {"ok":false,"error":{"code":"unavailable"}}
user exists: true, confirmed: false, confirmation_sent_at: 2026-12-14T06:15:40.830204Z
auth answered /auth/v1/signup 200 held ms 3000
attempt 2: 2528 ms {"ok":false,"error":{"code":"unavailable"}}
user exists: true, confirmed: false, confirmation_sent_at: 2026-12-14T06:15:47.243523Z
confirmation mails in Mailpit: 2
```

Not tested: the other Auth actions that change something (password reset request, resend confirmation, new password) use the same guard and message, so check them with the fix.

## Retest (filled after the fix)
| Date | Commit | Result | Regression run on |
|---|---|---|---|
