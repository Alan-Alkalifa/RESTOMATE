-- M3-BE-01: order tables, plus what bills depend on (billing lock, completion after payment and the
-- table's service status). No POS actions yet: they arrive with M3-BE-02 to 07.
--
-- An order belongs to one location. Its lines copy names, the price, the tax rate and the station,
-- so a menu edit never changes it, and menu ids are kept without a foreign key. Orders, lines and
-- the history are never deleted (only the deletion of the whole organization removes them); a
-- line is voided. Clients read with orders.view and the location (RLS) and cannot write: writes go
-- through security definer functions.

-- Lets an order reference a table together with its location.
alter table public.tables
  add constraint tables_org_location_id_key unique (org_id, location_id, id);

-- Table service (the rest of it is M3-BE-07).
alter table public.tables
  add column service_status text not null default 'available'
    check (service_status in ('available', 'reserved', 'occupied', 'needs_cleaning'));

grant select (service_status) on table public.tables to authenticated;

-- ---------------------------------------------------------------------------------------------
-- orders
-- ---------------------------------------------------------------------------------------------
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null,
  -- qr and online are reserved for M4.
  channel text not null check (channel in ('dine_in', 'takeaway', 'qr', 'online')),
  table_id uuid,
  waiter_id uuid,
  status text not null default 'placed'
    check (status in ('placed', 'accepted', 'preparing', 'ready', 'served', 'completed', 'cancelled')),
  -- The location's local date when the order was made, and its number on that date. Both are set
  -- by a trigger.
  business_date date not null,
  order_number integer not null check (order_number > 0),
  version integer not null default 1 check (version > 0),
  locked_for_billing boolean not null default false,
  -- When its bill was fully paid. Payment never skips the kitchen: a paid order completes once served.
  paid_at timestamptz,
  voided_at timestamptz,
  voided_by uuid,
  void_reason text check (void_reason is null or char_length(btrim(void_reason)) between 1 and 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint orders_org_location_id_key unique (org_id, location_id, id),
  constraint orders_number_key unique (location_id, business_date, order_number),
  constraint orders_location_fkey
    foreign key (org_id, location_id) references public.locations (org_id, id),
  constraint orders_table_fkey
    foreign key (org_id, location_id, table_id) references public.tables (org_id, location_id, id),
  constraint orders_waiter_fkey
    foreign key (org_id, waiter_id) references public.organization_members (org_id, id)
    on delete set null (waiter_id),
  constraint orders_voided_by_fkey
    foreign key (org_id, voided_by) references public.organization_members (org_id, id)
    on delete set null (voided_by),
  constraint orders_dine_in_has_table check (channel <> 'dine_in' or table_id is not null),
  constraint orders_no_table check (channel not in ('takeaway', 'online') or table_id is null),
  constraint orders_void_complete check (
    (voided_at is null) = (void_reason is null) and (voided_by is null or voided_at is not null)
  ),
  constraint orders_voided_is_cancelled check (voided_at is null or status = 'cancelled'),
  constraint orders_paid_is_locked check (paid_at is null or locked_for_billing)
);

create index orders_location_status_idx on public.orders (org_id, location_id, status);
create index orders_table_idx on public.orders (org_id, location_id, table_id);
create index orders_waiter_idx on public.orders (org_id, waiter_id);
create index orders_voided_by_idx on public.orders (org_id, voided_by);

-- ---------------------------------------------------------------------------------------------
-- order_items
-- ---------------------------------------------------------------------------------------------
create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null,
  order_id uuid not null,
  menu_item_id uuid not null,
  variant_id uuid,
  item_name text not null check (char_length(item_name) between 1 and 120),
  variant_name text check (variant_name is null or char_length(variant_name) between 1 and 120),
  qty integer not null check (qty between 1 and 999),
  -- One unit without modifiers, in the currency's smallest unit.
  unit_price integer not null check (unit_price between 0 and 100000000),
  tax_bps integer not null check (tax_bps between 0 and 10000),
  station_id uuid,
  note text check (note is null or char_length(note) between 1 and 500),
  sort_order integer not null default 0,
  -- Null until the line is sent to the kitchen. A sent line's snapshot is frozen.
  sent_at timestamptz,
  voided_at timestamptz,
  voided_by uuid,
  void_reason text check (void_reason is null or char_length(btrim(void_reason)) between 1 and 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint order_items_org_location_id_key unique (org_id, location_id, id),
  constraint order_items_order_fkey
    foreign key (org_id, location_id, order_id)
    references public.orders (org_id, location_id, id) on delete cascade,
  constraint order_items_station_fkey
    foreign key (org_id, location_id, station_id)
    references public.kitchen_stations (org_id, location_id, id),
  constraint order_items_voided_by_fkey
    foreign key (org_id, voided_by) references public.organization_members (org_id, id)
    on delete set null (voided_by),
  constraint order_items_variant_named check ((variant_id is null) = (variant_name is null)),
  constraint order_items_void_complete check (
    (voided_at is null) = (void_reason is null) and (voided_by is null or voided_at is not null)
  )
);

create index order_items_order_idx on public.order_items (org_id, location_id, order_id);
create index order_items_station_idx on public.order_items (org_id, location_id, station_id);
create index order_items_voided_by_idx on public.order_items (org_id, voided_by);

-- ---------------------------------------------------------------------------------------------
-- order_item_modifiers
-- ---------------------------------------------------------------------------------------------
create table public.order_item_modifiers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null,
  order_item_id uuid not null,
  modifier_id uuid not null,
  name text not null check (char_length(name) between 1 and 120),
  -- Added to the line's unit price.
  price_delta integer not null check (price_delta between 0 and 100000000),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint order_item_modifiers_item_fkey
    foreign key (org_id, location_id, order_item_id)
    references public.order_items (org_id, location_id, id) on delete cascade
);

create index order_item_modifiers_item_idx
  on public.order_item_modifiers (org_id, location_id, order_item_id);

-- ---------------------------------------------------------------------------------------------
-- order_events: the history. Append only.
-- ---------------------------------------------------------------------------------------------
create table public.order_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null,
  order_id uuid not null,
  order_item_id uuid,
  -- The member who did it. Null when the server did, or the member no longer exists.
  actor_id uuid,
  kind text not null check (kind in (
    'created', 'items_added', 'sent', 'status_changed', 'item_voided', 'order_voided',
    'table_changed', 'merged', 'billing_locked', 'billing_unlocked', 'paid'
  )),
  from_status text,
  to_status text,
  reason text check (reason is null or char_length(reason) <= 500),
  at timestamptz not null default now(),
  constraint order_events_order_fkey
    foreign key (org_id, location_id, order_id)
    references public.orders (org_id, location_id, id) on delete cascade,
  constraint order_events_item_fkey
    foreign key (org_id, location_id, order_item_id)
    references public.order_items (org_id, location_id, id) on delete cascade,
  constraint order_events_actor_fkey
    foreign key (org_id, actor_id) references public.organization_members (org_id, id)
    on delete set null (actor_id)
);

create index order_events_order_idx on public.order_events (org_id, location_id, order_id, at);
create index order_events_item_idx on public.order_events (org_id, location_id, order_item_id);
create index order_events_actor_idx on public.order_events (org_id, actor_id);

-- ---------------------------------------------------------------------------------------------
-- Order numbers: one counter per location and local date.
-- ---------------------------------------------------------------------------------------------
create table private.order_counters (
  location_id uuid not null references public.locations (id) on delete cascade,
  business_date date not null,
  last_number integer not null check (last_number > 0),
  primary key (location_id, business_date)
);

alter table private.order_counters enable row level security;

-- The upsert locks the counter row until the transaction ends, so concurrent orders of a location
-- get different numbers, and a rolled-back order leaves no gap.
create function private.number_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_timezone text;
begin
  select l.timezone into v_timezone from public.locations l
  where l.id = new.location_id and l.org_id = new.org_id;
  if v_timezone is null then
    raise exception 'ORDER_INVALID' using errcode = 'P0001';
  end if;

  new.business_date := (new.created_at at time zone v_timezone)::date;

  insert into private.order_counters as c (location_id, business_date, last_number)
  values (new.location_id, new.business_date, 1)
  on conflict (location_id, business_date) do update set last_number = c.last_number + 1
  returning c.last_number into new.order_number;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Guards. They hold for every writer, the security definer functions included.
-- ---------------------------------------------------------------------------------------------
create function private.guard_order_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.org_id, new.location_id, new.channel, new.business_date, new.order_number, new.created_at)
     is distinct from
     (old.org_id, old.location_id, old.channel, old.business_date, old.order_number, old.created_at) then
    raise exception 'ORDER_FROZEN' using errcode = 'P0001';
  end if;
  if old.paid_at is not null and new.paid_at is distinct from old.paid_at then
    raise exception 'ORDER_FROZEN' using errcode = 'P0001';
  end if;
  -- A billed order can't be voided or cancelled: cancel the unpaid bill first.
  if old.locked_for_billing
     and (new.voided_at is distinct from old.voided_at
          or (new.status = 'cancelled' and old.status <> 'cancelled')) then
    raise exception 'ORDER_LOCKED' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- Orders, lines, modifiers and events go only with their parent: a delete while the parent still
-- exists is refused. A cascade from the organization has already removed the parent.
create function private.refuse_order_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_parent_exists boolean;
begin
  if tg_table_name = 'orders' then
    v_parent_exists := exists (select 1 from public.organizations o where o.id = old.org_id);
  elsif tg_table_name = 'order_item_modifiers' then
    v_parent_exists := exists (select 1 from public.order_items i where i.id = old.order_item_id);
  else
    v_parent_exists := exists (select 1 from public.orders o where o.id = old.order_id);
  end if;
  if v_parent_exists then
    raise exception 'ORDER_NO_DELETE' using errcode = 'P0001';
  end if;
  return old;
end;
$$;

-- Locks the order row (so it waits for, or blocks, lock_orders_for_billing) and refuses a change to
-- a billed order.
create function private.assert_order_unlocked(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_locked boolean;
begin
  select o.locked_for_billing into v_locked
  from public.orders o where o.id = p_order_id for no key update;
  if v_locked then
    raise exception 'ORDER_LOCKED' using errcode = 'P0001';
  end if;
end;
$$;

create function private.guard_order_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Removing a member only clears voided_by; that is not a change to the line.
  if tg_op = 'UPDATE'
     and old.voided_by is not null and new.voided_by is null
     and to_jsonb(new) - 'voided_by' - 'updated_at' = to_jsonb(old) - 'voided_by' - 'updated_at' then
    return new;
  end if;

  -- Sending a billed line to the kitchen changes nothing on the bill, so the lock allows it: a
  -- takeaway can be paid before it is cooked.
  if not (tg_op = 'UPDATE'
          and old.sent_at is null and new.sent_at is not null
          and to_jsonb(new) - array['sent_at', 'station_id', 'updated_at']
              = to_jsonb(old) - array['sent_at', 'station_id', 'updated_at']) then
    perform private.assert_order_unlocked(new.order_id);
  end if;

  if tg_op = 'UPDATE' then
    if (new.org_id, new.location_id, new.order_id) is distinct from (old.org_id, old.location_id, old.order_id)
       or (old.sent_at is not null
           and (new.menu_item_id, new.variant_id, new.item_name, new.variant_name, new.qty,
                new.unit_price, new.tax_bps, new.station_id, new.note, new.sent_at)
               is distinct from
               (old.menu_item_id, old.variant_id, old.item_name, old.variant_name, old.qty,
                old.unit_price, old.tax_bps, old.station_id, old.note, old.sent_at)) then
      raise exception 'ORDER_FROZEN' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

create function private.guard_order_item_modifier()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_line uuid;
  v_order uuid;
  v_sent timestamptz;
begin
  -- On update both lines count: the one the modifier is on and the one it would move to.
  foreach v_line in array
    case when tg_op = 'UPDATE' then array[old.order_item_id, new.order_item_id] else array[new.order_item_id] end
  loop
    select i.order_id, i.sent_at into v_order, v_sent
    from public.order_items i where i.id = v_line;
    perform private.assert_order_unlocked(v_order);
    if v_sent is not null then
      raise exception 'ORDER_FROZEN' using errcode = 'P0001';
    end if;
  end loop;
  return new;
end;
$$;

create function private.guard_order_event()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.actor_id is not null and new.actor_id is null
     and to_jsonb(new) - 'actor_id' = to_jsonb(old) - 'actor_id' then
    return new;
  end if;
  raise exception 'ORDER_FROZEN' using errcode = 'P0001';
end;
$$;

create trigger orders_number before insert on public.orders
  for each row execute function private.number_order();
create trigger orders_guard_update before update on public.orders
  for each row execute function private.guard_order_update();
create trigger orders_refuse_delete before delete on public.orders
  for each row execute function private.refuse_order_delete();
create trigger orders_set_updated_at before update on public.orders
  for each row execute function private.set_updated_at();

create trigger order_items_guard before insert or update on public.order_items
  for each row execute function private.guard_order_item();
create trigger order_items_refuse_delete before delete on public.order_items
  for each row execute function private.refuse_order_delete();
create trigger order_items_set_updated_at before update on public.order_items
  for each row execute function private.set_updated_at();

create trigger order_item_modifiers_guard before insert or update on public.order_item_modifiers
  for each row execute function private.guard_order_item_modifier();
create trigger order_item_modifiers_refuse_delete before delete on public.order_item_modifiers
  for each row execute function private.refuse_order_delete();
create trigger order_item_modifiers_set_updated_at before update on public.order_item_modifiers
  for each row execute function private.set_updated_at();

create trigger order_events_guard before update on public.order_events
  for each row execute function private.guard_order_event();
create trigger order_events_refuse_delete before delete on public.order_events
  for each row execute function private.refuse_order_delete();

-- ---------------------------------------------------------------------------------------------
-- Completion. A paid order completes when it is served, and a table whose orders are all completed
-- or cancelled then needs cleaning.
-- ---------------------------------------------------------------------------------------------
create function private.complete_paid_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.orders set status = 'completed', version = version + 1 where id = new.id;
  insert into public.order_events (org_id, location_id, order_id, actor_id, kind, from_status, to_status)
  values (new.org_id, new.location_id, new.id, private.my_member_id(new.org_id),
          'status_changed', 'served', 'completed');
  return null;
end;
$$;

create function private.clean_table_after_completion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- The table is locked before looking for other open orders, so two completions at one table
  -- can't each see the other's order as still open.
  perform 1 from public.tables t where t.id = new.table_id for no key update;
  update public.tables t set service_status = 'needs_cleaning'
  where t.id = new.table_id
    and not exists (
      select 1 from public.orders other
      where other.org_id = t.org_id and other.location_id = t.location_id and other.table_id = t.id
        and other.status not in ('completed', 'cancelled')
    );
  return null;
end;
$$;

create trigger orders_complete_paid after update of status on public.orders
  for each row when (new.status = 'served' and old.status <> 'served' and new.paid_at is not null)
  execute function private.complete_paid_order();
create trigger orders_clean_table after update of status on public.orders
  for each row when (new.status = 'completed' and old.status <> 'completed' and new.table_id is not null)
  execute function private.clean_table_after_completion();

-- ---------------------------------------------------------------------------------------------
-- Billing lock. For security definer functions that have checked their caller (CARLO's bills):
-- no API role can execute these.
-- ---------------------------------------------------------------------------------------------

-- All or nothing. ORDER_NOT_FOUND: no ids, or an unknown one. ORDER_INVALID: orders of more than
-- one location. ORDER_LOCKED: one is already on a bill. ORDER_CANCELLED: one is cancelled.
create function private.lock_orders_for_billing(p_order_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_location uuid;
  v_found integer := 0;
begin
  -- In id order, so two bills that share orders can't deadlock.
  for v_order in
    select * from public.orders o where o.id = any (p_order_ids) order by o.id for no key update
  loop
    v_found := v_found + 1;
    if v_location is not null and v_order.location_id <> v_location then
      raise exception 'ORDER_INVALID' using errcode = 'P0001';
    end if;
    v_location := v_order.location_id;
    if v_order.locked_for_billing then
      raise exception 'ORDER_LOCKED' using errcode = 'P0001';
    end if;
    if v_order.status = 'cancelled' then
      raise exception 'ORDER_CANCELLED' using errcode = 'P0001';
    end if;
  end loop;

  -- Compared with the number of ids sent, so a null or a repeated id is refused too.
  if v_found = 0 or v_found <> cardinality(p_order_ids) then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;

  update public.orders set locked_for_billing = true, version = version + 1
  where id = any (p_order_ids);

  insert into public.order_events (org_id, location_id, order_id, actor_id, kind)
  select o.org_id, o.location_id, o.id, private.my_member_id(o.org_id), 'billing_locked'
  from public.orders o where o.id = any (p_order_ids);
end;
$$;

-- Orders that are not locked are left alone. ORDER_NOT_FOUND: an unknown id. ORDER_PAID: one is paid.
create function private.unlock_orders_for_billing(p_order_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.orders o where o.id = any (p_order_ids) order by o.id for no key update;

  if coalesce(cardinality(p_order_ids), 0) = 0
     or (select count(*) from public.orders o where o.id = any (p_order_ids)) <> cardinality(p_order_ids) then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.orders o where o.id = any (p_order_ids) and o.paid_at is not null) then
    raise exception 'ORDER_PAID' using errcode = 'P0001';
  end if;

  with unlocked as (
    update public.orders set locked_for_billing = false, version = version + 1
    where id = any (p_order_ids) and locked_for_billing
    returning org_id, location_id, id
  )
  insert into public.order_events (org_id, location_id, order_id, actor_id, kind)
  select u.org_id, u.location_id, u.id, private.my_member_id(u.org_id), 'billing_unlocked'
  from unlocked u;
end;
$$;

-- Called when the bill of these orders is fully paid. Records paid_at. A served order completes at
-- once; any other keeps its state and completes when it is served. Orders already paid are left alone.
-- ORDER_NOT_FOUND and ORDER_INVALID as above; ORDER_NOT_LOCKED: an order is not on a bill;
-- ORDER_CANCELLED: one is cancelled. Locks the orders, then their tables, each in id order.
create function private.complete_orders_after_payment(p_order_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_location uuid;
  v_found integer := 0;
begin
  for v_order in
    select * from public.orders o where o.id = any (p_order_ids) order by o.id for no key update
  loop
    v_found := v_found + 1;
    if v_location is not null and v_order.location_id <> v_location then
      raise exception 'ORDER_INVALID' using errcode = 'P0001';
    end if;
    v_location := v_order.location_id;
    if v_order.status = 'cancelled' then
      raise exception 'ORDER_CANCELLED' using errcode = 'P0001';
    end if;
    if not v_order.locked_for_billing then
      raise exception 'ORDER_NOT_LOCKED' using errcode = 'P0001';
    end if;
  end loop;

  -- Compared with the number of ids sent, so a null or a repeated id is refused too.
  if v_found = 0 or v_found <> cardinality(p_order_ids) then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;

  -- The tables are locked before looking for other open orders, so two payments at one table
  -- can't each see the other's order as still open.
  perform 1 from public.tables t
  where t.id in (select o.table_id from public.orders o where o.id = any (p_order_ids))
  order by t.id for no key update;

  insert into public.order_events (org_id, location_id, order_id, actor_id, kind)
  select o.org_id, o.location_id, o.id, private.my_member_id(o.org_id), 'paid'
  from public.orders o where o.id = any (p_order_ids) and o.paid_at is null;

  insert into public.order_events (org_id, location_id, order_id, actor_id, kind, from_status, to_status)
  select o.org_id, o.location_id, o.id, private.my_member_id(o.org_id), 'status_changed', 'served', 'completed'
  from public.orders o where o.id = any (p_order_ids) and o.paid_at is null and o.status = 'served';

  update public.orders
  set paid_at = now(), version = version + 1,
      status = case when status = 'served' then 'completed' else status end
  where id = any (p_order_ids) and paid_at is null;
end;
$$;

revoke all on function private.number_order() from public, anon, authenticated, service_role;
revoke all on function private.guard_order_update() from public, anon, authenticated, service_role;
revoke all on function private.refuse_order_delete() from public, anon, authenticated, service_role;
revoke all on function private.assert_order_unlocked(uuid) from public, anon, authenticated, service_role;
revoke all on function private.guard_order_item() from public, anon, authenticated, service_role;
revoke all on function private.guard_order_item_modifier() from public, anon, authenticated, service_role;
revoke all on function private.guard_order_event() from public, anon, authenticated, service_role;
revoke all on function private.complete_paid_order() from public, anon, authenticated, service_role;
revoke all on function private.clean_table_after_completion() from public, anon, authenticated, service_role;
revoke all on function private.lock_orders_for_billing(uuid[]) from public, anon, authenticated, service_role;
revoke all on function private.unlock_orders_for_billing(uuid[]) from public, anon, authenticated, service_role;
revoke all on function private.complete_orders_after_payment(uuid[]) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------------------------
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_item_modifiers enable row level security;
alter table public.order_events enable row level security;

grant select on table
  public.orders, public.order_items, public.order_item_modifiers, public.order_events
  to authenticated, service_role;

create policy orders_select on public.orders
  for select to authenticated
  using (
    (select private.has_permission(org_id, 'orders.view'))
    and (select private.has_location_access(org_id, location_id))
  );

create policy order_items_select on public.order_items
  for select to authenticated
  using (
    (select private.has_permission(org_id, 'orders.view'))
    and (select private.has_location_access(org_id, location_id))
  );

create policy order_item_modifiers_select on public.order_item_modifiers
  for select to authenticated
  using (
    (select private.has_permission(org_id, 'orders.view'))
    and (select private.has_location_access(org_id, location_id))
  );

create policy order_events_select on public.order_events
  for select to authenticated
  using (
    (select private.has_permission(org_id, 'orders.view'))
    and (select private.has_location_access(org_id, location_id))
  );
