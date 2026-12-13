# Platform admin contract

Tenants, packages, platform settings, the maintenance banner and the signup switch (M1-BE-04 to
M1-BE-08). Result and code conventions are in [README.md](./README.md). The other M1 backend work by
the same owner is written elsewhere:

| Task     | What                           | Where                                                                                 |
| -------- | ------------------------------ | ------------------------------------------------------------------------------------- |
| M1-BE-12 | Onboarding and branding schema | [organization.md](./organization.md#schema-onboarding-and-branding-m1-be-12) (schema) |
| M1-BE-13 | First location                 | [locations.md](./locations.md)                                                        |

## Rules for every admin screen (`/admin/...`)

- Every action here calls `requirePlatformAdmin()` itself, before it reads the input. The page still
  calls it too, to decide what to render.
- Read inside `<Suspense>`. Never cache a result of these actions: they carry owner names and emails.
- Never put those names or emails in logs, analytics or URLs.

Every action can answer these, so the tables below don't repeat them:

| Code                 | Screen                                       |
| -------------------- | -------------------------------------------- |
| `unauthenticated`    | Redirect to `/login?next=<this page>`.       |
| `not_platform_admin` | 404.                                         |
| `unavailable`        | Error state with retry. Nothing was changed. |
| `unknown`            | Generic error with retry.                    |

Any field error that has no key of its own is `platform.field.invalid`.

### Input types: read this before building a form

| Actions                                                                 | Accept                                                                           |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `listTenants`, `getTenant`, `sendOwnerPasswordReset`, `setTenantStatus` | A plain object or a `FormData`.                                                  |
| `archivePackage`, `setDefaultPackage`                                   | A plain object or a `FormData`.                                                  |
| `createPackage`, `updatePackage`, every settings setter (`set...`)      | **A plain object only**, with real booleans, numbers, arrays and nested objects. |

The last row is an exception to README.md: those schemas do not turn strings into numbers or
booleans, so a `FormData` answers `validation`. Build the object from the form state, validate it
with the same schema on the client, and call the action with it (not through `<form action>`).

---

## Tenants (M1-BE-04, M1-BE-05)

| Import                                               | From                                            |
| ---------------------------------------------------- | ----------------------------------------------- |
| `listTenants`, `getTenant`, `sendOwnerPasswordReset` | `@/lib/actions/platform/tenants/actions`        |
| their schemas, types and limits                      | `@/lib/actions/platform/tenants/schemas`        |
| `setTenantStatus`                                    | `@/lib/actions/platform/tenants/status`         |
| its schema and limits                                | `@/lib/actions/platform/tenants/status-schemas` |

The `schemas` files are safe in a client component.

### `listTenants(input?)`

Newest signup first. Every field is optional; a blank string counts as not sent, so the page's search
params can be passed as they are.

| Field        | Rules                                                                                     | Key                        |
| ------------ | ----------------------------------------------------------------------------------------- | -------------------------- |
| `search`     | Part of a name or web address (slug), any case, at most 120. `%` and `_` are plain text.  | `platform.search.invalid`  |
| `packageKey` | A package key. Matches the **current** subscription. Fill the filter from `listPackages`. | `platform.package.invalid` |
| `status`     | `"active"` or `"suspended"`.                                                              | `platform.status.invalid`  |
| `page`       | Whole number from 1 (default 1).                                                          | `platform.page.invalid`    |
| `pageSize`   | 1 to 100 (default 20).                                                                    | `platform.page.invalid`    |

**Output:** `ok(TenantList)`

```ts
type TenantList = {
  tenants: {
    orgId: string;
    name: string;
    slug: string;
    status: "active" | "suspended";
    signedUpAt: string; // ISO 8601
    plan: { key: string; name: string; subscriptionStatus: string } | null; // trialing | active | past_due
    locationCount: number;
    lastActivityAt: string | null;
  }[];
  total: number; // every match, not only this page
  page: number;
  pageSize: number;
};
```

- `plan: null`: no current subscription. Show "no plan".
- `lastActivityAt` is the latest of an audit entry the restaurant caused and a sign-in by an active
  member. It is not "last order". Null: show "no activity".
- A page past the end gives `tenants: []` with the real `total`.

**Errors:** `validation`.

### `getTenant({ orgId })`

```ts
type Usage = { used: number; limit: number | null }; // null = unlimited

type TenantDetail = {
  tenant: {
    orgId: string;
    name: string;
    slug: string;
    status: "active" | "suspended";
    currency: string;
    timezone: string;
    signedUpAt: string;
  };
  usage: { locations: Usage; staff: Usage; tables: Usage };
  subscriptions: {
    id: string;
    packageKey: string;
    packageName: string;
    status: string; // trialing | active | past_due | canceled
    trialEndsAt: string | null;
    currentPeriodStart: string;
    currentPeriodEnd: string | null;
    canceledAt: string | null;
    createdAt: string;
  }[]; // newest first; at most one is not canceled
  owners: { userId: string; fullName: string | null; email: string | null }[]; // active Owners
  audit: {
    id: string;
    action: string;
    entityType: string | null;
    entityId: string | null;
    actorId: string | null;
    reason: string | null;
    createdAt: string;
  }[]; // newest 20
};
```

| `fieldErrors` / code                            | When                |
| ----------------------------------------------- | ------------------- |
| `validation`, `orgId: ["platform.org.invalid"]` | Not a uuid.         |
| `not_found`                                     | No such restaurant. |

- **Usage:** no current subscription means `limit: 0`, so `used` can be above `limit`: show it as
  over the limit, not as an error. A meter must also cope with `limit: null` and `limit: 0`.
- **`usage.staff.used` is what the staff limit counts:** active members plus open (not accepted, revoked
  or expired) invitations. Label it "staff and open invitations", not "active staff".
- **`locationCount` and `usage.locations.used` count active locations**, as the location limit does.
- **`usage.tables.used` counts active tables** across the organization, as the table limit does.
- **Audit** entries are ids and an action name (such as `location.created`,
  `platform.org_suspended`, `platform.owner_password_reset_requested`). Show an unknown action name
  as it is.
- **`reason`** is the text an admin gave, on `platform.org_suspended` and `platform.org_reactivated`
  entries; `null` on every other entry. Show it as plain text. Only the newest 20 entries are
  returned, so an older reason may not be among them.
- Empty states: no owners, no subscriptions, no audit entries.

### `setTenantStatus({ orgId, status, reason })`

Suspend and reactivate.

| Field    | Rules                                                       | Key                       |
| -------- | ----------------------------------------------------------- | ------------------------- |
| `orgId`  | uuid                                                        | `platform.org.invalid`    |
| `status` | `"suspended"` or `"active"`                                 | `platform.status.invalid` |
| `reason` | Required, trimmed, 3 to 500 characters (`STATUS_REASON_*`). | `platform.reason.invalid` |

**Output:** `ok()`

| Code         | `fieldErrors`                         | When                                    |
| ------------ | ------------------------------------- | --------------------------------------- |
| `validation` | the field keys above                  | An input rule.                          |
| `conflict`   | `form: ["platform.status.unchanged"]` | The restaurant already has that status. |
| `not_found`  | none                                  | No such restaurant.                     |

- **Effect, from the next request:** the restaurant's admin pages answer `org_suspended` (the
  suspended notice) and its customer site says "temporarily unavailable". Reactivating restores both.
- **The reason is for platform admins:** it shows in the tenant detail's audit entries. Say on the
  form that it is never shown to the restaurant.
- **Audit:** `platform.org_suspended` or `platform.org_reactivated`, with the admin and the reason.
  Restaurants can't read `platform.*` entries.
- **Cache tags refreshed:** `org:<orgId>:package`, and `user:<userId>:memberships` and
  `org:<orgId>:member:<userId>` for each member.
- Ask for confirmation, and reload the detail after `ok`.

### `sendOwnerPasswordReset({ orgId, userId })`

Sends one owner the same email as "forgot password".

| Field    | Rules                        | Key                      |
| -------- | ---------------------------- | ------------------------ |
| `orgId`  | uuid                         | `platform.org.invalid`   |
| `userId` | uuid, from `owners[].userId` | `platform.owner.invalid` |

**Output:** `ok()`

| Code           | When                                                                          |
| -------------- | ----------------------------------------------------------------------------- |
| `validation`   | An input rule.                                                                |
| `not_found`    | Not an active Owner of that restaurant (any more), or the owner has no email. |
| `rate_limited` | Auth refused another email so soon. Say "try again in a few minutes".         |
| `unavailable`  | The email may not have been sent.                                             |

- **Audit:** `platform.owner_password_reset_requested` is written **before** sending, so an entry
  means "requested", also when the email then failed.
- Ask for confirmation and disable the button while it runs.

---

## Packages (M1-BE-06)

Actions from `@/lib/actions/platform/packages/actions`; schemas and types from
`@/lib/actions/platform/packages/schemas` (safe in a client component). Feature keys are
`FEATURE_KEYS` (listed in [auth.md](./auth.md)).

```ts
type AdminPackage = {
  id: string;
  key: string;
  name: string;
  description: string | null;
  currency: string; // three capital letters
  priceMonthly: number; // smallest unit; IDR has no decimals (150000 = Rp150.000)
  priceYearly: number;
  trialDays: number;
  maxLocations: number | null; // null = unlimited
  maxStaff: number | null;
  maxTables: number | null;
  features: Record<FeatureKey, boolean>;
  isPublic: boolean; // on the pricing page
  sortOrder: number;
  isActive: boolean; // false = archived
  isDefault: boolean; // new restaurants start their trial on it
};
```

| Action                              | Input          | Output              |
| ----------------------------------- | -------------- | ------------------- |
| `listPackages()`                    | none           | `ok({ packages })`  |
| `createPackage(fields + key)`       | plain object   | `ok({ packageId })` |
| `updatePackage(fields + packageId)` | plain object   | `ok()`              |
| `archivePackage({ packageId })`     | object or form | `ok()`              |
| `setDefaultPackage({ packageId })`  | object or form | `ok()`              |

`listPackages` returns every package, archived ones included, ordered by `sortOrder` then `key`.

### Fields

All are required on create and on update (`updatePackage` replaces every one of them).

| Field                                   | Rules                                                                                 | Key                            |
| --------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------ |
| `key` (create only)                     | 2 to 32: a lower-case letter, then letters, digits or `_`. Never changes.             | `platform.key.invalid`         |
| `packageId` (update, archive, default)  | uuid                                                                                  | `platform.package.invalid`     |
| `name`                                  | Trimmed, 1 to 80.                                                                     | `platform.name.invalid`        |
| `description`                           | String of at most 500, or `null`. Blank is stored as `null`.                          | `platform.description.invalid` |
| `currency`                              | `^[A-Z]{3}$`                                                                          | `platform.currency.invalid`    |
| `priceMonthly`, `priceYearly`           | Whole number, 0 to 2147483647.                                                        | `platform.price.invalid`       |
| `trialDays`                             | Whole number, 0 to 365. With 0, a trial's end is the moment of signup.                | `platform.trial_days.invalid`  |
| `maxLocations`, `maxStaff`, `maxTables` | Whole number from 0, or `null` for unlimited. Send `null`; don't leave the field out. | `platform.limit.invalid`       |
| `features`                              | All ten feature keys, each a boolean.                                                 | `platform.features.invalid`    |
| `isPublic`                              | boolean                                                                               | `platform.field.invalid`       |
| `sortOrder`                             | Whole number (may be negative).                                                       | `platform.sort_order.invalid`  |

A bad feature is reported on `features`, not on the single switch.

### Errors

| Code         | `fieldErrors`                           | When                                |
| ------------ | --------------------------------------- | ----------------------------------- |
| `validation` | the field keys above                    | An input rule.                      |
| `validation` | `form: ["platform.field.invalid"]`      | A database rule refused a value.    |
| `conflict`   | `key: ["platform.key.taken"]`           | `createPackage` with a used key.    |
| `conflict`   | `form: ["platform.package.is_default"]` | Archiving the default package.      |
| `conflict`   | `form: ["platform.package.archived"]`   | Making an archived package default. |
| `not_found`  | none                                    | No such package.                    |

### What the screens must say

- **Editing changes existing customers.** Limits and features apply to every restaurant already on
  the package, from their next request. Warn before saving. To see how many that is, use `total` from
  `listTenants({ packageKey })`.
- **Lowering a limit removes nothing.** Restaurants over it keep what they have and can't add more.
- **Archiving** hides the package from new use; restaurants on it keep it. There is **no unarchive
  action**, so ask for confirmation and say it can't be undone here.
- **Default:** exactly one. Choosing another moves it. Archiving it is refused: disable the control.
- A new package is active and not the default. Saving without a change, archiving an archived one and
  re-choosing the default all answer `ok()`.
- Empty state: no packages (not expected: the database ships with the default one).

**Audit:** `platform.package_created`, `_updated` (old and new values), `_archived`,
`_default_changed`. **Cache tag refreshed on every successful write:** `packages:public` (the pricing
page).

### Locked features and limits in the restaurant admin (M1-FE-09)

For restaurant pages, not `/admin`. If the page already has an `OrgContext`, use `hasFeature(ctx, key)`
from `@/lib/auth`. Otherwise, from `@/lib/plan` (server only):

| Function                 | Answers                                                                                             |
| ------------------------ | --------------------------------------------------------------------------------------------------- |
| `hasFeature(orgId, key)` | boolean. Any refusal or failure is `false`, so don't use it to tell "locked" from "unavailable".    |
| `getOrgLimits(orgId)`    | `ActionResult<{ maxLocations, maxStaff, maxTables }>`; `null` = unlimited; no subscription = all 0. |

A locked feature is shown with an upgrade state, never hidden or broken. The server refuses over a
limit with `feature_unavailable`.

---

## Platform settings (M1-BE-07)

Actions from `@/lib/actions/platform/settings/actions`; schemas, limits and types from
`@/lib/actions/platform/settings/schemas` (safe in a client component).

### `getPlatformSettings()`

```ts
type PlatformSettings = {
  signupEnabled: boolean;
  maintenanceBanner: {
    enabled: boolean;
    level: "info" | "warning" | "critical";
    message: { en: string; id: string };
  };
  defaultCurrencies: string[];
  taxPresets: { name: string; rateBps: number; inclusive: boolean }[];
};
```

Read fresh each time. Starting values: signup on, banner off, `["IDR"]`, no tax presets.

### Setters

Each takes a plain object, replaces that one setting and answers `ok()`. Save each setting with its
own button.

| Action                 | Input                                     | Rules                                                                                                   |
| ---------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `setSignupEnabled`     | `{ enabled }`                             | boolean                                                                                                 |
| `setMaintenanceBanner` | `{ enabled, level, message: { en, id } }` | Always send both strings (trimmed, at most 300). While `enabled`, both are required.                    |
| `setDefaultCurrencies` | `{ currencies }`                          | 1 to 20 ISO 4217 codes in capitals, no repeats. The order is kept.                                      |
| `setTaxPresets`        | `{ presets }`                             | 0 to 20. `name` trimmed 1 to 60, unique ignoring case; `rateBps` whole 0 to 10000; `inclusive` boolean. |

`rateBps` is basis points: show 1100 as 11%.

**Errors:** `validation`. Here a field name is the **full path** (`message.en`, `currencies.0`,
`presets.2.rateBps`), unlike the other actions. A `validation` with no `fieldErrors` means the
database refused the value: show a form-level error.

| Field           | Keys                                                                                                                                                                  |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `enabled`       | `platform.signup.invalid` (signup), `platform.banner.invalid` (banner)                                                                                                |
| `level`         | `platform.banner.level.invalid`                                                                                                                                       |
| `message...`    | `platform.banner.message.invalid`, `platform.banner.message.required`, `platform.banner.message.too_long`                                                             |
| `currencies...` | `platform.currencies.invalid`, `platform.currencies.required`, `platform.currencies.too_many`, `platform.currencies.duplicate`                                        |
| `presets...`    | `platform.tax.invalid`, `platform.tax.name.invalid`, `platform.tax.rate.invalid`, `platform.tax.inclusive.invalid`, `platform.tax.too_many`, `platform.tax.duplicate` |

- **Not used elsewhere yet:** no screen or total reads `defaultCurrencies` or `taxPresets`, and
  `lib/money` does not apply tax-inclusive prices. Don't tell the admin they change anything today.
- **Audit:** `platform.setting_updated` with the value before and after. An unchanged value writes
  nothing. **Cache tag refreshed:** `platform:settings`.

## Public settings: banner and signup-closed (M1-FE-08)

`getPublicSettings()` from `@/lib/actions/platform/settings/read`. Server only; call it in a Server
Component. No sign-in, reads no cookies. It is not an action and returns no `ActionResult`.

```ts
type PublicSettings = {
  signupEnabled: boolean;
  maintenanceBanner: {
    level: "info" | "warning" | "critical";
    message: { en: string; id: string };
  } | null; // null = off
};
```

- Cached under `platform:settings`; a change in `/admin` refreshes it.
- If the settings can't be read it answers `{ signupEnabled: true, maintenanceBanner: null }`. There
  is no error state to draw.
- **Banner:** show `message[locale]` as plain text (never as HTML), styled by `level`.
- **Signup closed** (`signupEnabled: false`): show the signup-closed page instead of an open
  invitation to sign up. **Invited staff can still sign up**, so someone arriving from an invitation
  must still reach the sign-up form.
- The server, not this flag, enforces the switch. `isSignupEnabled()` in the same file is for the
  signup action, not for screens.

## The signup switch (M1-BE-07, M1-BE-08)

While signup is off:

- **Supabase Auth itself** refuses to create an account for an address without a pending, unexpired
  invitation to an active restaurant, also for a direct call that skips the app. It answers HTTP 403
  with the message `signup_closed`.
- An invited address can sign up and confirm as usual. Signing in and password reset are unchanged.
- **The app's own answer** from the `signup` action (`signup_closed`) is M1-BE-14 and belongs in
  [auth.md](./auth.md). It is not part of this contract, and it is not built until that task merges.
- Accounts created by the server with the Auth admin `createUser` call are not checked. (An admin
  `invite` call is.)
- **Hosted projects** need the hook switched on by hand in the Supabase dashboard
  (Authentication → Hooks → Before User Created → `private.hook_before_user_created`); until then
  only the app enforces the switch there.

### Known trade-off, accepted for M1 (lead's decision)

While signup is off, someone calling Supabase Auth directly can tell addresses apart: an unknown,
uninvited address is refused (403 `signup_closed`), while an address that already has an account, or
holds a pending invitation, is not. It is accepted for M1 because email confirmation and Auth's rate
limits still apply. The app's own `signup` action and screens must not add to it: never say that an
address exists or has been invited.

## States each screen must show

| Screen         | Loading           | Empty                                            | Error                      |
| -------------- | ----------------- | ------------------------------------------------ | -------------------------- |
| Tenant list    | table placeholder | no restaurants; no match for the filters (clear) | retry                      |
| Tenant detail  | page placeholder  | per section (owners, history, audit)             | retry; 404 for `not_found` |
| Package list   | table placeholder | no packages                                      | retry                      |
| Package editor | form placeholder  | n/a                                              | field and form keys; retry |
| Settings       | form placeholder  | no tax presets                                   | field and form keys; retry |

None of these screens is live: there is no Realtime. Every submit button is disabled while its action
runs, and every text is shown in English and Bahasa Indonesia.
