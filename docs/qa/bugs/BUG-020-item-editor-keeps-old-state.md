# BUG-020: The item editor keeps its old state, so saving overwrites another item or undoes a newer price

| | |
|---|---|
| Task ID | M2-FE-06 item editor (MVA-T22, #175), `menu/_components/item-editor.tsx` and `editor-page.tsx`; fix is MVA-T38 |
| PR / commit | #175; tested on the M2 integration tree (`qa-m2-integration-2`) |
| Severity | S1: data loss and money. A menu item is silently overwritten, and a newer price is silently reverted |
| Owner (from PLAN 1.1) | REYKI |
| Found by / date | DAVIN / 2026-12-14 |
| Environment | local stack, **production build** (`next build` + `next start`), Chromium, 1440x900 and 1280x800 touch. Not checked on `next dev` |

## Steps (new item)
1. Menu → Add item → name "Soto", price 20000 → Save item.
2. Press Add item again.

**Expected:** an empty form; saving "Rawon" adds a second item.
**Actual:** the form still holds "Soto" and 20000. Saving "Rawon" changes Soto into Rawon: the database has one item. 2 of 2 (desktop, tablet).

## Steps (existing item)
1. Open "Soto" (price 20000), then Back to menu.
2. Someone else changes the price to 55000.
3. Open "Soto" again and press Save item without touching anything.

**Expected:** the editor shows 55000.
**Actual:** it shows 20000, and saving writes 20000 back. Seen on desktop.

## Cause (likely, not proven)
With Cache Components, Next keeps screens you left mounted and hidden. `ItemEditor` is keyed `item?.id ?? "new"` and copies the item into state once, so coming back restores the old draft and saved id. A second, hidden "Item image" in the DOM shows the earlier screen is still there.

## Evidence
`apps/web/e2e/m2-menu.e2e.ts`, "adding a second item starts from an empty form":
```
the form for Rawon starts empty    Expected: ""    Received: "Soto"
Expected: "Soto:20000,Rawon:30000"    Received: "Rawon:30000"
```
"reopening an item shows what is stored now":
```
first open: 20000
reopened: 20000 stored: 55000
after saving without touching anything, stored: 20000
```

## Retest (filled after the fix)
| Date | Commit | Result | Regression run on |
|---|---|---|---|
| 2026-12-14 | M2 heads with MVA-T38 (#168 `fc6c8977`, #169 `d2c0076a`, #170 `c8c38e67`, #171 `11b654cf`, #174 `de480294`, #175 `eeb897f8`, #176 `6f232dc8`, #177 `5b43a3c3`) | PASS on all 8 screens, production build, desktop and emulated tablet: a second add starts empty; after a change in a second signed-in browser, return by link, BACK and FORWARD shows the stored value and Save unchanged keeps it; a dialog left open is closed | led to BUG-025 (Areas); unsent text in the inline add-area and add-station fields is kept on return |
