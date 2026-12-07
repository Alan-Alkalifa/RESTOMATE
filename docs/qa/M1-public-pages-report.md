# M1-QA-03 Public pages report: FAIL (WCAG 1.4.10 on the marketing pages, BUG-010; everything else PASS, local)

| | |
|---|---|
| Task / PR | MSA-T27 (M1-QA-03), PR linked on the PR page |
| Commit tested | Spec commit on `msa-t27-public-pages-qa`. Product code is #124's head `6b50df6` plus `origin/main` `ac15283`. No product file is changed on this branch; only `apps/web/e2e/**` and `docs/qa/**`. |
| Environment | **local**: `next dev` with every Supabase variable pinned to the local stack (the ambient variables point at a hosted project and were **not** used), Chromium, `desktop` 1440x900 and `tablet` 1280x800 touch, reflow checked at 320 and 375 px wide. `EMAIL_DELIVERY=log`, Mailpit, Arcjet unconfigured (fails open). Not a production build. |
| Date / tester | 2026-12-07 / DAVIN |

## Result
FAIL. The "Done when" is "WCAG 2.1 AA passes". axe (WCAG 2.0/2.1 A and AA) finds nothing on any of the 16 public pages in both languages, but the marketing header is wider than a phone, which fails 1.4.10 Reflow on all 12 marketing pages (BUG-010, S3, owner REYKI). No S1 or S2 is open. I rated BUG-010 S3 and noted it could count as S2; ALAN decides whether M1 can close with it open. BUG-011 (S3, page titles) is also open.

## Exit criteria
| # | Criterion | Result | Evidence |
|---|---|---|---|
| 1 | WCAG 2.1 A and AA, automated (axe), every public page, both languages | PASS (local) | `public-qa` "accessibility ...": 16 pages x 2 languages-or-routes, desktop and tablet, no violations. |
| 2 | WCAG 1.4.10 Reflow at 320 and 375 px | **FAIL** | BUG-010. English marketing pages fail at both widths; Indonesian ones at 320 px, and `/id/pricing` at 375 px. Auth screens pass. Marked as expected failures; they pass once fixed. |
| 3 | WCAG 2.4.2 Page titled | marketing PASS, sign-in screens **FAIL** | BUG-011: `/signup`, `/login`, `/forgot-password` all titled "Restomate". |
| 4 | Both languages: same page in each, indexable, no leftovers | PASS (local) | `public-qa` "both languages ..." for the six marketing pages, desktop and tablet. |
| 5 | Pricing matches the database, both languages | PASS (local) | Plans, order, limits and trial on `/pricing` in en and id; an admin edit shows in both languages and is put back. |
| 6 | Funnel payloads: each event once, opaque id, no personal data, masked URLs | PASS (local) | `funnel-qa`, desktop and tablet, against a second server whose PostHog host is a local sink. The email, name, restaurant name, slug, password, confirmation token and session tokens never appear in any byte sent. `$ip` is `null` with `$geoip_disable: true`, as designed. |

Commands: `E2E_BASE_URL=http://localhost:<port> pnpm exec playwright test public-qa` and, with `E2E_FUNNEL_BASE_URL` set to a server started with `NEXT_PUBLIC_POSTHOG_KEY=phc_qa_sink NEXT_PUBLIC_POSTHOG_HOST=http://127.0.0.1:4318`, `funnel-qa`.
Results: first full run of both files: 120 passed, 2 skipped (funnel, no sink server), 10 "expected to fail but passed" (my marker was too broad, fixed in the spec). After the fix: reflow and funnel rerun on both projects, `74 passed (10.7m)`, 0 failed. The other `public-qa` tests were not rerun after that edit because it does not touch them.

## Bugs
| ID | Severity | Task | Status |
|---|---|---|---|
| BUG-010 | S3 (arguably S2) | M1-FE-01 (REYKI) | open |
| BUG-011 | S3 | M0-FE-06 (REYKI) | open |

PASS requires no open S1 or S2; the WCAG criterion above is what makes this FAIL.

## Not verified
- Automated axe finds roughly a third of WCAG issues. Not done by hand: screen-reader reading order, keyboard-only walkthrough, 200% zoom, focus visibility judged by eye.
- Real phone on 4G: not tested; only emulated widths. No Lighthouse run (M4).
- Local `next dev` only, not a production build, not the preview (Arcjet refuses automated clients there, PLAN §14).
- Indonesian copy was checked for presence and parity, not for translation quality.
- S4 noted: the English home title lacks the " · Restomate" suffix.

## Handoff
To ALAN. FAIL on 1.4.10: route BUG-010 and BUG-011 to REYKI, then I retest and rerun the marketing reflow and title tests on both projects.
