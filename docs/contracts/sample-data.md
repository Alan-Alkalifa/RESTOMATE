# Contract: sample data (M2-BE-11)

An optional quick start in onboarding. `docs/contracts/menu.md` (M2-BE-13) will fold this in.

```ts
import { createSampleData } from "@/lib/actions/onboarding/actions";
```

## `createSampleData({ orgId | orgSlug, language })`

| Field                | Rules                                                                               |
| -------------------- | ----------------------------------------------------------------------------------- |
| `orgId` or `orgSlug` | exactly one: `onboarding.org.invalid`                                               |
| `language`           | `"en"` or `"id"`, the owner's language: `language: ["onboarding.language.invalid"]` |

**Permission:** `menu.manage` **and** `tables.manage` (Owner and Manager by default). The action uses the organization's first active location.

**What it makes** (placeholder IDR, all ordinary data the owner can edit or archive):

- **Food / Makanan:** Nasi Goreng (Regular 25,000, Jumbo 33,000; required "Spice level / Tingkat pedas": choose exactly 1 of Mild, Medium, Hot; optional "Extra / Tambahan": Egg / Telur +5,000), Mie Goreng 23,000, Sate Ayam (10 sticks 30,000, 20 sticks 55,000).
- **Drinks / Minuman:** Es Teh Manis (Regular 8,000, Large 11,000), Kopi Susu (Hot 18,000, Iced 18,000).
- Variant prices are absolute (they replace the base). Items are published; dietary tags `halal`, `spicy`, `vegan` where they fit.
- One area, "Indoor" / "Dalam ruangan", with tables **T1 to T6**, capacity 4, in a 3 by 2 grid (`pos_x` 120, 340, 560; `pos_y` 120, 340).
- Names come out in the chosen language (English item names carry the Indonesian name where it helps, for example "Fried rice (Nasi Goreng)").

**Output:** `ok({ alreadyDone, itemsCreated, tablesRequested, tablesCreated })`

| Case                                     | `alreadyDone` | `itemsCreated` | `tablesRequested` | `tablesCreated`         |
| ---------------------------------------- | ------------- | -------------- | ----------------- | ----------------------- |
| First call                               | false         | 5              | 6                 | 6, or fewer (see below) |
| Any later call (the language is ignored) | true          | 0              | 6                 | 0                       |

- **Once per organization**, recorded in `sample_data_runs` (its own table, keyed by org). A second call is a no-op and not an error: hide the offer when `alreadyDone` is true, or when the run exists (members with `menu.manage` can read `sample_data_runs`).
- **Plan limits:** the tables go through `create_area` / `create_table`, so they follow `max_tables` of the package, counting active tables the organization already has. When fewer than 6 fit, it makes what fits and `tablesCreated < tablesRequested`: **say so** ("Your plan allows N tables, so we added N"). The menu has no plan limit and is always made.
- **All or nothing:** any failure leaves no menu, no area, no tables and no run record.
- Refreshes the menu cache tag and the setup-progress tag.

**Errors**

| Code                                                                                                | `fieldErrors`                                        | When                                      |
| --------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | ----------------------------------------- |
| `validation`                                                                                        | `language: ["onboarding.language.invalid"]`, `orgId` | A bad input.                              |
| `forbidden`                                                                                         | none                                                 | Missing `menu.manage` or `tables.manage`. |
| `not_found`                                                                                         | `form: ["onboarding.sample.location_not_found"]`     | The organization has no active location.  |
| `unauthenticated`, `no_membership`, `org_suspended`, `member_deactivated`, `unavailable`, `unknown` | none                                                 | As in [README.md](./README.md).           |

New message keys for the en and id files: `onboarding.language.invalid`, `onboarding.sample.location_not_found`, and the screen's own text for "N of 6 tables added".

## Database

`public.create_sample_data(p_org_id, p_location_id, p_language)` returns `(already_done, items_created, tables_requested, tables_created)`; security definer, `menu.manage` and `tables.manage` checked inside, execute for `authenticated` only. It calls `save_modifier_group`, `save_menu_item`, `create_area` and `create_table`: ADIT's tables are never written directly. Errors: `UNAUTHENTICATED`, `FORBIDDEN`, `LANGUAGE_INVALID`, `LOCATION_NOT_FOUND`. Table `public.sample_data_runs (org_id pk, location_id, language, tables_created, created_by, created_at)`: select for `menu.manage`; no client write.
