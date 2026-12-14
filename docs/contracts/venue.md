# Contract: venue (M2-BE-01 to M2-BE-05, M2-BE-14)

Everything REYKI calls to set up a venue: locations, areas, tables, the floor plan, QR codes,
kitchen stations and category routing. Result shape, codes and the `fieldErrors` convention:
[README.md](./README.md). Location actions in full: [locations.md](./locations.md). Menu (and the
category names): [menu.md](./menu.md). Staff access to locations: [staff.md](./staff.md).

```ts
// Locations
import {
  createLocation,
  updateLocation,
  setLocationActive,
  listManagedLocations,
} from "@/lib/actions/locations/actions";
import { listLocations } from "@/lib/actions/organization/actions";
// Areas, tables, QR
import {
  listAreas,
  createArea,
  renameArea,
  reorderAreas,
  setAreaActive,
  listTables,
  createTable,
  updateTable,
  saveTablePositions,
  setTableActive,
  listTableQrCodes,
  rotateTableQr,
} from "@/lib/actions/venue/actions";
// Stations and routing
import {
  listStations,
  createStation,
  renameStation,
  reorderStations,
  setDefaultStation,
  setStationActive,
  listCategoryStations,
  setCategoryStation,
} from "@/lib/actions/venue/stations";
import * as schema from "@/lib/actions/venue/schemas"; // Zod and limits, safe in a client component
```

## 1. Rules every venue action shares

Sections 3 to 7. Locations have their own rules (section 2).

- **Input:** one argument, a plain object or a `FormData`. A `FormData` carries only strings, so
  **lists (`areaIds`, `positions`, `stationIds`) need a plain object.** Numbers and `active` may be
  strings (`"4"`, `"true"`).
- **Every input has** `orgId` and `locationId` (uuids; no `orgSlug` here). `venue.org.invalid`,
  `venue.location.invalid`.
- **Order of checks:** parse (`validation`), membership (`unauthenticated`, `no_membership`,
  `org_suspended`, `member_deactivated`), permission (`forbidden`), location (`forbidden` for one
  that is unknown, in another organization or out of the member's reach), then the database, which
  checks again.
- **Codes every action can add:** the membership codes, `forbidden`, `unavailable` (retry) and
  `unknown`. They are not repeated below. An id of an area, table or station that is not at this
  location is also `forbidden`, unless a row below says otherwise.
- **Deactivated location:** do not rely on these actions to refuse one (only a member who reaches
  it through "all locations" is refused). Offer only locations from `listLocations`, which leaves
  them out.
- **Server Components:** the reads need the session, so render them inside `<Suspense>`.
- **Nothing is deleted.** Areas, tables and stations are deactivated and can be reactivated.

### Permissions

| Permission         | Default roles (Owner always has all) | Gives                                                     |
| ------------------ | ------------------------------------ | --------------------------------------------------------- |
| `tables.view`      | Manager, Cashier, Waiter             | `listAreas`, `listTables`                                 |
| `tables.manage`    | Manager                              | every area and table write, `listTableQrCodes`, QR rotate |
| `kitchen.view`     | Manager, Cashier, Waiter, Kitchen    | `listStations`, `listCategoryStations`                    |
| `menu.manage`      | Manager                              | the two station reads and every station and routing write |
| `settings.manage`  | none but the Owner                   | as `menu.manage`, for stations and routing                |
| `locations.manage` | none but the Owner                   | every location action and `listManagedLocations`          |

Each also needs access to the location. Custom roles can hold any of these.

## 2. Locations

Inputs, outputs, errors and audit of each action are in [locations.md](./locations.md). For screens:

| Action                                                            | Permission         | Cache tag refreshed     |
| ----------------------------------------------------------------- | ------------------ | ----------------------- |
| `createLocation`, `updateLocation`, `setLocationActive`           | `locations.manage` | `org:<orgId>:locations` |
| `listManagedLocations({ orgId \| orgSlug })`                      | `locations.manage` | read, not cached        |
| `listLocations({ orgId })` ([organization.md](./organization.md)) | any active member  | read, not cached        |

- **Two lists.** `listManagedLocations` is for the management screen: **every** location with its
  settings and `isActive`, active first. `listLocations` is for pickers and the location switcher:
  `{ id, name, timezone }`, **active only**, only those the member can reach.
- `updateLocation` replaces every field: send the whole form.
- Deactivating needs a `reason` (3 to 500), and is refused for the last active location
  (`location.last_active`). Reactivating needs a free plan slot and a name no active location uses.

### All locations (M2-BE-14)

A member can reach a list of locations **or all locations**, including ones created later. Set it
with `allLocations` in `inviteStaff` and `setMemberLocations`, and read it from `listMembers`
([staff.md](./staff.md)). When it is on, show "All locations" rather than a list. Owner and Manager
reach every location either way. A deactivated location is never reached through it.

## 3. Areas

`Area = { id, name, sortOrder, isActive }`. A location has at most **50** areas, inactive ones
included. Names are 1 to 60 characters, unique per location ignoring case.

| Action          | Input (besides `orgId`, `locationId`) | Output                                   | Permission      |
| --------------- | ------------------------------------- | ---------------------------------------- | --------------- |
| `listAreas`     | none                                  | `{ areas }`, in order, inactive too      | `tables.view`   |
| `createArea`    | `name`                                | `{ areaId }`, added last. Not idempotent | `tables.manage` |
| `renameArea`    | `areaId`, `name`                      | none                                     | `tables.manage` |
| `reorderAreas`  | `areaIds`: **every** area, each once  | none                                     | `tables.manage` |
| `setAreaActive` | `areaId`, `active`                    | none                                     | `tables.manage` |

| Code         | `fieldErrors`                                   | When                                       |
| ------------ | ----------------------------------------------- | ------------------------------------------ |
| `validation` | `name: venue.area.name.required` or `.too_long` | Blank or over 60.                          |
| `validation` | `areaId: venue.area.invalid`                    | Not a uuid.                                |
| `validation` | `areaIds: venue.area.order.invalid`             | Empty, over 50 or not uuids.               |
| `conflict`   | `name: venue.area.name.taken`                   | Another area of this location has it.      |
| `conflict`   | `form: venue.area.limit`                        | A 51st area.                               |
| `conflict`   | `form: venue.area.order.stale`                  | The list is not exactly the areas: reload. |

**Deactivating an area keeps its tables** (they still count toward the plan and keep their data),
but **their QR codes stop working** until it is active again. Say so in the confirmation.

**Cache tag:** `location:<locationId>:areas`, refreshed by every area write.

## 4. Tables and the floor plan

```ts
type FloorTable = {
  id: string;
  areaId: string;
  label: string;
  capacity: number;
  x: number;
  y: number;
  shape: "square" | "round" | "rect";
  rotation: 0 | 90;
  isActive: boolean;
};
```

(`shape` and `rotation` are typed `string` and `number`; only these values occur.)

| Field      | Rules                                                                                          |
| ---------- | ---------------------------------------------------------------------------------------------- |
| `label`    | Trimmed, 1 to 20, unique per **location** ignoring case, deactivated tables included.          |
| `capacity` | Integer 1 to 50.                                                                               |
| `x`, `y`   | Integers **0 to 1000**: a grid over the area's canvas, not pixels. Scale it to the screen.     |
| `shape`    | `square`, `round` or `rect`. Default `square`.                                                 |
| `rotation` | `0` or `90` degrees. Default `0`.                                                              |
| `areaId`   | An area of this location (an inactive one is accepted). A table is always in exactly one area. |

| Action               | Input (besides `orgId`, `locationId`)                                 | Output                                | Permission      |
| -------------------- | --------------------------------------------------------------------- | ------------------------------------- | --------------- |
| `listTables`         | none                                                                  | `{ tables }`, all areas, inactive too | `tables.view`   |
| `createTable`        | `areaId`, `label`, `capacity`, optional `x`, `y`, `shape`, `rotation` | `{ tableId }`. Not idempotent         | `tables.manage` |
| `updateTable`        | `tableId`, `areaId`, `label`, `capacity`: **all of them**             | none (position unchanged)             | `tables.manage` |
| `saveTablePositions` | `areaId`, `positions: [{ tableId, x, y, shape, rotation }]`           | none                                  | `tables.manage` |
| `setTableActive`     | `tableId`, `active`                                                   | none                                  | `tables.manage` |

- `listTables` sorts by `label` as text ("T10" comes before "T2"): sort naturally on screen.
- **Moving a table** to another area is `updateTable` with the new `areaId`. It keeps its `x` and
  `y`, so place it on the new canvas.
- **Saving positions is all or nothing** for the tables of **one** area, 1 to 500 entries, each
  table once, all five fields. Send only the tables that moved, or all of the area's. If one is
  unknown, repeated or no longer in that area, nothing is saved: reload.
- **Plan limit:** the package's `max_tables` counts the organization's **active** tables across all
  locations (no limit when the package has none). It is checked on `createTable` and on
  reactivating. Deactivating a table frees a slot.

| Code                  | `fieldErrors`                                                              | When                                           |
| --------------------- | -------------------------------------------------------------------------- | ---------------------------------------------- |
| `validation`          | `label: venue.table.label.required` or `.too_long`                         | Blank or over 20.                              |
| `validation`          | `capacity: venue.table.capacity.invalid`                                   | Not an integer 1 to 50.                        |
| `validation`          | `areaId: venue.area.invalid`                                               | Not an area of this location.                  |
| `validation`          | `tableId: venue.table.invalid`                                             | Not a uuid.                                    |
| `validation`          | `x`, `y`, `shape`, `rotation` or `positions: venue.table.position.invalid` | Outside the rules above.                       |
| `conflict`            | `label: venue.table.label.taken`                                           | Another table of the location has it.          |
| `conflict`            | `form: venue.table.position.stale`                                         | `saveTablePositions`: the plan is out of date. |
| `feature_unavailable` | `form: venue.table.limit`                                                  | `createTable` or reactivating past the limit.  |

The onboarding plan step also refuses a package smaller than the active tables
([onboarding.md](./onboarding.md)).

**Cache tag:** `location:<locationId>:tables`, refreshed by every table write and QR rotation.

## 5. QR codes

Every table has a secret random token (128 bits, 22 URL-safe characters), made by the database
when the table is created. No screen ever handles the token: it gets the finished URL.

| Action             | Input (besides `orgId`, `locationId`) | Output      | Permission      |
| ------------------ | ------------------------------------- | ----------- | --------------- |
| `listTableQrCodes` | none                                  | `{ codes }` | `tables.manage` |
| `rotateTableQr`    | `tableId`                             | none        | `tables.manage` |

```ts
type TableQrCode = { tableId: string; areaId: string; label: string; url: string };
// url: https://<slug>.<NEXT_PUBLIC_ROOT_DOMAIN>/t/<token>
```

- **Payload:** `url` is exactly what the printed code holds. Render the QR image from it in the
  browser or on the server; the backend draws no image. The scheme follows `NEXT_PUBLIC_APP_URL`
  (`http` locally). It is built from configuration, never from the request.
- `codes` holds the **active** tables of the location, by `label`, including tables in a deactivated
  area (their codes do not work until the area is active again). It is never cached.
- **Rotate** replaces the token. **The old printed code stops working at once**, with no grace
  period: confirm first, and say the table needs a new print.
- A URL opens nothing until the guest page of M4 exists.
- Don't log the URL or send it to analytics: it is what lets someone order for that table.
- **Errors:** `validation` `tableId: venue.table.invalid`; `unavailable`.

**Cache tag:** rotation refreshes `location:<locationId>:tables`.

### For M4: resolving a scanned code

```ts
import { resolveTableQr } from "@/lib/actions/venue/qr"; // server only
// { slug, locationName, tableId, tableLabel } | null
```

- **`null` ("not available")** for a malformed, unknown or rotated token, a deactivated table,
  **area** or location, and a suspended organization. The cases are not told apart. It throws when
  the database cannot answer.
- The database function behind it, `public.resolve_table_qr`, is read only and granted to
  **`service_role` only**, so every caller goes through the app server.
- **M4 must rate limit the page (Arcjet).** Nothing limits it today.
- **M4 must check the returned `slug` against the host** the guest is on, and treat a mismatch as
  not available.

## 6. Kitchen stations

`Station = { id, name, sortOrder, isDefault, isActive }`. At most **20** per location, inactive
ones included. Names are 1 to 40 characters, unique per location ignoring case.

| Action              | Input (besides `orgId`, `locationId`)      | Output                      | Permission                                         |
| ------------------- | ------------------------------------------ | --------------------------- | -------------------------------------------------- |
| `listStations`      | none                                       | `{ stations }`, in order    | `kitchen.view`, `menu.manage` or `settings.manage` |
| `createStation`     | `name`                                     | `{ stationId }`, added last | `menu.manage` or `settings.manage`                 |
| `renameStation`     | `stationId`, `name`                        | none                        | as `createStation`                                 |
| `reorderStations`   | `stationIds`: **every** station, each once | none                        | as `createStation`                                 |
| `setDefaultStation` | `stationId` (an active one)                | none                        | as `createStation`                                 |
| `setStationActive`  | `stationId`, `active`                      | none                        | as `createStation`                                 |

- **Default:** a location's first station is its default, and from then on there is **exactly one**.
- **The default can't be deactivated.** Make another station the default first (so the only station
  can't be deactivated).

| Code         | `fieldErrors`                                      | When                                          |
| ------------ | -------------------------------------------------- | --------------------------------------------- |
| `validation` | `name: venue.station.name.required` or `.too_long` | Blank or over 40.                             |
| `validation` | `stationId: venue.station.invalid`                 | Not a uuid.                                   |
| `validation` | `stationIds: venue.station.order.invalid`          | Empty, over 20 or not uuids.                  |
| `conflict`   | `name: venue.station.name.taken`                   | Another station of this location has it.      |
| `conflict`   | `form: venue.station.limit`                        | A 21st station.                               |
| `conflict`   | `form: venue.station.order.stale`                  | The list is not exactly the stations: reload. |
| `conflict`   | `form: venue.station.default_required`             | Deactivating the default.                     |
| `conflict`   | `form: venue.station.inactive`                     | Making an inactive station the default.       |

**Cache tag:** `location:<locationId>:stations`, refreshed by every station and routing write.

## 7. Category routing

Which station of a location prepares each menu category. The menu is shared by the organization;
routing is per location.

| Action                 | Input (besides `orgId`, `locationId`) | Output           | Permission                                         |
| ---------------------- | ------------------------------------- | ---------------- | -------------------------------------------------- |
| `listCategoryStations` | none                                  | `{ categories }` | `kitchen.view`, `menu.manage` or `settings.manage` |
| `setCategoryStation`   | `categoryId`, `stationId` or `null`   | none             | `menu.manage` or `settings.manage`                 |

```ts
type CategoryStation = {
  categoryId: string;
  stationId: string | null; // where it goes now. null: unassigned
  routedStationId: string | null; // the route that was set, or null
};
```

- Every category of the organization is listed, in menu order, inactive ones too. Names come from
  the menu read ([menu.md](./menu.md)). The list is not cached.
- A category goes to its route if that station is active, **else to the default**.
- **Unassigned** (`stationId: null`) happens only when the location has **no station**: flag it and
  offer to create one.
- **A route stays when its station is deactivated** and applies again on reactivation. Show it when
  `routedStationId` differs from `stationId` ("goes to the default while Grill is off").
- `stationId: null` (or `""` in a `FormData`) clears the route.

| Code         | `fieldErrors`                        | When                                 |
| ------------ | ------------------------------------ | ------------------------------------ |
| `validation` | `categoryId: venue.category.invalid` | Not a category of this organization. |
| `validation` | `stationId: venue.station.invalid`   | Not a station of this location.      |
| `conflict`   | `form: venue.station.inactive`       | Routing to a deactivated station.    |

For M3 (database): `private.station_for_category(location, category)` is the one rule; call it
from a function that has made its own checks. `public.station_for_category` is the checked read.

## 8. Audit

Ids only: `area.created`, `area.updated`, `area.reordered`, `area.deactivated`,
`area.reactivated`, `table.created`, `table.updated`, `table.positions_saved`,
`table.deactivated`, `table.reactivated`, `table.qr_rotated`, `station.created`,
`station.updated`, `station.reordered`, `station.default_changed`, `station.deactivated`,
`station.reactivated`, `station.category_routed`.

## 9. Message keys REYKI must add (en and id)

None of these is in `apps/web/messages` yet. The server sends keys, never text. The wording is a
suggestion. The contract CI does **not** check `venue.` or `location.` keys, so check these by hand.

| Key                              | When                                   | English                                           | Bahasa Indonesia                                         |
| -------------------------------- | -------------------------------------- | ------------------------------------------------- | -------------------------------------------------------- |
| `location.id.invalid`            | A bad location id.                     | We couldn't find this location.                   | Lokasi ini tidak ditemukan.                              |
| `location.name.taken`            | An active location has the name.       | Another location already uses this name.          | Nama ini sudah dipakai lokasi lain.                      |
| `location.currency.unsupported`  | A currency the platform doesn't offer. | This currency isn't supported yet.                | Mata uang ini belum didukung.                            |
| `location.last_active`           | Deactivating the only active location. | You need at least one active location.            | Harus ada minimal satu lokasi aktif.                     |
| `location.reason.required`       | No reason to deactivate.               | Tell us why you're deactivating it.               | Tulis alasan penonaktifan.                               |
| `location.reason.too_short`      | Under 3 characters.                    | Use at least 3 characters.                        | Gunakan minimal 3 karakter.                              |
| `location.reason.too_long`       | Over 500 characters.                   | Use at most 500 characters.                       | Gunakan maksimal 500 karakter.                           |
| `venue.org.invalid`              | A bad organization id.                 | We couldn't find this restaurant.                 | Restoran ini tidak ditemukan.                            |
| `venue.location.invalid`         | A bad location id.                     | We couldn't find this location.                   | Lokasi ini tidak ditemukan.                              |
| `venue.field.invalid`            | Any other invalid value.               | Check this field and try again.                   | Periksa isian ini lalu coba lagi.                        |
| `venue.area.invalid`             | Not an area of this location.          | Choose an area of this location.                  | Pilih area di lokasi ini.                                |
| `venue.area.name.required`       | Blank area name.                       | Enter a name for the area.                        | Masukkan nama area.                                      |
| `venue.area.name.too_long`       | Over 60 characters.                    | Use at most 60 characters.                        | Gunakan maksimal 60 karakter.                            |
| `venue.area.name.taken`          | Name in use.                           | Another area already uses this name.              | Nama ini sudah dipakai area lain.                        |
| `venue.area.limit`               | 51st area.                             | A location can have up to 50 areas.               | Satu lokasi maksimal memiliki 50 area.                   |
| `venue.area.order.invalid`       | A bad order list.                      | That order couldn't be saved.                     | Urutan tidak dapat disimpan.                             |
| `venue.area.order.stale`         | The list changed meanwhile.            | The areas changed. Reload and try again.          | Daftar area sudah berubah. Muat ulang lalu coba lagi.    |
| `venue.table.invalid`            | A bad table id.                        | We couldn't find this table.                      | Meja ini tidak ditemukan.                                |
| `venue.table.label.required`     | Blank label.                           | Enter a table label.                              | Masukkan label meja.                                     |
| `venue.table.label.too_long`     | Over 20 characters.                    | Use at most 20 characters.                        | Gunakan maksimal 20 karakter.                            |
| `venue.table.label.taken`        | Label in use.                          | Another table here already uses this label.       | Label ini sudah dipakai meja lain di lokasi ini.         |
| `venue.table.capacity.invalid`   | Not 1 to 50.                           | Enter a number of seats from 1 to 50.             | Masukkan jumlah kursi 1 sampai 50.                       |
| `venue.table.position.invalid`   | A bad position, shape or rotation.     | That position couldn't be saved.                  | Posisi tidak dapat disimpan.                             |
| `venue.table.position.stale`     | The floor plan changed meanwhile.      | The floor plan changed. Reload and try again.     | Denah sudah berubah. Muat ulang lalu coba lagi.          |
| `venue.table.limit`              | Plan limit of tables.                  | Your plan has reached its limit of tables.        | Paket Anda sudah mencapai batas jumlah meja.             |
| `venue.station.invalid`          | Not a station of this location.        | Choose a station of this location.                | Pilih stasiun di lokasi ini.                             |
| `venue.station.name.required`    | Blank station name.                    | Enter a name for the station.                     | Masukkan nama stasiun.                                   |
| `venue.station.name.too_long`    | Over 40 characters.                    | Use at most 40 characters.                        | Gunakan maksimal 40 karakter.                            |
| `venue.station.name.taken`       | Name in use.                           | Another station already uses this name.           | Nama ini sudah dipakai stasiun lain.                     |
| `venue.station.limit`            | 21st station.                          | A location can have up to 20 stations.            | Satu lokasi maksimal memiliki 20 stasiun.                |
| `venue.station.order.invalid`    | A bad order list.                      | That order couldn't be saved.                     | Urutan tidak dapat disimpan.                             |
| `venue.station.order.stale`      | The list changed meanwhile.            | The stations changed. Reload and try again.       | Daftar stasiun sudah berubah. Muat ulang lalu coba lagi. |
| `venue.station.default_required` | Deactivating the default.              | Make another station the default first.           | Jadikan stasiun lain sebagai default terlebih dahulu.    |
| `venue.station.inactive`         | The station is deactivated.            | This station is deactivated. Reactivate it first. | Stasiun ini nonaktif. Aktifkan kembali terlebih dahulu.  |
| `venue.category.invalid`         | Not a category of this restaurant.     | We couldn't find this category.                   | Kategori ini tidak ditemukan.                            |
