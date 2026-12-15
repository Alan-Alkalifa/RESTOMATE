# BUG-015: A slow confirmation link says "Nothing was changed", but the account is confirmed

| | |
|---|---|
| Task ID | M0-BE-20 Auth actions (`/auth/confirm`) |
| PR / commit | #188 head 88988c9b; the route is the same on main |
| Severity | S3 wrong message; the account is confirmed and the user can log in |
| Owner (from PLAN 1.1) | CARLO (`app/(app)/auth/confirm/route.ts`) |
| Found by / date | DAVIN / 2026-12-14 |
| Environment | local stack, `next dev`, Chromium, new visitor |

## Steps
1. Sign up with a new address.
2. Make Auth take more than 2.5 s to answer `POST /auth/v1/verify` (below, a proxy holds the reply for 3 s).
3. Open the confirmation link from the email, then open the same link again.

## Expected
The user is not told that nothing changed: for example, "try logging in".

## Actual
The first visit lands on `/login?error=unavailable`: "We couldn't reach the service. Nothing was changed. Try again in a moment." The account is confirmed. The second visit lands on `/login?error=invalid_link`, because the token is used up.

## Evidence
```
[confirm held] at=/login?error=unavailable title=true desc="Nothing was changed. Try again in a moment." confirmed=true
[confirm held] same link again -> /login?error=invalid_link
```

Also happened twice without the proxy on a slow run (`GET /auth/confirm` took 2.6 s and 2.7 s): once for a signup link (account confirmed, sent to `/login?error=unavailable`) and once for a password recovery link (sent to `/forgot-password?error=unavailable`; requesting a new link recovers).

## Retest (filled after the fix)
| Date | Commit | Result | Regression run on |
|---|---|---|---|
| 2026-12-14 | #191 `2245578f` + #197 `4f1aea09` | **PASS**: verify held 3 s, dropped or 504 goes to `/login` or `/forgot-password` with `outcome_unknown` and its title and text, en and id; refused connections say `unavailable`; a bad token says `invalid_link` | signup and recovery links, normal confirm, log in after an unknown outcome, new link request, new password on the reset screen |
