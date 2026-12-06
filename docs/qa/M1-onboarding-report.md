# M1-QA-01 Onboarding report: PASS (local only)

| | |
|---|---|
| Task / PR | MSA-T25 (M1-QA-01), PR to be linked on the PR page |
| Commit tested | Spec commit `2e6e212` on `msa-t25-onboarding-qa`. Product code is #124's head `6b50df6` (`msa-t24-locked`) plus `origin/main` (BUG-009 fix `156943d`) and `origin/b1-t11-invitation-links-flake` (`support/login.ts`). No product file differs from those. |
| Environment | **local**: Next dev server on `localhost:3000`, local Supabase (`pnpm db:reset`, 24 of 24 migrations), `EMAIL_DELIVERY=log` with Mailpit, Arcjet unconfigured (fails open), Playwright Chromium, `desktop` 1440x900 and `tablet` 1280x800 touch. Not a preview, not a production build. |
| Date / tester | 2026-12-06 / DAVIN |

## Result
PASS on the local stack: all six journeys pass on desktop and tablet (12 of 12, no retries), no S1 or S2 found. This is a local result only. The timing on a preview deployment (PLAN 5.2.1) is not run, because preview access is pending with the project owner.

## Exit criteria
Run: `E2E_BASE_URL=http://localhost:3000 pnpm exec playwright test onboarding-qa --retries=0` gave `12 passed (13.3m)`. Every test ends by asking the database whether the restaurant is whole (`partialTenantProblems` in `e2e/support/onboarding.ts`): one active Owner, five built-in roles, at least one location, one running subscription, and `onboarding_step = 'done'` exactly when `onboarding_completed_at` is set.

| # | Criterion | Result | Evidence |
|---|---|---|---|
| 1 | Timed run: signup to a working restaurant under 5 minutes | PASS (local) | Test `timed run`: signup, email confirm link from Mailpit, create, location, branding with colours and a PNG logo, plan Growth, `/app/<slug>`. Asserted under 300 s. Final run: desktop 46.3 s, tablet 1.0 min for the whole test. Colours, logo path, public logo URL (200, image/png) and the Growth trial are checked in the database. |
| 2 | No partial tenant | PASS (local) | The completeness check above runs after each step and at the end of every test, 12 of 12. A refused slug leaves the second user with 0 memberships and 0 organizations. |
| 3 | Interrupted steps | PASS (local) | Test `interrupted steps`: a fresh browser context at each of Location, Branding and Plan. `/app/<slug>` redirects an unfinished owner to `/onboarding/<slug>`. An unsaved colour is not kept, a saved location name is kept. `onboarding_save_branding` and `onboarding_complete` called out of order are refused (`ONBOARDING_STEP`) and the step does not move. |
| 4 | Duplicate slug | PASS (local) | Test `duplicate slug`: the screen shows "This address is already taken", forcing the submit creates nothing. RPC refuses `SLUG_TAKEN` (also for an upper-case and a space-padded spelling), `SLUG_RESERVED` for `admin`, `SLUG_INVALID` for `-bad-`. One organization with that slug remains. The same user then creates a restaurant with a free address. |
| 5 | Double submit | PASS (local) | Test `double submit`: double click on Create, Save, Skip and Finish gives one restaurant, one location, one `organization.onboarding_completed` audit row and one `subscription.plan_chosen` row. Six simultaneous `create_organization` calls: exactly one succeeds. Six simultaneous `onboarding_save_location` and `onboarding_complete` calls: all succeed with the same result, one audit row. Another plan after completion is refused (`ONBOARDING_COMPLETE`), the same plan is accepted again. |
| 6 | Logo upload, type and size | PASS (local) | Test `logo upload`: `.txt`, SVG, a 1.2 MB PNG, a 3 MB PNG and an empty file are refused in the form with the right message and **no POST is sent**. A file named `.png` that is not an image is refused by the server. Each refusal leaves `logo_path` null, step `branding` and no object in Storage. A real PNG is stored as `<org id>/<hash>.png` and served publicly. Replacing it deletes the old object (0 rows in `storage.objects`). Direct uploads to `org-logos` around the app are all refused (status 400 or higher): SVG into own folder, 1.2 MB PNG into own folder, PNG into another restaurant's folder, PNG signed out. Nothing landed in the other restaurant's folder. Individual statuses are in the test's `storage-direct` annotation, not copied here. |
| 7 | Plan limits against a live backend | PASS (local) | Test `plan limits`: starter `max_locations` set to 0 in the database, Starter chosen in the wizard: the screen shows "Your plan has reached its limit of locations.", the user stays on `/onboarding/<slug>`, the subscription, step and audit rows are unchanged, and the RPC answers `PLAN_LIMIT:locations`. A package with `trial_days = 0` gives `PACKAGE_NO_TRIAL`, an archived package and an unknown key give `PACKAGE_UNAVAILABLE`. With the limits restored (read before, put back after, asserted) the same restaurant chooses Starter and finishes. |

## Bugs
No bug found in the product. The table is empty on purpose.

| ID | Severity | Task | Status |
|---|---|---|---|
| none | | | |

Observations, not bugs:
- Storage answers a deleted public object with HTTP 400, not 404. The test checks "4xx and no row in `storage.objects`". Nothing to fix.
- `LOGO_MAX_BYTES` is 1 MB and the request limit is 2 MB. A 1.2 MB file is stopped by the form, a 3 MB file by the form as well. The 1 MB to 2 MB band is therefore covered by the form check; the server-side check of that band without the form is only covered through the Storage bucket limit (row 6, direct upload of 1.2 MB refused).

PASS requires no open S1 or S2: none open.

## Not verified
- **Preview or production build.** Everything ran on `next dev` locally. Timing on a preview (PLAN 5.2.1) is NOT RUN until preview access arrives; then rerun the `timed run` test with `E2E_BASE_URL`.
- **Slow first run.** My first attempt at the timed test failed at "Finish setup" after 60 s: the database already showed step `done` and a Growth trial, so the work was complete and the page was late. The dev server was compiling `/app/<slug>` for the first time (cold compile in this sandbox takes minutes; `onboarding-journey` also took 3.7 min on a warm rerun and failed once on the first try because the address check did not answer in time). I treat this as the dev server, not the product, but I did not prove that on a production build. The 46 s and 1.0 min figures are from a warmed server and are the lower bound.
- **Hidden plan in the screen.** I did not assert that a package with no trial disappears from the plan screen: the plan list is cached and a direct SQL edit does not refresh it. The database refusal is verified. The refresh through the platform admin's package edit belongs to M1-QA-02.
- **Arcjet.** Not configured locally, so the abuse protection on create and signup was not exercised here.
- **Real email, real device, slow network.** Email went to Mailpit (`log` mode). No physical tablet or throttled network.
- **Languages.** Run in English only. Bahasa Indonesia strings on the wizard are not checked here (M1-QA-03 covers the public pages, not this wizard).
- **Other tree members listed by ALAN** (#96, #99, #117, #119, #121) are not part of this report.

## Handoff
To ALAN: PASS (local) for MSA-T25, no bugs. Needs from you: say if the preview bypass secret arrives so I rerun row 1 there. Next is MSA-T26 (QA-02 Platform).
