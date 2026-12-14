# M2 venue report (M2-QA-02, MVA-T27)

Date: 2026-12-14. Tester: DAVIN. Tree: `qa-m2-integration` = `main` plus the M2 stack tops, including REYKI's heads of #168–#171, #174–#179 (#170 `ae35f14`). Environment: local Supabase stack, `next dev`, Chromium. Projects: desktop 1440x900 and **emulated** tablet 1280x800 touch. No physical tablet, phone or printer was used. Never production.

## Verdict

**PASS** for the venue walkthrough on both projects, and for scan and rotation. Open: BUG-017 (S3), BUG-018 (S4). No open S1 or S2 from this task.

**Update (2026-12-14):** BUG-017 is fixed (`31f4588`, MVA-T37) and retested. Its test is no longer marked `test.fail`, and its first click is repeated until saved, because it could land before hydration on a slow `next dev`. This branch is now based on `qa-m2-integration-4`.

## Walkthrough (`apps/web/e2e/m2-venue.e2e.ts`)

| Check | Result |
|---|---|
| Locations: add, edit, deactivate with a reason, reactivate, usage against the plan limit | PASS |
| All-locations staff: a member switched to "all" reaches a location added later; the invite form offers it | PASS |
| Refusal when the member may not grant "all" | PASS at the database only (`all_locations.test.sql`); the screen message was not exercised |
| Areas: add, reorder | PASS, except quick back-and-forth: BUG-017 |
| Floor plan: new tables don't overlap, are at least 40 px, the plan fits without scrolling | PASS |
| Text on the smallest tables | PASS: label and seat number, 11 px or more, not clipped. Narrow tables show the number without "seats" |
| Drag by finger (tablet) or mouse (desktop), save, reload keeps the position | PASS |
| Offline: the bar says changes aren't saved; the save fails, nothing is written, the layout is kept and saves on retry | PASS |
| Downloaded PNG decodes (jsQR) to `<scheme>://<slug>.<root>/t/<token>` | PASS |
| Printed A4 sheet and table tents (print media): every code decodes; 4 codes on 1 sheet, 4 tents on 4 pages | PASS |
| Regenerate: the old token no longer resolves, the new one does, download gives the new code | PASS |
| `Date.now` prerender warning (BUG-004) on the new M2 pages, with `main` merged in | Not seen |

The offline sentence "Changes aren't saved while offline" holds on the screens that show it: the app has no offline queue.

## Runs

- Desktop: the 4 venue tests passed (BUG-017's fails as expected).
- Tablet: 4 of 4 passed in two separate runs. In one 20-minute run with both projects back to back, the tablet locations edit and the walkthrough's area step timed out (a save or re-read took over 60–90 s on this slow sandbox); neither reproduced alone. Worth watching in CI.

## Not covered

- A real 10" tablet, scanning a printed sheet with a phone: the project owner's check.
- Accepting an invitation from the delivered email: local mail delivery is `log`, which records no link. The accept page is covered by `invitation-links.e2e.ts`.
- What the old or new table URL shows in a browser: the customer route is M4.
- Menu, sold-out and stations screens: MVA-T28.
- The M1 fixes BUG-004 and BUG-005 were retested with #96.

## Added dependencies (test only)

`jsqr` 1.4.0 (Apache-2.0), `pngjs` 7.0.0 (MIT), `@types/pngjs` 6.0.5 (MIT), used only from `apps/web/e2e`.
