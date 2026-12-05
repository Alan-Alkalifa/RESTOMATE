# Locations contract

Save the first location during onboarding, and add further ones. Result and code conventions are in
[README.md](./README.md).

Import from `@/lib/actions/locations/actions`; the schema and input type from
`@/lib/actions/locations/schemas` (safe in a client component). Reading locations is
`listLocations` in [organization.md](./organization.md).

Both actions are for a signed-in member with **`locations.manage`** in the organization (Owner by
default; Manager does not have it). The database function checks again.

## Input (both actions)

A `FormData` or a plain object.

| Field              | Type              | Rules and message keys                                                                                   |
| ------------------ | ----------------- | -------------------------------------------------------------------------------------------------------- |
| `orgId`, `orgSlug` | string            | Send exactly one. `location.org.invalid` (on `orgId` when both or neither are sent).                     |
| `name`             | string            | Trimmed, 1 to 120. `location.name.required`, `location.name.too_long`.                                   |
| `address`          | string, optional  | Trimmed, at most 500. Blank means none. `location.address.too_long`.                                     |
| `timezone`         | string, optional  | Canonical IANA name, as in `createOrganization`. `location.timezone.invalid`.                            |
| `currency`         | string, optional  | Three letters, upper-cased for you. `location.currency.invalid`.                                         |
| `taxBps`           | integer, optional | 0 to 10000 basis points (1100 = 11%). Blank means 0. `location.bps.invalid`.                             |
| `serviceChargeBps` | integer, optional | As `taxBps`.                                                                                             |
| `taxOnService`     | boolean           | Checkbox or boolean, default false: tax is also charged on the service charge. `location.field.invalid`. |
| `taxInclusive`     | boolean           | Checkbox or boolean, default false: menu prices already include tax. `location.field.invalid`.           |

A blank `timezone` or `currency` keeps the stored value; a new location takes the organization's.

**`taxInclusive` is stored only.** `lib/money` totals do not apply it yet, so nothing should offer
it to a restaurant as a working setting until they do.

## `saveFirstLocation(input)`

Onboarding step 3. `createOrganization` has already made the first location, and this **edits** it
(the oldest one). If the organization has none, it creates it.

- It **replaces** every field with what is sent: leave `taxBps` out and it becomes 0, leave
  `address` out and it is cleared. Send the whole form, filled with the current values.
- Idempotent: the same input again changes nothing. It never adds a second location, so it never
  meets the plan limit.
- It does not move `onboarding_step`, and does not change the organization's own timezone or
  currency.

**Output:** `ok({ locationId: string })`

## `createLocation(input)`

Adds another location (for location management, M2). **Not** idempotent: each success is a new
location, so disable the submit button while it runs.

**Output:** `ok({ locationId: string })`

## Errors

| Code                                                                                                | `fieldErrors`                             | When                                              |
| --------------------------------------------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------- |
| `validation`                                                                                        | the field keys above                      | An input rule. Nothing was asked of the database. |
| `validation`                                                                                        | `name: ["location.name.invalid"]`         | The database refused the name.                    |
| `validation`                                                                                        | `timezone: ["location.timezone.invalid"]` | The database refused the timezone.                |
| `validation`                                                                                        | `form: ["location.field.invalid"]`        | Another table rule.                               |
| `feature_unavailable`                                                                               | `form: ["org.plan_limit.locations"]`      | `createLocation` past `max_locations`.            |
| `forbidden`                                                                                         | none                                      | No `locations.manage`.                            |
| `unauthenticated`, `no_membership`, `org_suspended`, `member_deactivated`, `unavailable`, `unknown` | none                                      | As in [README.md](./README.md).                   |

**Cache tags refreshed:** none; no location data is cached yet. **Rate limit:** none (signed-in
members with the permission only).

**Audit:** `location.created`, `location.updated` (only when something changed). Ids only.

## Schema (M1-BE-13)

`public.locations` (M0-BE-06) gains, in `20261205134643_locations.sql`:

| Column          | Type              | Notes                                                                   |
| --------------- | ----------------- | ----------------------------------------------------------------------- |
| `tax_inclusive` | boolean, not null | Default false.                                                          |
| `is_active`     | boolean, not null | Default true. Nothing sets or reads it yet; M2-BE-01 adds deactivation. |

- **Read:** unchanged. Owner and Manager see every location of their organization, others the ones
  they work at; nobody sees another organization's.
- **Write:** only through the two database functions (and the server). Clients have no direct
  insert or update.
- **Plan limit:** counts every location of the organization, active or not.
