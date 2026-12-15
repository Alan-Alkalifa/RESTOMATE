# Locations contract

Save the first location during onboarding, then add, edit, deactivate and list them. Result and code conventions are in
[README.md](./README.md). Areas, tables, QR codes and kitchen stations of a location are in
[venue.md](./venue.md), with the message keys to add.

Import from `@/lib/actions/locations/actions`; the schema and input type from
`@/lib/actions/locations/schemas` (safe in a client component). Reading locations is
`listLocations` in [organization.md](./organization.md).

All actions are for a signed-in member with **`locations.manage`** in the organization (Owner by
default; Manager does not have it). The database function checks again.

## Input (`saveFirstLocation`, `createLocation`, `updateLocation`)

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

**Tax on the service charge** (PB1) is the default in the database: a location's `tax_on_service` is
`true` unless `false` is sent, also in `create_organization`, `create_location`, `save_first_location`
and `onboarding_save_location`. The actions always send the checkbox, so there an unchecked or omitted
`taxOnService` still means `false`: a form for a **new** location should start with it checked.
Locations made before this kept their value.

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

## `updateLocation(input)`

The fields above plus `locationId` (uuid, `location.id.invalid`). Replaces every field, like
`saveFirstLocation`: send the whole form. A new rate applies from then on; bills already made keep
the rate they saved (orders arrive in M3).

**Output:** `ok({ locationId: string })`

## `setLocationActive(input)`

`orgId` or `orgSlug`, `locationId`, `active` (boolean) and, to deactivate, `reason`: trimmed, 3 to
500 characters (`location.reason.required`, `location.reason.too_short`,
`location.reason.too_long`). The reason is kept in the audit log, so the form should ask people not
to put personal details in it. Asking for the current state changes nothing.

**Output:** `ok({ locationId: string, active: boolean })`

Locations are never deleted. A deactivated one keeps its member and invitation links, leaves the
storefront and all-locations access, and no longer counts toward the plan. Members listed on it can
still read its row, so a picker must leave out `isActive: false`. Reactivating needs a free plan
slot and a name no active location uses. The last active location can't be deactivated.

## `listManagedLocations({ orgId | orgSlug })`

For the management screen: every location, active ones first, then by name. Pickers and the location
switcher use `listLocations` instead, which returns **active** locations only.

**Output:** `ok({ locations: ManagedLocation[] })` with `id`, `name`, `address`, `timezone`,
`currency`, `taxBps`, `serviceChargeBps`, `taxOnService`, `taxInclusive`, `isActive`.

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

**Rate limit:** none (signed-in
members with the permission only).

**Audit:** `location.created`, `location.updated` (only when something changed). Ids only.

More errors, from `createLocation`, `updateLocation` and `setLocationActive`:

| Code                  | `fieldErrors`                                 | When                                                   |
| --------------------- | --------------------------------------------- | ------------------------------------------------------ |
| `conflict`            | `name: ["location.name.taken"]`               | An active location has this name (case ignored).       |
| `conflict`            | `form: ["location.last_active"]`              | Deactivating the only active location.                 |
| `validation`          | `currency: ["location.currency.unsupported"]` | Not one of the platform's currencies (IDR today).      |
| `feature_unavailable` | `form: ["org.plan_limit.locations"]`          | Reactivating past `max_locations`.                     |
| `forbidden`           | none                                          | Also a `locationId` that is unknown or in another org. |

## Database functions: `public.update_location`, `public.set_location_active`

`update_location(p_org_id, p_location_id, p_name, ...)` takes the same fields as
`save_first_location` below and returns nothing.
`set_location_active(p_org_id, p_location_id, p_active, p_reason default null)` returns nothing.
Execute is granted to `authenticated` only; both need `locations.manage`. Errors:
`UNAUTHENTICATED`, `FORBIDDEN`, `NAME_INVALID`, `CURRENCY_UNSUPPORTED`, `REASON_INVALID`,
`STATUS_INVALID`, `LAST_LOCATION`, `PLAN_LIMIT:locations`, and `23505` on
`locations_active_name_key`.

**Audit:** `location.updated`, `location.deactivated` (with the reason), `location.reactivated`.
**Cache tag:** every location action refreshes `locationsTag(orgId)` from
`@/lib/actions/locations/keys`.

## Database function: `public.save_first_location`

The function behind `saveFirstLocation`. Other database code may call it directly, so its signature
and behaviour are part of this contract.

**Onboarding depends on it.** `public.onboarding_save_location` (M1-BE-02) calls it, so that saving
the location and moving to the next onboarding step happen in one transaction. A change to its
arguments, return value or errors must keep that caller working.

| Argument               | Type    | Default  | Meaning                                             |
| ---------------------- | ------- | -------- | --------------------------------------------------- |
| `p_org_id`             | uuid    | required | The organization.                                   |
| `p_name`               | text    | required | Trimmed, 1 to 120.                                  |
| `p_address`            | text    | null     | Trimmed. Null or blank clears it.                   |
| `p_timezone`           | text    | null     | Canonical IANA name. Null keeps the stored value.   |
| `p_currency`           | text    | null     | Three capital letters. Null keeps the stored value. |
| `p_tax_bps`            | integer | 0        | Basis points, 0 to 10000. Null is 0.                |
| `p_service_charge_bps` | integer | 0        | As `p_tax_bps`.                                     |
| `p_tax_on_service`     | boolean | true     | Null is true.                                       |
| `p_tax_inclusive`      | boolean | false    | Null is false. Stored only (see above).             |

**Returns** the location's id (uuid).

**Behaviour:** edits the organization's oldest location (by creation time, then id). If there is
none, it creates one through `public.create_location`, where a null timezone or currency takes the
organization's. Every field is replaced by what is sent, except as noted above. It locks the
organization row, so two calls at once can't make two locations. It writes `location.created` or
`location.updated` to the audit log (nothing when nothing changed). It does **not** touch the
onboarding step. Called directly, nothing upper-cases the currency or applies the action's schema:
a broken rule comes back as one of the database errors below.

**Who may call it:** execute is granted to `authenticated` only (not to guests, and not to the
service role). It acts as the signed-in user, who needs `locations.manage` in an active
organization.

| Error message          | SQLSTATE | When                                                                                    |
| ---------------------- | -------- | --------------------------------------------------------------------------------------- |
| `UNAUTHENTICATED`      | `28000`  | No signed-in user.                                                                      |
| `FORBIDDEN`            | `42501`  | No `locations.manage`; also a non-member, deactivated member, suspended or unknown org. |
| `NAME_INVALID`         | `P0001`  | The name is not 1 to 120 characters.                                                    |
| `invalid timezone`     | `22023`  | The timezone is not accepted.                                                           |
| `PLAN_LIMIT:locations` | `P0001`  | Only when it has to create the first one and the plan allows none.                      |
| (a table check)        | `23514`  | Another column rule: address over 500, rate out of range, bad currency.                 |

## Schema (M1-BE-13)

`public.locations` (M0-BE-06) gains, in `20261205134643_locations.sql`:

| Column          | Type              | Notes                                                |
| --------------- | ----------------- | ---------------------------------------------------- |
| `tax_inclusive` | boolean, not null | Default false.                                       |
| `is_active`     | boolean, not null | Default true. Changed only by `set_location_active`. |

- **Read:** unchanged. Owner and Manager see every location of their organization, others the ones
  they work at; nobody sees another organization's.
- **Write:** only through the two database functions (and the server). Clients have no direct
  insert or update.
- **Plan limit:** counts the organization's active locations.

## All-locations members (M2-BE-14)

From the app, set it with `allLocations` in `inviteStaff` and `setMemberLocations`
([staff.md](./staff.md)); what follows is the database behind them.

`organization_members.all_locations` and `staff_invitations.all_locations` (boolean, not null,
default false). A member with the flag reaches every **active** location of the organization,
including ones added later (the flag alone decides; `location_staff` rows are ignored). Without it, a member reaches the locations in `location_staff`. Owner
and Manager reach every location either way. Existing members have `false`.

- **Read the flag** from `organization_members`. When it is true, show "All locations", not the
  member's `location_staff` rows: those only cover the locations that existed when it was given.
- **Accepting** an invitation copies its flag to the member, also when reactivating one.
- **`public.set_member_all_locations(p_member_id uuid)`** turns it on. Idempotent, returns nothing.
- **`public.set_member_locations(p_member_id, p_location_ids)`** turns it **off** and sets the list.
  There is no other way to turn it off.

**Permissions:** both functions need `staff.manage` in the member's organization. A caller who is
not an Owner can't act on themself or on a role they couldn't assign. Giving the flag (to a member
or in an invitation, including a resend) or taking it away needs an Owner, a Manager or a caller who
has the flag. Execute is granted to `authenticated` only.

| Error message      | SQLSTATE | When                                                                           |
| ------------------ | -------- | ------------------------------------------------------------------------------ |
| `UNAUTHENTICATED`  | `28000`  | No signed-in user.                                                             |
| `FORBIDDEN`        | `42501`  | A permission rule above, or a member that is unknown or in another org.        |
| `LOCATION_INVALID` | `P0001`  | An invitation (create, resend) with `all_locations` from a caller who may not. |

**Audit:** `staff_member.all_locations_granted` and `staff_member.all_locations_revoked`, written
only when the flag actually changes through these functions. Ids only.
