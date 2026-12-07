# M1-QA-03 Public pages report: PASS (local)

| | |
|---|---|
| Task / PR | MSA-T27 (M1-QA-03), #128. Final retest and this report are committed in the MSA-T28 PR (M1 sign-off), stacked on #132. |
| Commit tested | Final retest on `e5f51e6` (#132, MSA-T35): the stack #129 `a27a620` (BUG-010), #130 `299ca15` (BUG-011), #131 `91b3078` (banner at request time, MSA-T34) and #132 on top of my specs `184c101`. First run (FAIL) was on #124's head `6b50df6` plus `origin/main` `ac15283`. |
| Environment | **local**: `next dev` with every Supabase variable pinned to the local stack (the ambient variables point at a hosted project and were **not** used), `NEXT_PUBLIC_ROOT_DOMAIN` set to the server's own host, Chromium, `desktop` 1440x900 and `tablet` 1280x800 touch, reflow at 320, 360, 375 and 390 px. `EMAIL_DELIVERY=log`, Mailpit, Arcjet unconfigured. Not a production build. |
| Date / tester | 2026-12-07 / DAVIN |

## Result
PASS on the local stack. The first run (2026-12-06) was FAIL: BUG-010 (header wider than a phone), BUG-011 (sign-in screens share one title) and, found at the retest, BUG-012 (pricing table labels widen the page). All three are fixed on `e5f51e6` and retested. axe finds no WCAG 2.1 A or AA violation on any of the 18 public pages in either language, and no page scrolls sideways at 320, 360, 375 or 390 px. No S1 or S2 is open.

## Exit criteria
| # | Criterion | Result | Evidence |
|---|---|---|---|
| 1 | WCAG 2.1 A and AA, automated (axe), every public page, both languages | PASS (local) | `public-qa` "accessibility ...", 18 pages (6 marketing x 2 languages, signup, login, forgot-password x 2), desktop and tablet: 36 of 36 pass on `e5f51e6`. |
| 2 | WCAG 1.4.10 Reflow at 320, 360, 375, 390 px | PASS (local) | `public-qa` "reflow ...": 18 pages x 4 widths x 2 projects = 144 of 144 pass on `e5f51e6`, axe included at each width. Includes `/pricing` and `/id/pricing` with the seeded plans. BUG-010 and BUG-012 retested. |
| 3 | WCAG 2.4.2 Page titled | PASS (local) | "every marketing page has its own title" and "each sign-in screen has its own title", both projects: 4 of 4. Titles read: `Create your account · Restomate`, `Log in · Restomate`, `Reset your password · Restomate`; the English home title now ends in "· Restomate". BUG-011 retested. |
| 4 | Both languages: same page in each, canonical and hreflang, indexable, no leftovers | PASS (local) | `public-qa` "both languages ...": 16 of 16 (6 page pairs, plus the title tests above). The expected origin is built from `NEXT_PUBLIC_ROOT_DOMAIN` as `seo.ts` does (a spec assumption fixed after CI run 47728940471; not a product bug). |
| 5 | Pricing matches the database, both languages | PASS (local) | `public-qa` "pricing matches the database": plans, order, limits and trial in en and id, and an admin edit shows in both languages then is put back: 6 of 6. |
| 6 | Funnel payloads: each event once, opaque id, no personal data, masked URLs | PASS (local), **not rerun on `e5f51e6`** | `funnel-qa` passed on desktop and tablet on the first-run tree (`6b50df6` + `ac15283`), against a second server whose PostHog host is a local sink: the email, name, restaurant name, slug, password, confirmation token and session tokens never appear in any byte sent; `$ip` is `null` with `$geoip_disable: true` as designed. The later commits change the marketing header, titles, the pricing wrapper and how the banner is read, not the analytics code, but I did not run it again on the final head. |

Commands: `E2E_BASE_URL=http://localhost:<port> NEXT_PUBLIC_ROOT_DOMAIN=<host:port the server was started with> pnpm exec playwright test public-qa` and, for the funnel, `E2E_FUNNEL_BASE_URL` set to a server started with `NEXT_PUBLIC_POSTHOG_KEY=phc_qa_sink NEXT_PUBLIC_POSTHOG_HOST=http://127.0.0.1:4318`.

## Bugs
| ID | Severity | Task | Status |
|---|---|---|---|
| BUG-010 marketing header wider than a phone | S3 | M1-FE-01 (REYKI), fixed in #129 | closed, retested |
| BUG-011 sign-in screens share one title | S3 | M0-FE-06 (REYKI), fixed in #130 | closed, retested |
| BUG-012 pricing table labels widen the page | S3 | M1-FE-01 (REYKI), fixed in #132 | closed, retested |

PASS requires no open S1 or S2: none open.

## Not verified
- Automated axe finds roughly a third of WCAG issues. Not done by hand: screen-reader reading order, keyboard-only walkthrough, 200% zoom, focus visibility judged by eye.
- Real phone on 4G: not tested, only emulated widths. No Lighthouse run (M4).
- Local `next dev` only, not a production build, not a preview (Arcjet refuses automated clients there, PLAN §14). CI E2E on #132 (run 47739935578) was green.
- Indonesian copy was checked for presence and parity, not for translation quality.
- The funnel spec was not rerun on the final head (see row 6).

## Handoff
To ALAN. PASS (local) for M1-QA-03; MSA-T27 can be unblocked. The M1 sign-off is `docs/qa/M1-signoff.md` (MSA-T28).
