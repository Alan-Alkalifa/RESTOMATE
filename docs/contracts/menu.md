# Contract: menu (M2-BE-06 to M2-BE-11)

Everything REYKI calls for the menu: categories, items, variants, modifier groups, order, location
overrides and sold out, images, realtime, the selection validator and the sample-data quick start.
Written so a screen can be built without reading the server code. Result shape, codes and the
`fieldErrors` convention: [README.md](./README.md). Stations and tables: [venue.md](./venue.md).
Staff access to locations: [staff.md](./staff.md). Onboarding steps: [onboarding.md](./onboarding.md).

```ts
import {
  saveCategory,
  deleteCategory,
  saveMenuItem,
  setMenuItemPublished,
  setMenuItemArchived,
  setMenuItemImage,
  removeMenuItemImage,
  saveModifierGroup,
  deleteModifierGroup,
  reorderMenu,
  setMenuOverride,
  setMenuSoldOut,
} from "@/lib/actions/menu/actions";
import { getMenu, getLocationMenu } from "@/lib/actions/menu/read"; // render inside <Suspense>
import * as schema from "@/lib/actions/menu/schemas"; // Zod, safe in a client component
import { DIETARY_TAGS, MENU_NAME_MAX /* … */ } from "@/lib/actions/menu/limits";
import { validateSelection, validateItemSelections } from "@/lib/actions/menu/selection";
import { isSoldOut, localDate, effectivePrice } from "@/lib/actions/menu/overrides";
import { menuTag, overridesTag } from "@/lib/actions/menu/tags";
import { subscribeToMenu } from "@/lib/supabase/menu-realtime"; // browser only
import { createSampleData } from "@/lib/actions/onboarding/actions";
```

## 1. The model

| Thing          | Rules                                                                                                                                                                                                                                          |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope          | The **menu is shared by the organization**. Each location can only change **price, hiding and sold out** (overrides, section 5).                                                                                                               |
| Category       | `name` (1 to 120), optional `description` (up to 1000), `isActive`. An inactive category hides its items from guests. Ordered. Deleted only when empty.                                                                                        |
| Item           | `name`, `description`, `price`, `taxBps`, `dietaryTags`, `isPublished`, optional image, a category, variants and modifier groups. **Archived, never deleted.**                                                                                 |
| Money          | **Whole IDR, integers**, 0 to 100,000,000, for prices and deltas. Never decimals. Format with the money helper on screen.                                                                                                                      |
| Tax            | `taxBps`: **basis points**, integer 0 to 10000 (1100 = 11%). **Blank means the location's rate** (null). 0 is a real "no tax".                                                                                                                 |
| Variants       | Up to 50 per item. Each: `name`, `price` (**absolute: it replaces the item's price**, it is not an add-on), `isDefault`. **At most one default.** Variant prices are what is sold; the item price is shown when there are none.                |
| Modifier group | `name`, `minSelect` (0 to 100), `maxSelect` (1 to 100, and `maxSelect >= minSelect`), up to 100 modifiers. Required single choice = min 1, max 1. Optional multi = min 0, max N.                                                               |
| Modifier       | `name`, `priceDelta` (0 or more, **added** to the price; blank = free), `isActive`. A modifier can be picked once (no quantity).                                                                                                               |
| Group links    | An item has up to 20 groups, each once, in order. A group can be on many items.                                                                                                                                                                |
| Dietary tags   | A fixed set, each at most once: `halal`, `vegetarian`, `vegan`, `spicy`, `contains_pork`, `contains_alcohol`, `contains_nuts`, `contains_seafood`, `gluten_free`, `dairy_free` (`DIETARY_TAGS`). Show a label per tag: the labels are REYKI's. |
| Published      | `isPublished` false (the default for a new item) hides the item from guests. An **archived** item is never published; restoring brings it back **unpublished**.                                                                                |
| Order          | `sortOrder` per list; use `reorderMenu`. Lists come back sorted.                                                                                                                                                                               |
| Snapshot       | Orders and bills copy names, prices and rates when made (M3). Editing the menu never changes a past order.                                                                                                                                     |

## 2. Rules every action shares

- **Input:** one argument, a plain object (nested lists are JSON: variants, modifiers, ids) or a flat `FormData`. The Zod schemas in `schemas.ts` are the same on the client and the server.
- **Permission:** `menu.manage` (Owner and Manager by default) for every write, except `setMenuSoldOut` (section 5). Reads need only an active membership.
- **Order of checks:** parse (`validation`), then the membership (`unauthenticated`, `no_membership`, `org_suspended`, `member_deactivated`), then the permission (`forbidden`), then the database, which checks again (RLS).
- **One transaction:** saving an item with its variants and groups, or a group with its modifiers, is one database call: it all happens or none of it does. The screen keeps what the user typed on any failure.
- **Message keys** are in the table of section 10; `fieldErrors` maps a field to keys, `form` is the whole form.
- **Codes every action can add:** `unauthenticated`, `no_membership`, `org_suspended`, `member_deactivated`, `forbidden`, `unavailable` (retry), `unknown`. They are not repeated below.
- **Cache:** every write refreshes a tag (`updateTag`), so the caller's next read is fresh at once. Tags hold ids only (section 4).

## 3. Actions

All return `ActionResult`. "Fields" lists the input; `orgId` (uuid) is always required (`menu.org.invalid`).

### Categories

| Action           | Fields                                                                    | Output   | Notes / errors                                                                                                         |
| ---------------- | ------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------- |
| `saveCategory`   | `id?` (absent creates), `name`, `description?`, `isActive` (default true) | `{ id }` | `name`: `menu.name.required` / `menu.name.too_long` / `menu.name.invalid`; `description`: `menu.description.too_long`. |
| `deleteCategory` | `id`                                                                      | `ok()`   | `conflict` `form: ["menu.in_use"]` when it still has items: move or archive them first.                                |

### Items

| Action                 | Fields                                                                                                                                                                                   | Output   | Notes / errors                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `saveMenuItem`         | `id?`, `categoryId`, `name`, `description?`, `price`, `taxBps?`, `dietaryTags[]`, `isPublished`, `variants[]` (`{ id?, name, price, isDefault }`), `groupIds[]` (strict: no other field) | `{ id }` | `categoryId`: `menu.category.invalid` (not a uuid), `menu.category.not_found` (not in this org); `price`: `menu.price.invalid`; `taxBps`: `menu.tax.invalid`; `dietaryTags`: `menu.dietary.invalid`; `variants`: `menu.variants.invalid`, `menu.variants.default` (two defaults); `groupIds`: `menu.groups.invalid`, and `not_found` `menu.group.not_found`. A variant `id` that isn't this item's: `not_found` `menu.variant.not_found`. |
| `setMenuItemPublished` | `id`, `published`                                                                                                                                                                        | `ok()`   | `not_found` `menu.item.not_found`. An archived item can't be published.                                                                                                                                                                                                                                                                                                                                                                   |
| `setMenuItemArchived`  | `id`, `archived` (default true)                                                                                                                                                          | `ok()`   | Archive: leaves the menu and is unpublished; rows stay. Restore: back, **unpublished**. `not_found` `menu.item.not_found`.                                                                                                                                                                                                                                                                                                                |

**Replace semantics:** variants and groups **not in the lists are removed** from the item; send the whole list. A variant or modifier that has an `id` is updated, without one it is created. Send the variants in order: the order of the array is the display order.

### Modifier groups

| Action                | Fields                                                                                         | Output   | Notes / errors                                                                                                                                                                                                         |
| --------------------- | ---------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `saveModifierGroup`   | `id?`, `name`, `minSelect`, `maxSelect`, `modifiers[]` (`{ id?, name, priceDelta, isActive }`) | `{ id }` | `minSelect` / `maxSelect`: `menu.group.bounds_invalid` (under 0 / 1, over 100, or max below min); `modifiers`: `menu.modifiers.invalid`; `not_found` `menu.modifier.not_found`. Modifiers not in the list are removed. |
| `deleteModifierGroup` | `id`                                                                                           | `ok()`   | `conflict` `menu.in_use` when an item still uses it: detach it first. `not_found` `menu.group.not_found`.                                                                                                              |

### Order

`reorderMenu({ orgId, kind, ids, parentId? })`: `kind` is `categories`, `items`, `groups`, `variants` (with `parentId` = the item) or `modifiers` (with `parentId` = the group). `ids` is the **whole list in the new order**, no repeats, up to 500. An id that doesn't belong refuses the whole call: `validation` `ids: ["menu.reorder.invalid"]` (a missing or surplus `parentId` is `parentId: ["menu.reorder.invalid"]`). Output `ok()`.

### Other errors (any write)

| Code         | `fieldErrors`                  | When                                                                 |
| ------------ | ------------------------------ | -------------------------------------------------------------------- |
| `validation` | `form: ["menu.field.invalid"]` | A value the database refused (too long, out of range, a bad format). |
| `validation` | `<field>: ["menu.id.invalid"]` | An id that is not a uuid.                                            |
| `conflict`   | `form: ["menu.duplicate"]`     | Two rows that must be different are the same.                        |
| `conflict`   | `form: ["menu.in_use"]`        | A row that something still uses (category with items, group in use). |

## 4. Reads and cache tags

Both reads need an **active membership** and are cached privately per user (a result is never shared between users); render inside `<Suspense>`. On failure the result is `unavailable` (never an empty menu). Every write above refreshes the right tag, so there is nothing to invalidate by hand.

### `getMenu({ orgId })` returns `MenuData`

The whole shared menu, in order, **archived items included** (filter on `archivedAt`). Tag: `menuTag(orgId)` = `org:<org id>:menu`.

```ts
type MenuData = {
  categories: { id; name; description: string | null; isActive: boolean; sortOrder: number }[];
  items: {
    id;
    categoryId;
    name;
    description: string | null;
    imagePath: string | null; // see section 6
    price: number;
    taxBps: number | null;
    dietaryTags: string[];
    isPublished: boolean;
    archivedAt: string | null;
    sortOrder: number;
    variants: { id; name; price: number; isDefault: boolean; sortOrder: number }[];
    groupIds: string[]; // attached groups, in order
  }[];
  groups: {
    id;
    name;
    minSelect: number;
    maxSelect: number;
    sortOrder: number;
    modifiers: { id; name; priceDelta: number; isActive: boolean; sortOrder: number }[];
  }[];
};
```

### `getLocationMenu({ orgId, locationId })` returns `LocationMenu`

The menu **as one location sees it**: the effective values after overrides. A member sees only locations they work at (Owner and Manager see all).

```ts
type LocationMenu = {
  items: {
    itemId;
    categoryId;
    price: number;
    priceOverridden: boolean;
    isAvailable: boolean;
    isHidden: boolean;
    isSoldOut: boolean;
  }[];
  variants: {
    itemId;
    variantId;
    price: number;
    priceOverridden: boolean;
    isAvailable: boolean;
    isHidden: boolean;
    isSoldOut: boolean;
  }[];
};
```

- `price` is the override when there is one (0 is a real price), else the base.
- `isAvailable`: published, not archived, its category active, and **not hidden at this location**.
- `isHidden`: this location's override hides it (`false` when there is no override). It says nothing about draft, archived or category state, so a draft item can be `isHidden: false` and `isAvailable: false`. A variant's `isHidden` is its own and does not follow its item's.
- `isSoldOut`: marked sold out **today in the location's timezone**. A variant is sold out when itself or its item is.
- Tags: `menuTag(orgId)` and `overridesTag(locationId)` = `location:<location id>:menu-overrides`. Cache lifetime is short (about a minute to serve, 5 minutes at most), because sold out ends at local midnight with no write.
- Join the two reads by `itemId`/`variantId`: `getMenu` for names and structure, `getLocationMenu` for price and state.

## 5. Overrides and sold out (per location)

An override changes how one location sees a shared item. It never changes the shared menu. Overrides and
sold out are location data: every caller needs access to that location (the Owner and Manager reach
every location). The shared menu stays organization-wide under `menu.manage`.

| Action            | Fields                                                                                                       | Output | Permission                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------------ | ------ | -------------------------------------------------------------------------------------------- |
| `setMenuOverride` | `locationId`, `itemId`, `variantId?`, `priceOverride` (blank = inherit), `isAvailable` (false = hidden here) | `ok()` | `menu.manage` **and access to that location**                                                |
| `setMenuSoldOut`  | `locationId`, `itemId`, `variantId?`, `soldOut` (default true)                                               | `ok()` | `menu.manage` or `pos.use`, **and access to that location** (so a cashier can mark sold out) |

- `setMenuOverride` writes both `priceOverride` and `isAvailable`. To change only the price, send `isAvailable: !isHidden` from `getLocationMenu`, **not** its `isAvailable` (that would hide a draft item, or one in an inactive category, at this location).
- Omit `variantId` to target the item; give it to target one variant (it must belong to the item).
- Setting the price blank **and** available again removes the override row; nothing is stored for "no change".
- `setMenuSoldOut` **never changes a price**. Sold out means "until the end of today at the location". It is stored as a **date in the location's timezone**, so it resets at local midnight with no write: nothing has to switch it back.
- **Compute "sold out today" from the location's local date**, never from the time of the last change or the browser's date: an override can read sold out yesterday and not today with no message in between. Use `isSoldOut(soldOutOn, timezone)` / `localDate(timezone)` when you have raw values, or just read `isSoldOut` from `getLocationMenu`. Refetch on focus and at local midnight.
- Errors: `validation` `priceOverride: ["menu.price.invalid"]` (outside 0 to 100,000,000), `not_found` `menu.location.not_found` (not this org's), `not_found` `menu.variant.not_found`, `not_found` `menu.item.not_found`, `forbidden` (no permission, or a location the member doesn't work at).
- Refreshes `overridesTag(locationId)`. POS views read the same tag.

## 6. Images

One image per item, in the public Storage bucket `menu-images`.

### `setMenuItemImage(formData)`

Send **`FormData`** (a file is not a plain object): `orgId`, `id` (the item), `image` (the file). Permission `menu.manage`.

**Rules:** JPEG, PNG or WebP; at most **2 MB** (2,097,152 bytes); **no SVG**. The server checks the declared type **and the file's first bytes**, and they must agree. Pre-check size and type on the client for a faster answer; the server is the authority.

**Output:** `ok({ imagePath })`, the object name `<org id>/<item id>/<32 hex>.<png|jpg|webp>` (a new name every time). Show it with `supabase.storage.from("menu-images").getPublicUrl(imagePath)`; `getMenu` also returns `imagePath` per item. Replacing deletes the old object. Refreshes `menuTag`.

| Code         | `fieldErrors`                     | When                                                                  |
| ------------ | --------------------------------- | --------------------------------------------------------------------- |
| `validation` | `image: ["menu.image.invalid"]`   | No file, an empty file, or not a file.                                |
| `validation` | `image: ["menu.image.too_large"]` | Over 2 MB.                                                            |
| `validation` | `image: ["menu.image.type"]`      | Not JPEG, PNG or WebP by its declared type or by its bytes (SVG too). |
| `not_found`  | `form: ["menu.item.not_found"]`   | The item is not in this organization.                                 |
| `forbidden`  |                                   | No `menu.manage`, or Storage refused the write.                       |

### `removeMenuItemImage({ orgId, id })`

Clears the image and deletes the object. Removing when there is none is not an error. Output `ok()`.

### Storage and clean-up

- Bucket `menu-images`: public read **by URL only**; limit 2 MB; MIME `image/png`, `image/jpeg`, `image/webp`. Listing is closed; another organization can't write, overwrite, list or delete.
- Object name `<org id>/<item id>/<name>.<png|jpg|webp>`, exactly two folders.
- **Archived items keep their image for 30 days.** There is no cron: the next image write in the same organization removes images of items archived more than 30 days ago (at most 50 per write). A restored item within 30 days keeps its image. A failure there never fails the write; it is tried again at the next one.

## 7. Realtime

Menu changes are broadcast per location.

- Supabase Realtime **broadcast**, **private**, one channel per location: topic `location:<location id>:menu`, event `menu_changed`. Payload `{ kind, id }`: **ids and a kind only** (no names or prices). The client refetches.

| `kind`           | Changed                                                                             | `id`         |
| ---------------- | ----------------------------------------------------------------------------------- | ------------ |
| `item`           | an item: created, edited, published, archived, its variants or modifier-group links | the item     |
| `category`       | a category: created, renamed, reordered, deleted                                    | the category |
| `modifier_group` | a modifier group or one of its modifiers                                            | the group    |
| `override`       | a price override, hidden at the location, or sold out                               | the item     |

- A change to the **shared** menu is sent on the channel of **every active location** of the organization. An **override** goes only to its own location. A deactivated location gets nothing.
- Sent in the same transaction as the change (a message exists only if the change committed), once per `(location, kind, id)` per transaction. A broadcast problem never fails a menu write.
- **Not sent:** a sold-out date lapsing at the location's local midnight (no write happens). **Compute "sold out today" from the location's local date, not from the time of the last message**; refetch on focus or at local midnight.
- Latency: a sold-out toggle and a price override reach a subscriber well under 2 seconds (measured on the local stack).
- **Who can join:** members who can reach the location (Owner and Manager every location, others where they work), in an active organization and active themselves. Anyone else (another organization, no access, non-member, `anon`) fails to join and gets nothing. Clients cannot send. Guest views are M4 and use their own mechanism.

```ts
const sub = await subscribeToMenu(
  browserClient, // the signed-in browser client
  locationId,
  (change) => refetch(), // { kind: "item" | "category" | "modifier_group" | "override" | "resync"; id: string | null }
  (status) => setBanner(status), // "connected" | "reconnecting" | "error"
);
await sub.unsubscribe(); // on unmount or when the location switches
```

- **Subscribe** once per location screen. The helper calls `realtime.setAuth()`; after a token refresh the Supabase client keeps it.
- **Refetch on change:** call `getLocationMenu` (and `getMenu` for `item`, `category`, `modifier_group`) again, **once per burst**: several messages can arrive together. The `id` lets a screen update only that row.
- **Reconnect:** Realtime does not replay missed messages. When the connection drops and comes back, the helper calls `onChange({ kind: "resync", id: null })` once: refetch everything. `onStatus` goes `reconnecting` then `connected`; show the **offline banner** in between.
- **Error:** `onStatus("error")` on the first join means the user may not join this location (no access, or signed out). Do not retry in a loop; render from a normal fetch.

## 8. The selection validator

One validator, shared by the menu screens and by orders (M3), so both agree. Pure, safe in a client component.

```ts
validateSelection({ minSelect, maxSelect, modifierIds }, selectedIds)
  // { ok: true } | { ok: false, problem: "too_few" | "too_many" | "duplicate" | "unknown_modifier" }
validateItemSelections(groupsById: Map<string, rule>, selectedByGroup: Map<string, string[]>)
  // { ok: true } | { ok: false, problems: { groupId, problem: … | "unknown_group" }[] }
```

`modifierIds` are the group's **active** modifiers. A group with `minSelect` 1 and a missing entry is `too_few`. A pick for a group the item doesn't have is `unknown_group`. The problems are codes for the screen to turn into text; they are not message keys.

## 9. Sample data (quick start)

An optional step in onboarding: `createSampleData({ orgId | orgSlug, language })` from `@/lib/actions/onboarding/actions`. `language` is `"en"` or `"id"` (`onboarding.language.invalid`), the owner's language: names come out in it.

**Permission:** `menu.manage` **and** `tables.manage`. It uses the organization's first active location (see [venue.md](./venue.md) for areas and tables).

**What it makes** (placeholder IDR, ordinary data the owner can edit or archive):

- **Food / Makanan:** Nasi Goreng (Regular 25,000, Jumbo 33,000; required "Spice level / Tingkat pedas": exactly 1 of Mild, Medium, Hot; optional "Extra / Tambahan": Egg / Telur +5,000), Mie Goreng 23,000, Sate Ayam (10 sticks 30,000, 20 sticks 55,000).
- **Drinks / Minuman:** Es Teh Manis (Regular 8,000, Large 11,000), Kopi Susu (Hot 18,000, Iced 18,000).
- Five **published** items; dietary tags where they fit. One area, "Indoor" / "Dalam ruangan", with tables **T1 to T6**, capacity 4, in a 3 by 2 grid.

**Output:** `ok({ alreadyDone, itemsCreated, tablesRequested, tablesCreated })`

| Case                              | `alreadyDone` | `itemsCreated` | `tablesRequested` | `tablesCreated`         |
| --------------------------------- | ------------- | -------------- | ----------------- | ----------------------- |
| First call                        | false         | 5              | 6                 | 6, or fewer (see below) |
| Any later call (language ignored) | true          | 0              | 6                 | 0                       |

- **Once per organization** (own table `sample_data_runs`, readable by `menu.manage`). A second call is a **no-op, not an error**: hide the offer when `alreadyDone` is true or the run exists.
- **Plan limit:** tables follow the package's `max_tables` (active tables already there count). When fewer than 6 fit it makes what fits: `tablesCreated < tablesRequested`. **Say so** ("Your plan allows N tables, so we added N"). The menu has no plan limit.
- **All or nothing:** a failure leaves no menu, no area, no tables and no run record. Refreshes the menu and setup-progress tags.

| Code         | `fieldErrors`                                        | When                                      |
| ------------ | ---------------------------------------------------- | ----------------------------------------- |
| `validation` | `language: ["onboarding.language.invalid"]`, `orgId` | A bad input.                              |
| `forbidden`  |                                                      | Missing `menu.manage` or `tables.manage`. |
| `not_found`  | `form: ["onboarding.sample.location_not_found"]`     | The organization has no active location.  |

## 10. Message keys REYKI must add (en and id)

None of these exists yet in `apps/web/messages`. Keys are stable; the server never sends text.

| Key                                    | When                                                               |
| -------------------------------------- | ------------------------------------------------------------------ |
| `menu.org.invalid`                     | The organization id is not valid.                                  |
| `menu.id.invalid`                      | An id is not a uuid.                                               |
| `menu.location.invalid`                | The location id is not a uuid.                                     |
| `menu.location.not_found`              | The location is not in this organization.                          |
| `menu.category.invalid`                | The category id is not a uuid.                                     |
| `menu.category.not_found`              | The category is not in this organization.                          |
| `menu.item.not_found`                  | The item does not exist.                                           |
| `menu.group.not_found`                 | The modifier group does not exist.                                 |
| `menu.variant.not_found`               | The variant does not exist.                                        |
| `menu.modifier.not_found`              | The modifier does not exist.                                       |
| `menu.name.required`                   | A name is empty.                                                   |
| `menu.name.too_long`                   | A name is over 120 characters.                                     |
| `menu.name.invalid`                    | A name the database refused.                                       |
| `menu.description.too_long`            | A description is over 1000 characters.                             |
| `menu.price.invalid`                   | A price, delta or override is not a whole number 0 to 100,000,000. |
| `menu.tax.invalid`                     | Tax is not a whole number of basis points 0 to 10000.              |
| `menu.dietary.invalid`                 | An unknown or repeated dietary tag.                                |
| `menu.variants.invalid`                | The variant list is invalid (over 50, or a bad entry).             |
| `menu.variants.default`                | More than one default variant.                                     |
| `menu.groups.invalid`                  | The group list is invalid (over 20, repeats, or a bad entry).      |
| `menu.modifiers.invalid`               | The modifier list is invalid (over 100, or a bad entry).           |
| `menu.group.bounds_invalid`            | Min and max choices don't fit (max under min, or out of range).    |
| `menu.reorder.invalid`                 | The order list is wrong for this kind of list.                     |
| `menu.field.invalid`                   | Any other invalid value.                                           |
| `menu.in_use`                          | The category or group is still used.                               |
| `menu.duplicate`                       | It duplicates something that exists.                               |
| `menu.image.invalid`                   | No image, an empty file, or a path that isn't the item's.          |
| `menu.image.too_large`                 | The image is over 2 MB.                                            |
| `menu.image.type`                      | The image is not JPEG, PNG or WebP.                                |
| `onboarding.language.invalid`          | The sample-data language is not `en` or `id`.                      |
| `onboarding.sample.location_not_found` | The organization has no active location for the sample data.       |

Plus the screens' own text: labels for the dietary tags, the sold-out and hidden states, "N of 6 tables added", and the offline banner. `menu.manage` and the other permission names are keys of the permission list, not messages.

## 11. Database (for reference)

Tables `menu_categories`, `menu_items`, `item_variants`, `modifier_groups`, `modifiers`, `item_modifier_groups`, `location_menu_overrides`, `sample_data_runs`; views `location_menu_items`, `location_menu_variants` (both have `is_hidden`). RLS on all: read for active members, write for `menu.manage`. Functions (security definer, `authenticated` only, permission checked inside): `save_menu_item`, `save_modifier_group`, `set_menu_override`, `set_menu_sold_out`, `set_menu_item_image`, `stale_menu_images`, `clear_menu_image_paths`, `create_sample_data`. Error messages raised: `FORBIDDEN`, `UNAUTHENTICATED`, `NAME_INVALID`, `PRICE_INVALID`, `VARIANTS_INVALID`, `GROUPS_INVALID`, `MODIFIERS_INVALID`, `REORDER_INVALID`, `CATEGORY_NOT_FOUND`, `GROUP_NOT_FOUND`, `ITEM_NOT_FOUND`, `VARIANT_NOT_FOUND`, `MODIFIER_NOT_FOUND`, `IMAGE_PATH_INVALID`, `LOCATION_NOT_FOUND`, `LANGUAGE_INVALID`, each mapped above to a code and key. Realtime: trigger `private.menu_broadcast()` on the menu tables; `private.can_join_menu_channel(topic)` and policy `menu_channel_receive` (select, broadcast only) on `realtime.messages`.
