# Public data contract

What the marketing site reads without a session: the pricing packages and the demo link
(M1-BE-01). Result and code conventions of actions are in [README.md](./README.md); nothing here is
an action.

> Status: final for M1.

**Permissions:** none. Anyone, signed in or not. No cookie or header is read.

## `getPublicPackages()`

```ts
import { getPublicPackages } from "@/lib/actions/public/packages"; // server only
import type { PublicPackage } from "@/lib/actions/public/types"; // safe in a client component
```

No input. Returns `Promise<PublicPackage[] | null>`:

| Answer | Meaning                        | What the screen does     |
| ------ | ------------------------------ | ------------------------ |
| array  | The active and public packages | Cards and comparison     |
| `[]`   | No package is public           | Empty state              |
| `null` | The list could not be read     | Error state with a retry |

It never throws for a database or configuration failure. Call it from a Server Component **inside
`<Suspense>`** (the fallback is the loading state). Without it, a build that can't reach the
database fails.

The order is the packages' `sort_order`, then `key`. Show them in the order given.

| Field          | Type             | Notes                                                             |
| -------------- | ---------------- | ----------------------------------------------------------------- |
| `key`          | string           | Stable identifier. The database id is not public.                 |
| `name`         | string           | As the platform admin typed it (one language).                    |
| `description`  | string or `null` | The same.                                                         |
| `currency`     | string           | ISO 4217, for example `IDR`.                                      |
| `priceMonthly` | integer          | Smallest unit of `currency` (IDR has no decimals). May be 0.      |
| `priceYearly`  | integer          | The price for a year, same unit.                                  |
| `trialDays`    | integer          | 0 means no trial.                                                 |
| `limits`       | object           | `locations`, `staff`, `tables`: integer, or `null` for unlimited. |
| `features`     | object           | Booleans, listed below.                                           |

`features`: `onlinePayments`, `reservations`, `customers`, `customRoles`, `staffSchedules`,
`advancedReports`, `csvExport`, `themeCustomization`, `customDomain`, `loyalty`.

No price, plan name or limit is written in the frontend (M1-FE-02).

## Cache tag: `packages:public`

The list is cached with `'use cache'` and `cacheTag("packages:public")`, one entry for everyone.

**Whoever changes a package** (create, edit, archive, default, public flag, order) calls this from
the Server Action, after the write succeeded:

```ts
import { updateTag } from "next/cache";
import { PUBLIC_PACKAGES_TAG } from "@/lib/actions/public/types"; // "packages:public"

updateTag(PUBLIC_PACKAGES_TAG);
```

The next read then waits for fresh data. A change made outside the app (SQL, seed) shows within
about an hour. A failed read is not kept.

## `getDemoStorefrontUrl()`

```ts
import { getDemoStorefrontUrl } from "@/lib/actions/public/demo";
```

No input. Returns `string | null`: the Demo Restaurant's customer site,
`<scheme of NEXT_PUBLIC_APP_URL>//<NEXT_PUBLIC_ROOT_DOMAIN>/s/demo`. `null` when those two are not
set: hide the link. It is another host than the app's in general, so use a plain `<a href>`.

`/s/[slug]` is the placeholder route until M4. The page answers "not found" where the database has
no organization with the slug `demo`.

## `get_storefront(p_slug)` (customer site read)

Public read of a restaurant by slug (security definer, empty `search_path`). A suspended organization
returns `{ slug, suspended: true }`; an unknown slug returns no row (404). Otherwise `slug`, `name`,
`logo_url` and `locations`: **active locations only** (`is_active`), oldest first, each with `id`,
`name`, `address`, `timezone`, `currency`, `tax_bps`, `service_charge_bps`, `tax_on_service`. A
deactivated location is not shown or orderable on the customer site; if all are inactive the list is
empty (the database does not allow deactivating the last active one).

## Database

`public.get_public_packages()`: security definer, empty `search_path`, execute granted to `anon` and
`authenticated` only. Returns the columns above (snake_case) of packages with `is_active` and
`is_public`. The `packages` table itself stays closed to both roles. A new column on `packages` is
not public until a migration adds it to this function.
