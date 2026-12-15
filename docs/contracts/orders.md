# Orders contract (first version, M3-BE-01)

The order tables and what bills depend on. POS actions (open, add round, send, serve, void), the
state machine, tickets and table service follow in M3-BE-02 to 07.

## Tables

All four order tables are **read only** for clients: `orders.view` and access to the location (RLS).
Writes go through security definer functions. Nothing is ever deleted: a line is **voided** (who,
when, reason). Only deleting a whole organization removes its orders.

| Table                  | Columns                                                                                                                                                                                                                                  |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `orders`               | `id`, `org_id`, `location_id`, `channel`, `table_id`, `waiter_id` (member), `status`, `business_date`, `order_number`, `version`, `locked_for_billing`, `paid_at`, `voided_at`, `voided_by`, `void_reason`, `created_at`, `updated_at`   |
| `order_items`          | `id`, `org_id`, `location_id`, `order_id`, `menu_item_id`, `variant_id`, `item_name`, `variant_name`, `qty`, `unit_price`, `tax_bps`, `station_id`, `note`, `sort_order`, `sent_at`, `voided_at`, `voided_by`, `void_reason`, timestamps |
| `order_item_modifiers` | `id`, `org_id`, `location_id`, `order_item_id`, `modifier_id`, `name`, `price_delta`, `sort_order`, timestamps                                                                                                                           |
| `order_events`         | `id`, `org_id`, `location_id`, `order_id`, `order_item_id`, `actor_id` (member), `kind`, `from_status`, `to_status`, `reason`, `at`                                                                                                      |

- `channel`: `dine_in`, `takeaway` (`qr` and `online` are reserved for M4). A dine-in order has a table; takeaway and online orders have none.
- `status`: `placed`, `accepted`, `preparing`, `ready`, `served`, `completed`, `cancelled`. The allowed moves arrive with M3-BE-02.
- **Snapshot.** Names, `unit_price`, `tax_bps` and `station_id` are copies, so a menu edit never changes an order. `menu_item_id`, `variant_id` and `modifier_id` are only for reference (no foreign key). Once `sent_at` is set, the line and its modifiers are frozen (it can still be voided).
- **Money** is in the currency's smallest unit. `unit_price` is one unit **without** modifiers; `tax_bps` is the rate that applies to the line. A line is `qty × (unit_price + sum of price_delta)`; a voided line counts for nothing. Sum with `lib/money`.
- `version` goes up on a write that another device must not overwrite (billing lock, unlock, payment, completion; the POS actions from M3-BE-03).
- `order_events.kind`: `created`, `items_added`, `sent`, `status_changed`, `item_voided`, `order_voided`, `table_changed`, `merged`, `billing_locked`, `billing_unlocked`, `paid`.

### Order number

`order_number` starts at 1 for each location on each **local calendar date** (`business_date`, in the
location's time zone) and is set by the database on insert. It is unique per location and date, with
no gaps from failed inserts, also when orders are made at the same moment. Show it with the date
where orders of several days can appear.

## Table service status

`tables.service_status`: `available` (default), `reserved`, `occupied`, `needs_cleaning`. Readable
like the other table columns (`tables.view` and the location). The actions that change it (seat,
clean, move, merge) come with M3-BE-07.

## Functions for bills

In schema `private`, **not executable by any API role**: call them from your own
`security definer` function, after that function has checked the caller. They check the orders, not
the caller. All are all-or-nothing and run in your transaction.

| Function                                        | Does                                                                                                                        |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `private.lock_orders_for_billing(uuid[])`       | Call when creating a bill. Sets `locked_for_billing`: no line can then be added, changed or voided, and no order cancelled. |
| `private.unlock_orders_for_billing(uuid[])`     | Call when cancelling an **unpaid** bill. Orders that are not locked are left alone.                                         |
| `private.complete_orders_after_payment(uuid[])` | Call when the bill is **fully paid**. Sets `paid_at`. See below. Calling it again changes nothing.                          |

The one change a locked order accepts on its lines is **sending them to the kitchen** (`sent_at` and
`station_id`, nothing else), so it can be billed and paid before it is cooked.

### Payment and completion

Payment never skips the kitchen.

- A **served** order completes as soon as it is paid.
- Any other order keeps its status (`paid_at` is set) and goes through the kitchen as usual. The update
  that makes it `served` completes it in the same statement; `UPDATE … RETURNING` still shows `served`,
  so read the row again.
- A table becomes `needs_cleaning` when an order of it completes and it has no other order that is
  neither completed nor cancelled.
- A paid order stays locked.

The ids must be distinct orders of **one location**. Errors are `P0001` with these messages:

| Message            | From           | Meaning                                                                              |
| ------------------ | -------------- | ------------------------------------------------------------------------------------ |
| `ORDER_NOT_FOUND`  | all three      | No ids, a null or an unknown id (also a repeated id).                                |
| `ORDER_INVALID`    | lock, complete | Orders of more than one location.                                                    |
| `ORDER_LOCKED`     | lock           | An order is already on a bill. Also raised by any write that a locked order refuses. |
| `ORDER_CANCELLED`  | lock, complete | An order is cancelled.                                                               |
| `ORDER_NOT_LOCKED` | complete       | An order is not on a bill.                                                           |
| `ORDER_PAID`       | unlock         | An order is paid.                                                                    |

Lock order, to avoid deadlocks: orders first (by id), then tables (by id). A function of yours that
also locks a table must keep it.

## Realtime (the convention; joining comes with M3-BE-08)

One **private broadcast** channel per location carries orders, tickets, tables, bills and payments.

- Topic `location:<location id>:service`, event `service_changed`.
- Payload `{ kind, id }`: **ids and a kind only** (no names or amounts). Clients refetch.

| `kind`    | `id`                              |
| --------- | --------------------------------- |
| `order`   | the order (its lines included)    |
| `ticket`  | the kitchen ticket                |
| `ready`   | the order that has items to serve |
| `table`   | the table                         |
| `bill`    | the bill                          |
| `payment` | the bill that was paid on         |

Send it in the same transaction as the change, and never let it fail the write:

```sql
begin
  perform realtime.send(
    jsonb_build_object('kind', 'bill', 'id', v_bill_id),
    'service_changed', 'location:' || v_location_id::text || ':service', true);
exception when others then
  null;
end;
```

Until M3-BE-08 adds the access policy and the client hook, no client can join the channel.
