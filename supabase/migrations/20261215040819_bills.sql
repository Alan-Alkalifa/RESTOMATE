-- M3-BE-09: bills.
--
-- A bill links to orders, never to tables. Its lines copy the order lines and the amounts, and the
-- bill copies the location's tax settings, so an old bill never changes. The money is computed by
-- the app (lib/money) and the database does not repeat that arithmetic: so create_bill runs for
-- service_role only, after the action has checked the caller, and it checks the caller again,
-- locks the orders and checks the lines against them. Cancelling carries no amounts and is called
-- by the member. Clients read with pos.use or payments.view and the location, and cannot write.

create table public.bills (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null,
  -- M3-BE-12 adds the payment states.
  status text not null default 'open' check (status in ('open', 'cancelled')),
  version integer not null default 1 check (version > 0),
  -- The location's settings when the bill was made.
  service_charge_bps integer not null check (service_charge_bps between 0 and 10000),
  tax_on_service boolean not null,
  tax_inclusive boolean not null,
  -- In the currency's smallest unit.
  subtotal bigint not null check (subtotal >= 0),
  item_discount bigint not null check (item_discount >= 0),
  bill_discount bigint not null check (bill_discount >= 0),
  service_charge bigint not null check (service_charge >= 0),
  tax bigint not null check (tax >= 0),
  total bigint not null check (total >= 0),
  -- One entry per tax rate: { taxBps, serviceCharge, base, tax }.
  taxes jsonb not null check (jsonb_typeof(taxes) = 'array'),
  created_by uuid,
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancel_reason text check (cancel_reason is null or char_length(btrim(cancel_reason)) between 1 and 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint bills_org_location_id_key unique (org_id, location_id, id),
  constraint bills_location_fkey
    foreign key (org_id, location_id) references public.locations (org_id, id),
  constraint bills_created_by_fkey
    foreign key (org_id, created_by) references public.organization_members (org_id, id)
    on delete set null (created_by),
  constraint bills_cancelled_by_fkey
    foreign key (org_id, cancelled_by) references public.organization_members (org_id, id)
    on delete set null (cancelled_by),
  constraint bills_total_adds_up check (
    total = subtotal - item_discount - bill_discount + service_charge
            + case when tax_inclusive then 0 else tax end
  ),
  constraint bills_cancel_complete check (
    (status = 'cancelled') = (cancelled_at is not null)
  )
);

create index bills_location_idx on public.bills (org_id, location_id, created_at);
create index bills_created_by_idx on public.bills (org_id, created_by);
create index bills_cancelled_by_idx on public.bills (org_id, cancelled_by);

create table public.bill_orders (
  bill_id uuid not null,
  order_id uuid not null,
  org_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null,
  primary key (bill_id, order_id),
  constraint bill_orders_bill_fkey
    foreign key (org_id, location_id, bill_id)
    references public.bills (org_id, location_id, id) on delete cascade,
  constraint bill_orders_order_fkey
    foreign key (org_id, location_id, order_id)
    references public.orders (org_id, location_id, id) on delete cascade
);

create index bill_orders_bill_idx on public.bill_orders (org_id, location_id, bill_id);
create index bill_orders_order_idx on public.bill_orders (org_id, location_id, order_id);

create table public.bill_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null,
  bill_id uuid not null,
  order_id uuid not null,
  order_item_id uuid not null,
  -- Its own, so a later split can bill part of a line.
  quantity integer not null check (quantity between 1 and 999),
  item_name text not null,
  variant_name text,
  -- One unit without modifiers.
  unit_price integer not null check (unit_price >= 0),
  -- [{ name, priceDelta }]
  modifiers jsonb not null check (jsonb_typeof(modifiers) = 'array'),
  tax_bps integer not null check (tax_bps between 0 and 10000),
  gross bigint not null check (gross >= 0),
  discount bigint not null check (discount >= 0),
  bill_discount bigint not null check (bill_discount >= 0),
  net bigint not null check (net >= 0),
  sort_order integer not null,
  constraint bill_items_line_key unique (bill_id, order_item_id),
  constraint bill_items_bill_order_fkey
    foreign key (bill_id, order_id)
    references public.bill_orders (bill_id, order_id) on delete cascade,
  constraint bill_items_bill_fkey
    foreign key (org_id, location_id, bill_id)
    references public.bills (org_id, location_id, id) on delete cascade,
  constraint bill_items_order_item_fkey
    foreign key (org_id, location_id, order_item_id)
    references public.order_items (org_id, location_id, id) on delete cascade,
  constraint bill_items_net_adds_up check (net = gross - discount - bill_discount)
);

create index bill_items_bill_order_idx on public.bill_items (bill_id, order_id);
create index bill_items_bill_idx on public.bill_items (org_id, location_id, bill_id);
create index bill_items_order_item_idx on public.bill_items (org_id, location_id, order_item_id);

create trigger bills_set_updated_at before update on public.bills
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------------------------
alter table public.bills enable row level security;
alter table public.bill_orders enable row level security;
alter table public.bill_items enable row level security;

grant select on table public.bills, public.bill_orders, public.bill_items
  to authenticated, service_role;

create policy bills_select on public.bills
  for select to authenticated
  using (
    ((select private.has_permission(org_id, 'pos.use'))
      or (select private.has_permission(org_id, 'payments.view')))
    and (select private.has_location_access(org_id, location_id))
  );

create policy bill_orders_select on public.bill_orders
  for select to authenticated
  using (
    ((select private.has_permission(org_id, 'pos.use'))
      or (select private.has_permission(org_id, 'payments.view')))
    and (select private.has_location_access(org_id, location_id))
  );

create policy bill_items_select on public.bill_items
  for select to authenticated
  using (
    ((select private.has_permission(org_id, 'pos.use'))
      or (select private.has_permission(org_id, 'payments.view')))
    and (select private.has_location_access(org_id, location_id))
  );

-- ---------------------------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------------------------

-- Tells the location's screens that a bill changed (docs/contracts/orders.md). Never fails a write.
create function private.broadcast_bill(p_location_id uuid, p_bill_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(
    jsonb_build_object('kind', 'bill', 'id', p_bill_id),
    'service_changed', 'location:' || p_location_id::text || ':service', true);
exception when others then
  null;
end;
$$;

revoke all on function private.broadcast_bill(uuid, uuid)
  from public, anon, authenticated, service_role;

-- p_orders: [{ id, version }], the orders as the caller read them.
-- p_bill: the lib/money result (see lib/actions/bills/input.ts). Its lines must be exactly the
-- live lines of the orders, and its settings the location's, or nothing is written (STALE).
create function public.create_bill(
  p_actor_id uuid,
  p_org_id uuid,
  p_location_id uuid,
  p_orders jsonb,
  p_bill jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_claims text := current_setting('request.jwt.claims', true);
  v_member uuid;
  v_ids uuid[];
  v_locked_count integer;
  v_stale boolean;
  v_location public.locations;
  v_bill_id uuid;
begin
  -- The access helpers and the order history read auth.uid(): act as the member for this call.
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', p_actor_id, 'role', 'authenticated')::text, true);

  v_member := private.my_member_id(p_org_id);
  if v_member is null or not private.has_permission(p_org_id, 'pos.use') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  select * into v_location from public.locations l
  where l.id = p_location_id and l.org_id = p_org_id for share;
  if not found then
    raise exception 'LOCATION_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not private.has_location_access(p_org_id, p_location_id) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  select array_agg(o.id) into v_ids from jsonb_to_recordset(p_orders) as o(id uuid, version integer);

  -- Another tenant's or location's order does not exist here. Locked in id order, as
  -- lock_orders_for_billing does.
  perform 1 from public.orders o
  where o.org_id = p_org_id and o.location_id = p_location_id and o.id = any (v_ids)
  order by o.id for no key update;
  get diagnostics v_locked_count = row_count;
  if v_ids is null or v_locked_count <> cardinality(v_ids) then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;

  -- Read before the lock raises the version.
  select exists (
    select 1 from jsonb_to_recordset(p_orders) as sent(id uuid, version integer)
    join public.orders o on o.id = sent.id
    where o.version is distinct from sent.version
  ) into v_stale;

  -- ORDER_LOCKED and ORDER_CANCELLED come first: they say more than STALE.
  perform private.lock_orders_for_billing(v_ids);
  if v_stale then
    raise exception 'STALE' using errcode = 'P0001';
  end if;

  if (v_location.service_charge_bps, v_location.tax_on_service, v_location.tax_inclusive)
     is distinct from
     ((p_bill ->> 'serviceChargeBps')::integer, (p_bill ->> 'taxOnService')::boolean,
      (p_bill ->> 'taxInclusive')::boolean) then
    raise exception 'STALE' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from unnest(v_ids) as x(id)
    where not exists (
      select 1 from public.order_items i where i.order_id = x.id and i.voided_at is null
    )
  ) then
    raise exception 'ORDER_EMPTY' using errcode = 'P0001';
  end if;
  -- A billed order is frozen: an unsent line could never reach the kitchen.
  if exists (
    select 1 from public.order_items i
    where i.order_id = any (v_ids) and i.voided_at is null and i.sent_at is null
  ) then
    raise exception 'ORDER_NOT_SENT' using errcode = 'P0001';
  end if;

  -- Every live line once, with its own quantity and price.
  if exists (
    with live as (
      select i.id, i.qty,
             i.qty::bigint * (i.unit_price + coalesce((
               select sum(m.price_delta) from public.order_item_modifiers m
               where m.order_item_id = i.id), 0)) as gross
      from public.order_items i
      where i.order_id = any (v_ids) and i.voided_at is null
    ),
    sent as (
      select * from jsonb_to_recordset(p_bill -> 'lines')
        as l("orderItemId" uuid, quantity integer, gross bigint)
    )
    select 1 from live full join sent on sent."orderItemId" = live.id
    where live.id is null or sent."orderItemId" is null
       or sent.quantity is distinct from live.qty or sent.gross is distinct from live.gross
  ) or jsonb_array_length(p_bill -> 'lines') <> (
    select count(*) from public.order_items i where i.order_id = any (v_ids) and i.voided_at is null
  ) then
    raise exception 'STALE' using errcode = 'P0001';
  end if;

  if ((p_bill ->> 'subtotal')::bigint, (p_bill ->> 'itemDiscount')::bigint,
      (p_bill ->> 'billDiscount')::bigint)
     is distinct from (
       select (sum(l.gross)::bigint, sum(l.discount)::bigint, sum(l."billDiscount")::bigint)
       from jsonb_to_recordset(p_bill -> 'lines')
         as l(gross bigint, discount bigint, "billDiscount" bigint)
     ) then
    raise exception 'BILL_INVALID' using errcode = 'P0001';
  end if;

  insert into public.bills (
    org_id, location_id, service_charge_bps, tax_on_service, tax_inclusive,
    subtotal, item_discount, bill_discount, service_charge, tax, total, taxes, created_by
  )
  values (
    p_org_id, p_location_id, v_location.service_charge_bps, v_location.tax_on_service,
    v_location.tax_inclusive,
    (p_bill ->> 'subtotal')::bigint, (p_bill ->> 'itemDiscount')::bigint,
    (p_bill ->> 'billDiscount')::bigint, (p_bill ->> 'serviceCharge')::bigint,
    (p_bill ->> 'tax')::bigint, (p_bill ->> 'total')::bigint, p_bill -> 'taxes', v_member
  )
  returning id into v_bill_id;

  insert into public.bill_orders (bill_id, order_id, org_id, location_id)
  select v_bill_id, x.id, p_org_id, p_location_id from unnest(v_ids) as x(id);

  insert into public.bill_items (
    org_id, location_id, bill_id, order_id, order_item_id, quantity, item_name, variant_name,
    unit_price, modifiers, tax_bps, gross, discount, bill_discount, net, sort_order
  )
  select p_org_id, p_location_id, v_bill_id, i.order_id, i.id, l.quantity, i.item_name,
         i.variant_name, i.unit_price,
         coalesce((
           select jsonb_agg(jsonb_build_object('name', m.name, 'priceDelta', m.price_delta)
                            order by m.sort_order, m.id)
           from public.order_item_modifiers m where m.order_item_id = i.id), '[]'::jsonb),
         i.tax_bps, l.gross, l.discount, l."billDiscount", l.net, l.position
  from rows from (
         jsonb_to_recordset(p_bill -> 'lines')
           as ("orderItemId" uuid, quantity integer, gross bigint, discount bigint,
               "billDiscount" bigint, net bigint)
       ) with ordinality as l("orderItemId", quantity, gross, discount, "billDiscount", net, position)
  join public.order_items i on i.id = l."orderItemId";

  perform private.broadcast_bill(p_location_id, v_bill_id);
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  return v_bill_id;
end;
$$;

revoke all on function public.create_bill(uuid, uuid, uuid, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.create_bill(uuid, uuid, uuid, jsonb, jsonb) to service_role;

-- Cancels an unpaid bill and unlocks its orders. M3-BE-12 adds the refusal of a paid one.
create function public.cancel_bill(
  p_org_id uuid,
  p_bill_id uuid,
  p_version integer,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bill public.bills;
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  if not private.has_permission(p_org_id, 'pos.use') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  select * into v_bill from public.bills b
  where b.id = p_bill_id and b.org_id = p_org_id for no key update;
  if not found then
    raise exception 'BILL_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not private.has_location_access(p_org_id, v_bill.location_id) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if v_bill.status = 'cancelled' then
    raise exception 'BILL_CANCELLED' using errcode = 'P0001';
  end if;
  if v_bill.version is distinct from p_version then
    raise exception 'STALE' using errcode = 'P0001';
  end if;

  perform private.unlock_orders_for_billing(
    array(select bo.order_id from public.bill_orders bo where bo.bill_id = p_bill_id));

  update public.bills
  set status = 'cancelled', version = version + 1, cancelled_at = now(),
      cancelled_by = private.my_member_id(p_org_id),
      cancel_reason = nullif(btrim(p_reason), '')
  where id = p_bill_id;

  perform private.broadcast_bill(v_bill.location_id, p_bill_id);
end;
$$;

revoke all on function public.cancel_bill(uuid, uuid, integer, text) from public, anon;
grant execute on function public.cancel_bill(uuid, uuid, integer, text) to authenticated;
