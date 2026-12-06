# BUG-009 (S2): a click on Log in before hydration submits the form natively and puts the email and password in the address bar

| | |
|---|---|
| Task ID | M0-FE-06 auth screens (`app/(app)/(auth)/_components/login-form.tsx`); same markup in `signup-form.tsx` and `reset-form.tsx`. Hotfix routed by ALAN as B1-T13 (REYKI) |
| PR / commit | found on #121 (B1-T11), stack top `cd2d40e` |
| Severity | **S2** (set by ALAN, 2026-12-06; I first filed S3). The click doing nothing would be S4 on its own. What makes it S2 is that the native submit is a GET with no `method`, so the credential goes into the URL, where it reaches browser history, Referer and request logs (Vercel and any proxy). It has been on main since M0. The window is the gap between the server-rendered form appearing and React attaching `onSubmit`: short on a good connection, longer on a slow phone or when a script chunk is slow or blocked. Per the rules an S2 pauses the current step; the hotfix is B1-T13 (REYKI, `method="post"` on every auth form with a secret field) |
| Owner (PLAN 1.1) | REYKI |
| Found by / date | DAVIN / 2026-12-06, while finding why `invitation-links.e2e.ts:22` once took 3.0 minutes (B1-T11) |

## Steps
1. Open `/login` with the page's scripts held back (to widen the pre-hydration window; see Evidence). The form is on screen, not hydrated.
2. Type an email and a password.
3. Click "Log in".

## Expected
Nothing is sent until the form can handle it: either the submit is held back until hydration, or the native fallback is harmless (a `POST`, or the button disabled until the form is hydrated). Credentials never appear in a URL.

## Actual
The browser submits the form itself. A `GET` navigation to `/login?email=<address>&password=<value>` happens, the page stays on `/login`, and the address bar holds the password. No sign-in takes place.

## Evidence
Playwright (Chromium) against `next dev` on the local stack, no account needed: every `*.js` request aborted, the email and password filled on the server-rendered form, "Log in" clicked, 3 s later:

```
navigations: ["GET http://localhost:3000/login",
              "GET http://localhost:3000/login?email=nobody%40example.test&password=<value>"]
path after click: /login | query keys: email,password
password in address bar: true
```

(The password value is masked in the log above; the address bar held it in full.)

How it shows up in the suite: `invitation-links.e2e.ts:22` once ran 3.0 minutes on its first try and passed on retry (also retried on #116's first run). Its sign-in clicked Log in as soon as the form was visible, then called `waitForURL` with no timeout (unlimited). A click before hydration leaves the URL on `/login`, and the test could only end at its own 180 s cap. `e2e/support/login.ts` (B1-T11) now waits for hydration and bounds the wait. This is inferred from the mechanism and the timing; the exact hang was not caught in a trace.

## Not verified
- A natural, short pre-hydration window in a real browser. Blocking all scripts is the extreme end of the same condition and proves what a click does when the handler is not there, not how often a user hits it.
- `signup-form.tsx` and `reset-form.tsx`: same `<form onSubmit noValidate>` with no `method`, and they carry a password too, but I only ran login.
- Production build (`next start`): not run. The native-submit behaviour does not depend on the dev server, but how long the window lasts there is not measured.
- Whether any server, proxy or log in the stack records the query string of such a request.

## Suggested directions (REYKI decides)
- Give the password-bearing forms `method="post"` so the native fallback is not a GET; and/or disable the submit button until the form is hydrated.
- Related: BUG-005 (text typed before hydration is lost). Both come from the form being interactive before React owns it.

## Retest plan (B1-T13)
On REYKI's preview, with the page's scripts blocked, submit each form that has a secret field and confirm no field value appears in the URL (and, once the fix is in, that the request is a POST): login, signup, reset password, invite accept.

## Retest (filled after the fix)
| Date | Commit | Result | Regression run on |
|---|---|---|---|
