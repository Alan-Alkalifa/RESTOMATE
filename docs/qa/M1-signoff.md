# M1 sign-off (M1-QA-04)

| | |
|---|---|
| Milestone | M1 Signup and super admin |
| Tester | DAVIN |
| Date | 2026-12-07 |
| Tested | the M1 stack top `e5f51e6` (#132, MSA-T35): #124 (locked features) with the fixes #129 BUG-010, #130 BUG-011, #131 banner read at request time, #132 BUG-012, plus the QA branches #125 (onboarding), #127 (platform), #128 (public pages) and this PR, which add tests and docs only |
| Environment | **local**: local Supabase 3.2.0 (Auth restarted so it loads the signup hook), `next dev` on Next.js 16.4.6 with every Supabase variable pinned to the local stack, `EMAIL_DELIVERY=log` with Mailpit, Arcjet unconfigured, Chromium, `desktop` 1440x900 and `tablet` 1280x800 touch, phone widths 320 to 390 px for the public pages. Not a production build, not hosted Supabase, not a preview. |

## Verdict

**PASS (local)**, with the gaps in "Not verified" and "Known flakes" below. No S1 or S2 bug is open. Every M1 bug found by QA is closed: BUG-010, BUG-011 and BUG-012 (S3, all fixed and retested, see `M1-public-pages-report.md`). The M1 exit, "a new restaurant onboards and the platform admin sees its plan and usage", is shown by M1-QA-01 and M1-QA-02 together. Every result here is a local result: timing and behaviour on the real deployment are not verified (see below).

| Line | Verdict | Evidence |
|---|---|---|
| 5.1.1 List and search restaurants with plan, status, signup date, locations, last activity | PASS for plan, status, signup date, search and the plan and status filters. **Locations and last activity: not asserted** at sign-off. **B1-T16 (2026-12-13): locations and last activity now asserted and PASS (local, desktop and tablet)**, `platform-qa` "tenant list: locations count and last activity" | `M1-platform-report.md` row 2, test `platform admin: list, search, filter and tenant detail` |
| 5.1.2 Tenant detail: usage against plan limits, subscription history, owner contact | PASS (local) | same report, row 3 |
| 5.1.3 Suspend / reactivate; suspended tenants see a notice; customer site shows "temporarily unavailable" | PASS (local) | row 4: audited reason, owner sees "This restaurant is suspended", `/s/<slug>` shows "Temporarily unavailable", reactivation restores both |
| 5.1.4 Create and edit plans: name, monthly/yearly price, currency, trial days, limits, included features | PASS for create, edit of price and trial days, and the edit showing on `/pricing`. **Editing limits, features and currency through the editor: not asserted** (a plan with limits is created by SQL in the test) at sign-off. **B1-T16 (2026-12-13): editing limits, features and currency now asserted and PASS (local, desktop and tablet)**, `platform-qa` "plan editor: limits, features and currency changes" | row 5; `public-qa` "an edit by a platform admin shows on /pricing in both languages" |
| 5.1.5 Archive a plan without affecting tenants already on it | PASS (local) | row 6: the tenant keeps package and status, the plan is marked Archived and leaves `/pricing` |
| 5.1.11 Every super admin action is recorded in an audit log | PASS for the actions tested | audit rows with actor and reason for `platform.org_suspended` and reactivation, `platform.package_updated`, `platform.setting_updated`, `platform.owner_password_reset_requested` (rows 4, 5, 8) |
| 5.2.1 Whole flow completes in under 5 minutes | PASS (local); **preview not run** | `M1-onboarding-report.md` row 1: 46 s desktop, 1.0 min tablet on a warm dev server. The timed run on a preview is refused by Arcjet by design (PLAN §14, M6 "sanctioned preview path"); `e2e/preview-timed.e2e.ts` waits for it |
| 5.2.2 A failed step never leaves a half-created restaurant | PASS (local) | onboarding report rows 2 to 5: completeness check after every step in 12 of 12 runs, refused slug creates nothing, interrupted steps resume, double submit makes one restaurant |
| 5.2.3 Pricing page always matches the active packages in the super admin | PASS (local) | `public-qa` "pricing matches the database", en and id, and an admin edit shows at once and is put back (6 of 6); the platform spec checks the edit and the archive |
| Exit: a new restaurant onboards and the platform admin sees its plan and usage | PASS (local) | QA-01 (signup to a working restaurant, plan chosen) and QA-02 (that tenant in the admin list and detail with plan and usage) |
| Admin-only access everywhere: tenant users are refused (M1-QA-02) | PASS (local) | `M1-platform-report.md` row 1 |
| Public pages: WCAG 2.1 AA, both languages, pricing match, funnel (M1-QA-03) | PASS (local) | `M1-public-pages-report.md` |
| Maintenance banner (changed by MSA-T34): on, per language, replaced, off | PASS (local) | `banner-qa.e2e.ts`, passed on desktop and tablet. Marketing pages (en and id) and `/login` |
| Banner, setting unreadable and nothing cached | PASS (local), by hand, once | database read revoked from `service_role`, banner on in the table, fresh `next dev` on `e5f51e6`: `/`, `/id`, `/pricing`, `/id/pricing`, `/login` each answer 200 with their heading and no banner text; after the read is granted back the banner shows on the next request (the failure is not cached). With a warm cache the last good copy keeps showing (accepted). Steps are in the header of `banner-qa.e2e.ts`; the database was put back afterwards |

## Bugs

| ID | Severity | Task | Status |
|---|---|---|---|
| BUG-010 marketing header wider than a phone | S3 | M1-FE-01 | closed, retested |
| BUG-011 sign-in screens share one title | S3 | M0-FE-06 | closed, retested |
| BUG-012 pricing table labels widen the page | S3 | M1-FE-01 | closed, retested |
| BUG-004 `Date.now()` prerender error in `next dev` | S4 | M0 admin layout | **still reproduces** (see below) |
| BUG-005 name cleared before hydration, dev only | S4 | M0-FE-05 | not retested in M1 |

## Known flakes

- **Reduced-motion control** (`reduced-motion.e2e.ts`, "the modal moves when motion is allowed"): failed twice then passed in CI on #132. Reopened by ALAN as B1-T09 for M2. Not investigated here.
- **`platform-qa` "packages: an edit shows on /pricing ..."**: flaked once in CI (run 47739935578, tablet). Cause is **test timing, not a product cache delay**: the plan cards sit in a Suspense and stream in after the heading, and the test read the page once right after the heading. The spec now waits for the cards, then polls for the edited price for up to 20 s and records how long it took; a stale cache (minutes) would still fail. The fixed spec is in this PR and has **not been run since the fix** (see below).
- **Login timeouts on a slow local server**: in my full run on `e5f51e6`, two `roles-and-locations` tests failed at the login step (`waitForURL`, 60 s) on one project each, while the same tests passed on the other project in the same run and in an earlier solo run. The Auth log shows the app cancelling the sign-in request at about 2.7 s (`context canceled`) while the dev server was under load. CI on #132 is green.

## Not verified

- **Everything is local**: no preview, no staging, no production build, no hosted Supabase. Whether the signup hook is switched on in the hosted project is not checked. The timed run on a preview (5.2.1) is not run.
- **Final-head reruns cut short.** While I was rerunning on `e5f51e6` the system stopped my dev server because memory was critically low. So after the platform-spec fix I did **not** get a clean run of `platform-qa` "packages ..." or of the two roles tests that hit the login timeout. What I have: the full run (207 passed, 3 failed: the banner test as it was then, since rewritten and now passing, and the two login timeouts above) and the targeted rerun, where the banner passed on both projects and `4.9.2` (locked) and `4.9.3` passed on desktop before the server stopped. CI E2E on #132 passed all of these, with `platform-qa:457` flaky once. Treat the spec fix as unproven until the next CI run.
- **Funnel payloads** were last run on the first-run tree, not on `e5f51e6` (see the public pages report).
- **5.1.1 locations and last activity** columns, and **5.1.4 editing limits, features and currency** in the plan editor, are not asserted by any test. A reviewer should decide whether to accept these on the strength of the frontend and backend task checks, or ask for tests. Closed by B1-T16 (2026-12-13): both are now asserted.
- **BUG-004 still reproduces in `next dev`** on `e5f51e6`: `Route "/app"` and `Route "/app/[slug]/roles"` log "unstable value `Date.now()` while prerendering" (57 occurrences in one run). Pages render and tests pass. M1-FE-00's "Done when: neither reproduces" is therefore **not met for BUG-004**. Whether `next build` or `next start` shows it was not checked (the CI build is green). BUG-005 was not retested.
- Accessibility beyond automated checks (screen reader, keyboard-only, 200% zoom), a real phone on 4G, and Indonesian translation quality.

## Handoff

To ALAN. M1 is PASS (local) for QA, with no open S1 or S2. Decide on the open items before closing: (1) the 5.1.1 and 5.1.4 test gaps, (2) BUG-004 against M1-FE-00, (3) the unproven `platform-qa` spec fix, which the next CI run will show.
