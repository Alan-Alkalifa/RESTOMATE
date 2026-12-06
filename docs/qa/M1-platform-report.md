# M1-QA-02 Platform report: PASS (local)

| | |
|---|---|
| Task / PR | MSA-T26 (M1-QA-02), PR to be linked on the PR page |
| Commit tested | Spec commit `303e890` on `msa-t26-platform-qa` (branched from `msa-t25-onboarding-qa`, merged with `origin/main` `ac15283`). Product code is #124's head `6b50df6` (`msa-t24-locked`) plus the BUG-009 fix `156943d` (already in `origin/main`). No product file is changed on this branch; only `apps/web/e2e/**` and `docs/qa/**`. |
| Environment | **local**: Next dev server on `localhost:3000` with every Supabase variable pinned to the local stack, local Supabase CLI 3.2.0 (24 of 24 migrations, **stack restarted so Auth loads the signup hook**, see Observations), `EMAIL_DELIVERY=log` with Mailpit, Arcjet unconfigured (fails open), Node v24.23.0, Playwright Chromium, `desktop` 1440x900 and `tablet` 1280x800 touch. Not a preview, not a production build. |
| Date / tester | 2026-12-06 / DAVIN |

## Result
PASS on the local stack: all five platform tests pass on desktop and tablet (10 of 10, no retries), no S1 or S2 found. This is a local result. The timed onboarding rerun on #124's preview (PLAN 5.2.1) was **not run**: Arcjet bot protection refuses automated clients by design (PLAN §14 Open, M6). ALAN decided that Arcjet stays as it is on previews and that 5.2.1 is recorded as local.

## Exit criteria
Run: `E2E_BASE_URL=http://localhost:3000 pnpm exec playwright test platform-qa --retries=0` gave `10 passed (11.1m)`. The same file is `e2e/platform-qa.e2e.ts`; helpers are in `e2e/support/platform.ts`.

| # | Criterion | Result | Evidence |
|---|---|---|---|
| 1 | Admin-only access everywhere: tenant users are refused (PLAN M1-QA-02 "Done when") | PASS (local) | Test `tenant users are refused everywhere`. Signed out, every `/admin` screen sends the visitor to `/login?next=`. Signed in as a restaurant owner (not an admin), every `/admin` screen, a tenant's own detail page and another tenant's detail page show "This page could not be found." and stay on the URL, with no admin text in the page. Called straight at the database as that owner and as an anonymous client, with a real admin's id as `p_actor_id`: `admin_set_org_status` (another tenant, own tenant), `admin_save_package`, `admin_archive_package`, `admin_set_default_package`, `admin_set_platform_setting`, `platform_list_tenants` and `platform_tenant_staff_usage` are all refused. Reads of the admin list, other tenants' data and platform audit entries come back empty or refused, writes to `packages` and `platform_settings` are refused, and `platform_admins` has no client access. The public pricing RPC stays open on purpose and returns no private columns. Afterwards settings, packages, org status and the admin count are unchanged (hash and count compared before and after). |
| 2 | 5.1.1 Tenants list: search, plan, status | PASS (local) | Test `platform admin: list, search, filter and tenant detail`. The list shows the restaurant with plan, status and sign-up date; search by name and filters by plan and status narrow it. |
| 3 | 5.1.2 Tenant detail: usage against plan limits, subscription history, owner contact | PASS (local) | Same test: the detail page shows usage against the limits, the subscription row and the owner. |
| 4 | 5.1.3 Suspend / reactivate with an audited reason; the suspended admin is blocked; the storefront shows the notice | PASS (local) | Test `suspend and reactivate`. A two-character reason is refused in the dialog. With a valid reason the tenant is suspended: one `platform.org_suspended` audit row with the acting admin and the reason; the owner's `/app/<slug>` shows "This restaurant is suspended"; the customer site `/s/<slug>` shows "Temporarily unavailable". After reactivation both resume and a reactivation audit row exists. The owner password reset (`platform.owner_password_reset_requested`) sends one email and writes one audit row for the owner, tied to the restaurant and the admin. |
| 5 | 5.1.4 Create and edit packages; an edit shows on `/pricing` | PASS (local) | Test `packages`. A new price on Starter shows on `/pricing` at once (the cached page was warmed first, so a stale cache would show), and `platform.package_updated` is audited with the admin. A package created in the test is edited and archived. |
| 6 | 5.1.5 Archive keeps existing tenants | PASS (local) | Same test: after archiving, the tenant that was on the plan keeps the same package and status (compared before and after), the plan is marked Archived, and `/pricing` drops it. |
| 7 | Plan screen hides a no-trial package (carried from QA-01) | PASS (local) | Same test: a restaurant at the plan step sees Pro; after Pro's trial is set to 0 the screen no longer offers Pro and still offers Growth. |
| 8 | 5.1.11 Platform settings audited | PASS (local) | Test `signup switch` toggles `signup_enabled` twice through the settings screen and finds at least two `platform.setting_updated` rows. |
| 9 | Signup switch directly at Auth (ADIT's hook, #92) | PASS (local) | With signup closed, `POST /auth/v1/signup` for a new address is refused with 403 (`signup_closed`) and no user is created. |
| 10 | Signup switch through the app (`signup_closed`, #104) | PASS (local) | A form loaded while signup was open is refused after it closes: "Signups are closed right now. Please try again later.", no user created. A fresh visit to `/signup` shows the closed page, not the form. Reopening lets a plain address sign up. |
| 11 | Invited staff can still sign up while closed | PASS (local) | An address with a pending staff invitation signs up through Auth directly (200) and has one `auth.users` row; signing in as an existing user is not affected. |
| 12 | #104 enumeration limit recorded as expected | PASS (as documented) | While closed, an address that already has an account is not refused with `signup_closed` and an unknown address is (403). A direct caller can tell the two apart. This is the known, accepted limit from #104 (also in `docs/contracts/platform.md`) and is **not a bug**. |
| 13 | 5.2.1 Whole flow under 5 minutes | PASS (local); preview not run | Local, from QA-01 (`onboarding-qa`, `timed run`): 46 s desktop, 1.0 min tablet, warmed dev server, against a 5-minute limit. Preview not run: Arcjet bot protection refuses automated clients by design (PLAN §14 Open, "A sanctioned preview path for automated live tests", M6). The margin is large enough for M1 (ALAN). |

## Bugs
No bug found in the product. The table is empty on purpose.

| ID | Severity | Task | Status |
|---|---|---|---|
| none | | | |

## Observations (not bugs)
- **Local Auth must be restarted to load the signup hook.** `supabase/config.toml` enables `[auth.hook.before_user_created]`, but a stack started before that config landed keeps running without it: `db reset` does not restart Auth. In that state Auth does not refuse a new signup while the switch is off (a test account was created while closed, and the app showed the neutral "Check your email" screen). After `supabase stop` and `supabase start` the Auth container has the hook variables and the behaviour is correct (rows 9, 10, 11). Hosted projects need the hook switched on in the dashboard (config.toml comment says so); that was **not checked** on staging or the preview. Anyone running this suite locally should start from a fresh `pnpm db:stop && pnpm db:start`.
- **A page the platform admin cannot see answers HTTP 200 with the "not found" page**, not 404 (the guard runs inside a `Suspense`, so the status is sent before the 404 is known). The content is correct and shows no data, so nothing leaks. Noted for the owner's information, severity S4 at most.
- **A plan with no restaurants saves without the confirm dialog.** By design (`package-form.tsx`: the dialog appears only when `affected` is not 0). The test accounts for it.
- On this machine `next dev` is slow on cold routes (first compile of an admin route can take over a minute) and stalls for about 90 s while the dev cache compacts. Timeouts in the spec are generous for that; it says nothing about production speed.

## Not verified
- **Preview (5.2.1) was not run, on purpose.** The preview `https://restomate-git-msa-t24-locked-alan-alkalifas-projects.vercel.app` (branch `msa-t24-locked`, `6b50df6`) was reached through the sandbox firewall and Vercel accepts the bypass header, but `proxy.ts` then answers 403 "Forbidden" to every automated client I tried (headless Chromium and curl): the answer `proxy.ts` gives when Arcjet denies a request (`protectRequest`, `detectBot` in LIVE mode). I did not confirm the Arcjet decision in the runtime logs, and I did not try to make the browser look human. ALAN's decision: Arcjet stays as it is on previews; the sanctioned path is the open PLAN §14 item for M6 production readiness.
- A preview-only timed spec is kept on the branch, **skipped** unless `E2E_PREVIEW=1`, until that PLAN item exists: `e2e/preview-timed.e2e.ts`. Run: `E2E_NO_STACK=1 E2E_PREVIEW=1 E2E_BASE_URL=<preview host> pnpm exec playwright test preview-timed --project=desktop`. Because the hosted project sends real mail and there is no inbox, it fills the sign-up form without submitting it, makes the confirmation link with the Auth admin API (sends nothing) and opens `/auth/confirm`, then runs the whole wizard and reads the result back over REST. The clock will therefore cover the form fill, the confirm link and the wizard, and **not** mail delivery or the Auth sign-up call. It adds the bypass header to requests to the preview host only, and turns tracing off so the header is never recorded. The first attempt failed before any restaurant was made; its one test account on staging was deleted.
- Everything else ran on `next dev` locally, not on a production build, and not against hosted Supabase. Whether the signup hook is on in the hosted project is not verified.
- Tablet and desktop only (no phone, as these are admin screens).

## Handoff
To ALAN. PASS (local) for QA-02, no open S1 or S2. The preview timing waits for the M6 item "a sanctioned preview path for automated live tests"; `preview-timed.e2e.ts` is ready for it.
