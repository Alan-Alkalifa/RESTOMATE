# BUG-018: Dev and CI servers log "Could not validate `instant`" whenever a protected page redirects or answers 404

| | |
|---|---|
| Task ID | M1-FE (admin layouts: `app/(app)/(admin)/app/[slug]`, `app/(app)/admin`); listed for MVA-T27 |
| PR / commit | `main`; seen in CI E2E run 49233135003 |
| Severity | S4: a development-server message only; the redirect or 404 works and users see nothing |
| Owner (from PLAN 1.1) | REYKI |
| Found by / date | DAVIN / 2026-12-14 (first seen in the #96 QA) |
| Environment | `next dev` |

## Steps
1. Sign in as an owner whose restaurant setup is unfinished and open `/app/<slug>`, or open `/admin` signed out.

## Expected
No error in the server log.

## Actual
```
Error: Route "/app/[slug]": Could not validate `instant` because the target segment was prevented from rendering, likely due to the following error.
  [cause]: Error: NEXT_REDIRECT
```
The same for `/admin`, `/admin/tenants`, `/admin/packages` and `/admin/settings`, with `NEXT_REDIRECT` or `NEXT_HTTP_ERROR_FALLBACK;404`.

## Retest (filled after the fix)
| Date | Commit | Result | Regression run on |
|---|---|---|---|
