# Contract: menu realtime (M2-BE-10)

Menu changes are broadcast per location. `docs/contracts/menu.md` (M2-BE-13) will fold this in.

## Channel

- Supabase Realtime **broadcast**, **private**, one channel per location: topic `location:<location id>:menu`, event `menu_changed`.
- Payload: `{ kind, id }`, **ids and a kind only** (no names or prices). The client refetches through the cached menu reads.

| `kind`           | Changed                                                                             | `id`         |
| ---------------- | ----------------------------------------------------------------------------------- | ------------ |
| `item`           | an item: created, edited, published, archived, its variants or modifier-group links | the item     |
| `category`       | a category: created, renamed, reordered, deleted                                    | the category |
| `modifier_group` | a modifier group or one of its modifiers                                            | the group    |
| `override`       | a price override, hidden at the location, or sold out (`location_menu_overrides`)   | the item     |

- A change to the **shared** menu (item, category, group) is sent on the channel of **every active location** of the organization. An **override** goes only to its own location. A deactivated location gets nothing.
- Sent in the same transaction as the change: a message exists only if the change committed. The same `(location, kind, id)` is sent once per transaction (saving an item with many variants is one message). A broadcast problem never fails a menu write.
- **Not sent:** a sold-out date lapsing at the location's local midnight (no write happens). Refetch on focus or at local midnight. **Compute "sold out today" from the location's local date (its timezone), not from the time of the last message**: an override row can read as sold out yesterday and not today with no message in between.
- Latency: measured in the integration test (local stack), a sold-out toggle and a price override reach a subscriber well under 2 seconds.

## Who can join

Members who can reach the location: Owner and Manager (every location), others where they work (or all-locations members, active locations), in an active organization and active themselves. A member of another organization, a member without that location, a non-member and `anon` cannot join: the join fails (`error` status) and nothing is delivered. Clients cannot send on the channel. Customer (guest) views are M4: they will need their own public mechanism; this channel is for signed-in staff.

## Client helper, for REYKI

```ts
import { subscribeToMenu, type MenuChange } from "@/lib/supabase/menu-realtime";

const sub = await subscribeToMenu(
  browserClient, // the signed-in browser client (lib/supabase/browser)
  locationId,
  (change: MenuChange) => refetch(), // { kind: "item" | "category" | "modifier_group" | "override" | "resync", id: string | null }
  (status) => setBanner(status), // "connected" | "reconnecting" | "error"
);
// on unmount
await sub.unsubscribe();
```

- **Refetch on change:** call the cached reads (`getLocationMenu`) again. Refetch once per burst; several messages can arrive together. The `id` lets a screen update only that item.
- **Reconnect:** Realtime does not replay missed messages. After the connection drops and comes back, the helper calls `onChange({ kind: "resync", id: null })` once: refetch everything. `onStatus` goes `reconnecting` then `connected`: show the offline banner in between.
- **Error:** `onStatus("error")` on the first join means the user may not join this location (no access, or signed out). Do not retry in a loop; show the screen from a normal fetch.
- Subscribe once per location screen, and unsubscribe on unmount or when the location switches.
- The browser client must be signed in. The helper calls `realtime.setAuth()` for you; after a token refresh the Supabase client updates it.

## Database

`private.menu_broadcast()` (trigger function, security definer, no API role can call it) on `menu_items`, `item_variants`, `item_modifier_groups`, `menu_categories`, `modifier_groups`, `modifiers` and `location_menu_overrides`. `private.can_join_menu_channel(topic)` and the policy `menu_channel_receive` (select, `authenticated`, broadcast only) on `realtime.messages`. There is no insert policy.
