# BUG-010 (S3, CLOSED 2026-12-07): the marketing header is wider than a phone, so every marketing page scrolls sideways and "Get started" is clipped

| | |
|---|---|
| Task ID | M1-FE-01 Marketing (`apps/web/app/_marketing/_components/chrome.tsx`, the header shared by Home, Features, Demo, Pricing, Terms, Privacy, in both languages) |
| PR / commit | found on `msa-t27-public-pages-qa` over #124's head `6b50df6` plus `origin/main` `ac15283` (no product file differs) |
| Severity | **S3**: the page still works (scroll sideways), but it fails WCAG 2.1 AA 1.4.10 Reflow, which is the "Done when" of M1-QA-03. Reasonable to call S2 if the owner counts a clipped main call-to-action on every common phone as "core flow broken". |
| Owner (PLAN 1.1) | REYKI |
| Found by / date | DAVIN / 2026-12-06 (M1-QA-03) |
| Environment | local, `next dev`, Chromium, viewport widths 320, 360, 375, 390, 414 |

## Steps
1. Open `/` (or any marketing page, `/id` too) in a window 375 px wide (an iPhone, or any phone 320 to 390 px wide).
2. Look at the header: the nav links, then the language picker, "Log in" and "Get started".
3. Scroll or swipe sideways.

## Expected
Nothing is wider than the window (WCAG 1.4.10): the header controls wrap or fold into a menu, and "Get started" is fully visible.

## Actual
The row holding the language picker, "Log in" and "Get started" is 375 px wide on its own. With the 16 px page padding the document is 391 px wide, so the page scrolls sideways on every phone narrower than 391 px (320, 360 and 375 by 16 px; a 390 px phone by 1 px) and "Get started" is cut off at the right edge (screenshot at 375 px: the button text touches the edge and the button is clipped).

```
home width 320 scrollWidth 391
home width 360 scrollWidth 391
home width 375 scrollWidth 391
home width 390 scrollWidth 391
home width 414 scrollWidth 414      (fits)
element past the edge at 320 px: div.flex.items-center.gap-3 (right = 391, width = 375)
                                 a (Get started) right = 391
Indonesian pages: scrollWidth 348 at 320 px (the picker label is shorter)
```
The same header is on all twelve marketing pages (6 pages x 2 languages), so all twelve fail. The pricing comparison table is also wider than the window (`min-w-[40rem]`); it must be in its own horizontally scrolling region (the accepted pattern for a data table). The test lists any element past the edge that is not inside such a region, so it will say if the table is a second cause.

Failing tests (marked as expected failures until fixed): `public-qa.e2e.ts`, "reflow: no horizontal scroll ..." for each marketing page at 320 px and at 375 px.

## Retest (filled after the fix)
| Date | Commit | Result | Regression run on |
|---|---|---|---|
| 2026-12-07 | `e5f51e6` (fix: #129 `a27a620`) | **Fixed.** Header controls wrap on phones. No marketing page scrolls sideways at 320, 360, 375 or 390 px, in English and Indonesian, on desktop and tablet (`public-qa` reflow, 144 of 144, axe at each width). The pricing page needed a second fix, filed as BUG-012. | axe on all 18 public pages (36 of 36), canonical/hreflang and titles (16 of 16), pricing match (6 of 6) |
