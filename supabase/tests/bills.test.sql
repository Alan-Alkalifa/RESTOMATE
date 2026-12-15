-- M3-BE-09: bills. Creating one locks its orders, cancelling unlocks them, and nothing is written
-- for another tenant's order, a caller without the right, or a bill that no longer matches.
begin;
select plan(41);

create function pg_temp.uuid_of(n int) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.uid(n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.uuid_of(n), 'role', 'authenticated')::text, true);
$$;
create function pg_temp.org(s text) returns uuid language sql as $$
  select id from public.organizations where slug = s;
$$;
create function pg_temp.loc(n text) returns uuid language sql as $$
  select id from public.locations where name = n;
$$;
-- Orders are named by a fixed id: pg_temp.ord(k). Order k gets one sent line, 200 + k:
-- 2 x 25000, with a modifier of 5000 on order 1. Gross: 60000 for order 1, else 50000.
create function pg_temp.ord(k int) returns uuid language sql as $$
  select pg_temp.uuid_of(100 + k);
$$;
create function pg_temp.new_order(k int, l text, sent timestamptz default now()) returns void
language plpgsql as $$
begin
  insert into public.orders (id, org_id, location_id, channel)
  select pg_temp.ord(k), x.org_id, x.id, 'takeaway' from public.locations x where x.name = l;
  insert into public.order_items
    (id, org_id, location_id, order_id, menu_item_id, item_name, qty, unit_price, tax_bps)
  select pg_temp.uuid_of(200 + k), o.org_id, o.location_id, o.id, gen_random_uuid(), 'Nasi Goreng',
         2, 25000, 1000
  from public.orders o where o.id = pg_temp.ord(k);
  if k = 1 then
    insert into public.order_item_modifiers
      (org_id, location_id, order_item_id, modifier_id, name, price_delta)
    select i.org_id, i.location_id, i.id, gen_random_uuid(), 'Telur', 5000
    from public.order_items i where i.id = pg_temp.uuid_of(200 + k);
  end if;
  update public.order_items set sent_at = sent where order_id = pg_temp.ord(k);
end $$;
-- The lib/money result for these orders, without discounts, service 5% and tax 10% on both.
create function pg_temp.bill(variadic k int[]) returns jsonb language sql as $$
  with lines as (
    select i.id, i.qty,
           i.qty * (i.unit_price + coalesce((select sum(m.price_delta)
             from public.order_item_modifiers m where m.order_item_id = i.id), 0)) as gross
    from unnest(k) with ordinality as x(k, n)
    join public.order_items i on i.order_id = pg_temp.ord(x.k) and i.voided_at is null
  ),
  t as (select coalesce(sum(gross), 0) as subtotal from lines)
  select jsonb_build_object(
    'serviceChargeBps', 500, 'taxOnService', true, 'taxInclusive', false,
    'subtotal', t.subtotal, 'itemDiscount', 0, 'billDiscount', 0,
    'serviceCharge', (t.subtotal / 20)::bigint, 'tax', (t.subtotal * 105 / 1000)::bigint,
    'total', (t.subtotal * 1155 / 1000)::bigint,
    'taxes', jsonb_build_array(jsonb_build_object('taxBps', 1000)),
    'lines', (select jsonb_agg(jsonb_build_object('orderItemId', id, 'quantity', qty,
      'gross', gross, 'discount', 0, 'billDiscount', 0, 'net', gross)) from lines))
  from t;
$$;
create function pg_temp.refs(variadic k int[]) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('id', o.id, 'version', o.version))
  from unnest(k) as x(k) join public.orders o on o.id = pg_temp.ord(x.k);
$$;
create function pg_temp.create_bill(u int, orders jsonb, bill jsonb, l text default 'Hall')
returns uuid language sql as $$
  select public.create_bill(pg_temp.uuid_of(u), pg_temp.org('bills-a'), pg_temp.loc(l), orders, bill);
$$;
create function pg_temp.locked(k int) returns boolean language sql as $$
  select locked_for_billing from public.orders where id = pg_temp.ord(k);
$$;
create function pg_temp.the_bill() returns uuid language sql as $$
  select bill_id from public.bill_orders where order_id = pg_temp.ord(1) limit 1;
$$;

insert into auth.users (id, email)
select pg_temp.uuid_of(n), 'bl' || n || '@example.test' from generate_series(1, 4) n;
insert into public.packages (key, name, max_locations, max_staff, max_tables)
values ('bl_test', 'Bills test', 5, 20, 10);
insert into public.organizations (name, slug) values ('Bills', 'bills-a'), ('Bills B', 'bills-b');
insert into public.subscriptions (org_id, package_id, status)
select o.id, p.id, 'active' from public.organizations o, public.packages p
where o.slug in ('bills-a', 'bills-b') and p.key = 'bl_test';
insert into public.locations (org_id, name, timezone, service_charge_bps, tax_bps, tax_on_service)
select pg_temp.org(s), n, 'Asia/Jakarta', 500, 1000, true
from (values ('bills-a', 'Hall'), ('bills-a', 'Annex'), ('bills-b', 'Far')) v(s, n);
-- 1 owner, 2 cashier of Annex only, 3 owner of the other organization, 4 kitchen of Hall.
insert into public.organization_members (org_id, user_id, role_id)
select pg_temp.org(u.s), pg_temp.uuid_of(u.n), r.id
from (values ('bills-a', 1, 'owner'), ('bills-a', 2, 'cashier'), ('bills-b', 3, 'owner'),
             ('bills-a', 4, 'kitchen')) u(s, n, k)
join public.roles r on r.org_id = pg_temp.org(u.s) and r.system_key = u.k;
insert into public.location_staff (org_id, member_id, location_id)
select m.org_id, m.id, pg_temp.loc(x.l)
from (values (2, 'Annex'), (4, 'Hall')) x(n, l)
join public.organization_members m on m.user_id = pg_temp.uuid_of(x.n);

select pg_temp.new_order(1, 'Hall');
select pg_temp.new_order(2, 'Hall');
select pg_temp.new_order(3, 'Annex');
select pg_temp.new_order(4, 'Far');
select pg_temp.new_order(5, 'Hall', null);
select pg_temp.new_order(6, 'Hall');
update public.order_items set voided_at = now(), void_reason = 'gone'
where order_id = pg_temp.ord(6);

-- Grants ---------------------------------------------------------------------------------------
select ok(not has_function_privilege('authenticated',
  'public.create_bill(uuid,uuid,uuid,jsonb,jsonb)', 'execute'), 'a member cannot call create_bill');
select ok(not has_function_privilege('anon',
  'public.create_bill(uuid,uuid,uuid,jsonb,jsonb)', 'execute'), 'anon cannot call create_bill');
select ok(not has_function_privilege('anon',
  'public.cancel_bill(uuid,uuid,integer,text)', 'execute'), 'anon cannot call cancel_bill');
select ok(not has_table_privilege('authenticated', 'public.bills', 'insert, update, delete'),
  'a member cannot write bills');

-- Refusals: nothing is written ------------------------------------------------------------------
select throws_ok($$select pg_temp.create_bill(1, pg_temp.refs(4), pg_temp.bill(4))$$,
  'P0001', 'ORDER_NOT_FOUND', 'another organization''s order is refused');
select throws_ok($$select pg_temp.create_bill(1, pg_temp.refs(3), pg_temp.bill(3))$$,
  'P0001', 'ORDER_NOT_FOUND', 'another location''s order is refused');
select throws_ok($$select pg_temp.create_bill(3, pg_temp.refs(1), pg_temp.bill(1))$$,
  '42501', 'FORBIDDEN', 'a user of another organization is refused');
select throws_ok($$select pg_temp.create_bill(2, pg_temp.refs(1), pg_temp.bill(1))$$,
  '42501', 'FORBIDDEN', 'a cashier without access to the location is refused');
select throws_ok($$select pg_temp.create_bill(4, pg_temp.refs(1), pg_temp.bill(1))$$,
  '42501', 'FORBIDDEN', 'a role without pos.use is refused');
select throws_ok($$select pg_temp.create_bill(1,
  jsonb_build_array(jsonb_build_object('id', pg_temp.ord(1), 'version', 9)), pg_temp.bill(1))$$,
  'P0001', 'STALE', 'an old order version is refused');
select throws_ok($$select pg_temp.create_bill(1, pg_temp.refs(1, 2), pg_temp.bill(1))$$,
  'P0001', 'STALE', 'a bill that misses a line is refused');
select throws_ok($$select pg_temp.create_bill(1, pg_temp.refs(1),
  jsonb_set(pg_temp.bill(1), '{lines,0,gross}', '50000'))$$,
  'P0001', 'STALE', 'a line with another price is refused');
select throws_ok($$select pg_temp.create_bill(1, pg_temp.refs(1),
  jsonb_set(pg_temp.bill(1), '{serviceChargeBps}', '0'))$$,
  'P0001', 'STALE', 'other tax settings than the location''s are refused');
select throws_ok($$select pg_temp.create_bill(1, pg_temp.refs(1),
  jsonb_set(pg_temp.bill(1), '{total}', '1'))$$,
  '23514', null, 'a total that does not add up is refused');
select throws_ok($$select pg_temp.create_bill(1, pg_temp.refs(6), pg_temp.bill(6))$$,
  'P0001', 'ORDER_EMPTY', 'an order with every line voided is refused');
select is((select count(*) from public.bills), 0::bigint, 'no refusal wrote a bill');
select ok(not pg_temp.locked(1), 'no refusal left an order locked');

-- Create ----------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '', true);
create temp table args as select pg_temp.uuid_of(1) as actor, pg_temp.org('bills-a') as org,
  pg_temp.loc('Hall') as loc, pg_temp.refs(1, 2) as orders, pg_temp.bill(1, 2) as bill;
grant select on args to service_role;
set local role service_role;
select lives_ok($$select public.create_bill(actor, org, loc, orders, bill) from args$$,
  'service_role creates a bill');
reset role;
select is(current_setting('request.jwt.claims', true), '', 'the caller''s claims are restored');
select ok(pg_temp.locked(1) and pg_temp.locked(2), 'creating locks the orders');
select results_eq(
  $$select status, subtotal, service_charge, tax, total from public.bills$$,
  $$values ('open', 110000::bigint, 5500::bigint, 11550::bigint, 127050::bigint)$$,
  'the bill holds the amounts');
select results_eq(
  $$select quantity, gross, modifiers from public.bill_items order by sort_order$$,
  $$values (2, 60000::bigint, '[{"name": "Telur", "priceDelta": 5000}]'::jsonb),
           (2, 50000::bigint, '[]'::jsonb)$$,
  'the lines copy the order lines and modifiers');
select is((select m.user_id from public.bills b join public.organization_members m
  on m.id = b.created_by), pg_temp.uuid_of(1), 'the bill records who made it');
select is((select count(*) from public.order_events e join public.organization_members m
  on m.id = e.actor_id where e.kind = 'billing_locked' and m.user_id = pg_temp.uuid_of(1)),
  2::bigint, 'the order history records who locked');
select is((select count(*) from realtime.messages
  where topic = 'location:' || pg_temp.loc('Hall') || ':service'
    and payload ->> 'kind' = 'bill' and payload ->> 'id' = pg_temp.the_bill()::text),
  1::bigint, 'the change is broadcast on the service topic');
select throws_ok($$select pg_temp.create_bill(1, pg_temp.refs(1), pg_temp.bill(1))$$,
  'P0001', 'ORDER_LOCKED', 'an order goes on one bill only');

-- Read ------------------------------------------------------------------------------------------
select pg_temp.uid(1);
set local role authenticated;
select is((select count(*) from public.bill_items), 2::bigint, 'the owner reads the bill');
reset role;
select pg_temp.uid(2);
set local role authenticated;
select is((select count(*) from public.bills) + (select count(*) from public.bill_items)
  + (select count(*) from public.bill_orders), 0::bigint,
  'a cashier of another location reads nothing');
reset role;
select pg_temp.uid(3);
set local role authenticated;
select is((select count(*) from public.bills), 0::bigint, 'another organization reads nothing');

-- Cancel ----------------------------------------------------------------------------------------
reset role;
create temp table ids as select pg_temp.org('bills-a') as org, pg_temp.the_bill() as bill;
grant select on ids to authenticated;
set local role authenticated;
select throws_ok($$select public.cancel_bill((select org from ids), (select bill from ids), 1)$$,
  '42501', 'FORBIDDEN', 'another organization cannot cancel');
reset role;
select pg_temp.uid(2);
set local role authenticated;
select throws_ok($$select public.cancel_bill((select org from ids), (select bill from ids), 1)$$,
  '42501', 'FORBIDDEN', 'a cashier of another location cannot cancel');
reset role;
select pg_temp.uid(1);
set local role authenticated;
select throws_ok($$select public.cancel_bill((select org from ids), gen_random_uuid(), 1)$$,
  'P0001', 'BILL_NOT_FOUND', 'an unknown bill');
select throws_ok($$select public.cancel_bill((select org from ids), (select bill from ids), 2)$$,
  'P0001', 'STALE', 'an old bill version is refused');
select lives_ok(
  $$select public.cancel_bill((select org from ids), (select bill from ids), 1, ' wrong table ')$$,
  'the owner cancels');
select throws_ok($$select public.cancel_bill((select org from ids), (select bill from ids), 2)$$,
  'P0001', 'BILL_CANCELLED', 'a bill is cancelled once');
reset role;
select ok(not pg_temp.locked(1) and not pg_temp.locked(2), 'cancelling unlocks the orders');
select results_eq(
  $$select status, version, cancel_reason, cancelled_by is not null from public.bills$$,
  $$values ('cancelled', 2, 'wrong table', true)$$, 'the bill records the cancel');
select set_config('request.jwt.claims', '', true);
select lives_ok($$select pg_temp.create_bill(1, pg_temp.refs(1), pg_temp.bill(1))$$,
  'the order can be billed again');

select lives_ok($$select pg_temp.create_bill(1, pg_temp.refs(5), pg_temp.bill(5))$$,
  'an order can be billed before it goes to the kitchen');
select lives_ok($$update public.order_items set sent_at = now() where order_id = pg_temp.ord(5)$$,
  'and its lines can still be sent');

-- Deleting the organization takes its bills with it.
select lives_ok($$delete from public.organizations where slug = 'bills-a'$$,
  'an organization with bills can be deleted');

select * from finish();
rollback;
