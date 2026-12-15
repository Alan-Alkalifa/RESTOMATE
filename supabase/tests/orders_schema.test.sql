-- M3-BE-01: order tables, order numbers, the billing lock and completion after payment.
begin;
select plan(67);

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
create function pg_temp.tbl(n text) returns uuid language sql as $$
  select id from public.tables where label = n;
$$;
-- Orders are named by a fixed id: pg_temp.uuid_of(100 + k).
create function pg_temp.ord(k int) returns uuid language sql as $$
  select pg_temp.uuid_of(100 + k);
$$;
create function pg_temp.new_order(
  k int, l text, t text default null, at timestamptz default '2026-06-01 05:00+00'
) returns void language sql as $$
  insert into public.orders (id, org_id, location_id, channel, table_id, created_at)
  select pg_temp.ord(k), x.org_id, x.id, case when t is null then 'takeaway' else 'dine_in' end,
         pg_temp.tbl(t), at
  from public.locations x where x.name = l;
$$;
create function pg_temp.new_item(k int, o int, sent timestamptz default null) returns void language sql as $$
  insert into public.order_items
    (id, org_id, location_id, order_id, menu_item_id, variant_id, item_name, variant_name, qty,
     unit_price, tax_bps, sent_at)
  select pg_temp.uuid_of(200 + k), x.org_id, x.location_id, x.id, i.id, v.id, i.name, v.name, 2,
         v.price, 1000, sent
  from public.orders x
  join public.menu_items i on i.org_id = x.org_id
  join public.item_variants v on v.item_id = i.id
  where x.id = pg_temp.ord(o);
$$;
create function pg_temp.num(k int) returns text language sql as $$
  select business_date || '#' || order_number from public.orders where id = pg_temp.ord(k);
$$;
create function pg_temp.service(t text) returns text language sql as $$
  select service_status from public.tables where label = t;
$$;

insert into auth.users (id, email)
select pg_temp.uuid_of(n), 'or' || n || '@example.test' from generate_series(1, 4) n;
insert into public.packages (key, name, max_locations, max_staff, max_tables) values ('or_test', 'Orders test', 5, 20, 10);
insert into public.organizations (name, slug) values ('Orders', 'orders-a'), ('Orders B', 'orders-b');
insert into public.subscriptions (org_id, package_id, status)
select o.id, p.id, 'active' from public.organizations o, public.packages p
where o.slug in ('orders-a', 'orders-b') and p.key = 'or_test';
insert into public.locations (org_id, name, timezone) values
  (pg_temp.org('orders-a'), 'Hall', 'Asia/Jakarta'), (pg_temp.org('orders-a'), 'Annex', 'Asia/Jakarta'),
  (pg_temp.org('orders-b'), 'Far', 'Asia/Jakarta');
-- 1 owner, 2 waiter of Annex only, 3 owner of the other organization, 4 waiter of Hall.
insert into public.organization_members (org_id, user_id, role_id)
select pg_temp.org(s), pg_temp.uuid_of(n), r.id
from (values ('orders-a', 1, 'owner'), ('orders-a', 2, 'waiter'), ('orders-b', 3, 'owner'),
             ('orders-a', 4, 'waiter')) u(s, n, k)
join public.roles r on r.org_id = pg_temp.org(u.s) and r.system_key = u.k;
insert into public.location_staff (org_id, member_id, location_id)
select m.org_id, m.id, pg_temp.loc(x.l)
from (values (2, 'Annex'), (4, 'Hall')) x(n, l)
join public.organization_members m on m.user_id = pg_temp.uuid_of(x.n);
insert into public.areas (org_id, location_id, name, sort_order)
select l.org_id, l.id, 'Inside ' || l.name, 0 from public.locations l where l.name in ('Hall', 'Annex', 'Far');
insert into public.tables (org_id, location_id, area_id, label, capacity)
select a.org_id, a.location_id, a.id, t.label, 4
from (values ('Hall', 'T1'), ('Hall', 'T2'), ('Far', 'F1')) t(loc, label)
join public.areas a on a.name = 'Inside ' || t.loc;
insert into public.menu_categories (org_id, name) values (pg_temp.org('orders-a'), 'Food');
insert into public.menu_items (org_id, category_id, name, price, is_published)
select c.org_id, c.id, 'Nasi Goreng', 25000, true from public.menu_categories c where c.org_id = pg_temp.org('orders-a');
insert into public.item_variants (org_id, item_id, name, price)
select i.org_id, i.id, 'Jumbo', 33000 from public.menu_items i where i.org_id = pg_temp.org('orders-a');

-- Numbers: per location, restarting on the location's local date (Jakarta is UTC+7).
select pg_temp.new_order(1, 'Hall', 'T1', '2026-06-01 05:00+00');
select pg_temp.new_order(2, 'Hall', 'T1', '2026-06-01 16:59:59+00');
select pg_temp.new_order(3, 'Hall', null, '2026-06-01 17:00:00+00');
select pg_temp.new_order(4, 'Annex');
select is(pg_temp.num(1), '2026-06-01#1', 'the first order of the day');
select is(pg_temp.num(2), '2026-06-01#2', 'the next one, up to local midnight');
select is(pg_temp.num(3), '2026-06-02#1', 'restarts on the next local day');
select is(pg_temp.num(4), '2026-06-01#1', 'each location counts on its own');
select throws_ok(
  $$insert into public.orders (org_id, location_id, channel, business_date, order_number)
    values (pg_temp.org('orders-a'), pg_temp.loc('Far'), 'takeaway', '2026-06-01', 1)$$,
  'P0001', 'ORDER_INVALID', 'a location of another organization');
select throws_ok(
  $$insert into public.orders (org_id, location_id, channel) values (pg_temp.org('orders-a'), pg_temp.loc('Hall'), 'dine_in')$$,
  '23514', null, 'a dine-in order needs a table');
select throws_ok(
  $$insert into public.orders (org_id, location_id, channel, table_id)
    values (pg_temp.org('orders-a'), pg_temp.loc('Hall'), 'dine_in', pg_temp.tbl('F1'))$$,
  '23503', null, 'not another organization''s table');
select pg_temp.new_order(5, 'Hall');
select is(pg_temp.num(5), '2026-06-01#3', 'refused inserts leave no gap');
select throws_ok($$update public.orders set order_number = 9 where id = pg_temp.ord(1)$$, 'P0001', 'ORDER_FROZEN', 'the number cannot change');

-- Snapshots.
select pg_temp.new_item(1, 1, now());
select pg_temp.new_item(2, 1);
insert into public.order_item_modifiers (org_id, location_id, order_item_id, modifier_id, name, price_delta)
select i.org_id, i.location_id, i.id, gen_random_uuid(), 'Egg', 5000
from public.order_items i where i.id = pg_temp.uuid_of(202);
update public.menu_items set name = 'Renamed', price = 99000 where org_id = pg_temp.org('orders-a');
update public.item_variants set name = 'Huge', price = 88000 where org_id = pg_temp.org('orders-a');
update public.menu_items set archived_at = now() where org_id = pg_temp.org('orders-a');
select is(
  (select item_name || '/' || variant_name || '/' || unit_price from public.order_items where id = pg_temp.uuid_of(201)),
  'Nasi Goreng/Jumbo/33000', 'a menu rename, new price and archive leave the order unchanged');
select throws_ok($$update public.order_items set unit_price = 1 where id = pg_temp.uuid_of(201)$$, 'P0001', 'ORDER_FROZEN', 'a sent line is frozen');
select throws_ok($$update public.order_items set qty = 3 where id = pg_temp.uuid_of(201)$$, 'P0001', 'ORDER_FROZEN', 'so is its quantity');
select lives_ok($$update public.order_items set qty = 3 where id = pg_temp.uuid_of(202)$$, 'an unsent line can change');
select throws_ok(
  $$insert into public.order_item_modifiers (org_id, location_id, order_item_id, modifier_id, name, price_delta)
    select org_id, location_id, id, gen_random_uuid(), 'Egg', 1 from public.order_items where id = pg_temp.uuid_of(201)$$,
  'P0001', 'ORDER_FROZEN', 'no modifier is added to a sent line');

-- Nothing is deleted.
select throws_ok($$delete from public.order_items where id = pg_temp.uuid_of(201)$$, 'P0001', 'ORDER_NO_DELETE', 'a line cannot be deleted');
select throws_ok($$delete from public.order_item_modifiers$$, 'P0001', 'ORDER_NO_DELETE', 'nor a modifier');
select throws_ok($$delete from public.orders where id = pg_temp.ord(1)$$, 'P0001', 'ORDER_NO_DELETE', 'nor an order');

-- Access.
insert into public.order_events (org_id, location_id, order_id, kind)
select org_id, location_id, id, 'created' from public.orders where id = pg_temp.ord(1);
select pg_temp.uid(3);
set local role authenticated;
select is((select count(*)::int from public.orders) + (select count(*)::int from public.order_items)
  + (select count(*)::int from public.order_item_modifiers) + (select count(*)::int from public.order_events),
  0, 'another tenant reads nothing');
reset role;
select pg_temp.uid(2);
set local role authenticated;
select is((select count(*)::int from public.orders), 1, 'a waiter reads only their location''s orders');
select is((select count(*)::int from public.order_items) + (select count(*)::int from public.order_item_modifiers)
  + (select count(*)::int from public.order_events), 0, 'and none of another location''s lines or history');
reset role;
select pg_temp.uid(4);
set local role authenticated;
select is((select count(*)::int from public.order_items), 2, 'the location''s waiter reads the lines');
select is((select service_status from public.tables where label = 'T1'), 'available', 'and the table''s service status');
reset role;
select ok(
  not exists (
    select 1
    from unnest(array['orders', 'order_items', 'order_item_modifiers', 'order_events']) t,
         unnest(array['anon', 'authenticated', 'service_role']) r
    where has_table_privilege(r, 'public.' || t, 'insert, update, delete')
  ), 'no API role can write the order tables');
select ok(
  not exists (
    select 1
    from unnest(array['orders', 'order_items', 'order_item_modifiers', 'order_events']) t
    where has_table_privilege('anon', 'public.' || t, 'select')
  ), 'anon reads nothing');
select ok(not has_column_privilege('authenticated', 'public.tables', 'service_status', 'update'), 'clients cannot set a service status');
select ok(
  not exists (
    select 1
    from unnest(array['private.lock_orders_for_billing(uuid[])', 'private.unlock_orders_for_billing(uuid[])',
                      'private.complete_orders_after_payment(uuid[])']) f,
         unnest(array['anon', 'authenticated', 'service_role']) r
    where has_function_privilege(r, f, 'execute')
  ), 'no API role can execute the billing functions');

-- BUG-028: the line a modifier moves from counts too.
select throws_ok(
  $$update public.order_item_modifiers set order_item_id = pg_temp.uuid_of(201) where order_item_id = pg_temp.uuid_of(202)$$,
  'P0001', 'ORDER_FROZEN', 'no modifier is moved to a sent line');
update public.order_items set sent_at = now() where id = pg_temp.uuid_of(202);
select pg_temp.new_item(6, 1);
select throws_ok(
  $$update public.order_item_modifiers set order_item_id = pg_temp.uuid_of(206) where order_item_id = pg_temp.uuid_of(202)$$,
  'P0001', 'ORDER_FROZEN', 'nor off a sent line');

-- Billing lock. Order 6 shares table T1 with orders 1 and 2.
select pg_temp.new_order(6, 'Hall', 'T2');
select pg_temp.uid(1);
select throws_ok($$select private.lock_orders_for_billing(array[]::uuid[])$$, 'P0001', 'ORDER_NOT_FOUND', 'no ids');
select throws_ok($$select private.lock_orders_for_billing(array[pg_temp.ord(1), pg_temp.ord(99)])$$, 'P0001', 'ORDER_NOT_FOUND', 'an unknown id');
select throws_ok($$select private.lock_orders_for_billing(array[pg_temp.ord(1), pg_temp.ord(4)])$$, 'P0001', 'ORDER_INVALID', 'two locations');
select is((select count(*)::int from public.orders where locked_for_billing), 0, 'a refused lock changes nothing');
select throws_ok(
  $$select private.lock_orders_for_billing(array[pg_temp.ord(1), pg_temp.ord(1)])$$,
  'P0001', 'ORDER_NOT_FOUND', 'a repeated id');
select throws_ok(
  $$select private.unlock_orders_for_billing(array[pg_temp.ord(1), pg_temp.ord(1)])$$,
  'P0001', 'ORDER_NOT_FOUND', 'nor on unlock');
select throws_ok($$select private.unlock_orders_for_billing(array[]::uuid[])$$, 'P0001', 'ORDER_NOT_FOUND', 'unlock needs ids');
select lives_ok($$select private.lock_orders_for_billing(array[pg_temp.ord(1)])$$, 'lock');
select throws_ok(
  $$select private.complete_orders_after_payment(array[pg_temp.ord(1), pg_temp.ord(1)])$$,
  'P0001', 'ORDER_NOT_FOUND', 'nor on completion');
select is((select locked_for_billing::text || '/' || version from public.orders where id = pg_temp.ord(1)), 'true/2', 'locked, and the version moved');
select throws_ok($$select private.lock_orders_for_billing(array[pg_temp.ord(1)])$$, 'P0001', 'ORDER_LOCKED', 'one bill at a time');
select throws_ok($$select pg_temp.new_item(3, 1)$$, 'P0001', 'ORDER_LOCKED', 'a locked order refuses new lines');
select throws_ok(
  $$update public.order_items set voided_at = now(), void_reason = 'x' where id = pg_temp.uuid_of(201)$$,
  'P0001', 'ORDER_LOCKED', 'and line voids');
select throws_ok(
  $$update public.orders set status = 'cancelled', voided_at = now(), void_reason = 'x' where id = pg_temp.ord(1)$$,
  'P0001', 'ORDER_LOCKED', 'and an order void');
select lives_ok($$select private.unlock_orders_for_billing(array[pg_temp.ord(1)])$$, 'unlock');
select lives_ok($$select private.unlock_orders_for_billing(array[pg_temp.ord(1)])$$, 'unlocking twice is harmless');
select lives_ok(
  $$update public.order_items set voided_at = now(), void_reason = 'wrong dish' where id = pg_temp.uuid_of(201)$$,
  'an unlocked order takes the void');
select is(
  (select string_agg(kind, ',' order by kind) from public.order_events where order_id = pg_temp.ord(1) and kind like 'billing%'),
  'billing_locked,billing_unlocked', 'lock and unlock are in the history');

-- Payment. It never skips the kitchen.
create function pg_temp.st(k int) returns text language sql as $$
  select status || case when paid_at is null then '' else '+paid' end from public.orders where id = pg_temp.ord(k);
$$;
create function pg_temp.go(k int, s text) returns void language sql as $$
  update public.orders set status = s where id = pg_temp.ord(k);
$$;
select throws_ok($$select private.complete_orders_after_payment(array[pg_temp.ord(1)])$$, 'P0001', 'ORDER_NOT_LOCKED', 'only a billed order is paid');

-- A takeaway paid at order.
select pg_temp.new_order(7, 'Hall');
select pg_temp.new_item(5, 7);
select private.lock_orders_for_billing(array[pg_temp.ord(7)]);
select lives_ok($$select private.complete_orders_after_payment(array[pg_temp.ord(7)])$$, 'pay');
select is(pg_temp.st(7), 'placed+paid', 'paid before the kitchen: it keeps its state');
select throws_ok(
  $$update public.order_items set sent_at = now(), unit_price = 1 where id = pg_temp.uuid_of(205)$$,
  'P0001', 'ORDER_LOCKED', 'sending a billed line cannot change its price');
select lives_ok($$update public.order_items set sent_at = now() where id = pg_temp.uuid_of(205)$$, 'but it can be sent to the kitchen');
select throws_ok($$select private.unlock_orders_for_billing(array[pg_temp.ord(7)])$$, 'P0001', 'ORDER_PAID', 'a paid order stays locked');
select throws_ok($$update public.orders set paid_at = null where id = pg_temp.ord(7)$$, 'P0001', 'ORDER_FROZEN', 'and stays paid');
select pg_temp.go(7, 'accepted');
select pg_temp.go(7, 'preparing');
select pg_temp.go(7, 'ready');
select is(pg_temp.st(7), 'ready+paid', 'through the kitchen');
select pg_temp.go(7, 'served');
select is(pg_temp.st(7), 'completed+paid', 'served completes it');
select is(
  (select count(*)::int from public.order_events where order_id = pg_temp.ord(7) and from_status = 'served' and to_status = 'completed'),
  1, 'the history records it');

-- Dine-in: orders 1 and 2 share table T1.
select pg_temp.go(1, 'served');
select is(pg_temp.st(1), 'served', 'served but unpaid stays served');
select private.lock_orders_for_billing(array[pg_temp.ord(1)]);
select private.complete_orders_after_payment(array[pg_temp.ord(1)]);
select is(pg_temp.st(1), 'completed+paid', 'paid after serving completes at once');
select is(pg_temp.service('T1'), 'available', 'the table still has an open order');
select private.lock_orders_for_billing(array[pg_temp.ord(2)]);
select private.complete_orders_after_payment(array[pg_temp.ord(2)]);
select is(pg_temp.service('T1'), 'available', 'paid but not served: the table is not done');
select pg_temp.go(2, 'served');
select is(pg_temp.st(2) || '/' || pg_temp.service('T1'), 'completed+paid/needs_cleaning', 'the last one served: needs cleaning');
select is(pg_temp.service('T2'), 'available', 'no other table changes');
update public.tables set service_status = 'available' where label = 'T1';
select private.complete_orders_after_payment(array[pg_temp.ord(2)]);
select is(pg_temp.service('T1'), 'available', 'a repeated call does not dirty a cleaned table');

-- History is append only.
select throws_ok($$update public.order_events set reason = 'edited'$$, 'P0001', 'ORDER_FROZEN', 'history cannot be edited');
select throws_ok($$delete from public.order_events$$, 'P0001', 'ORDER_NO_DELETE', 'or deleted');

-- Every member reference is set, on a locked order, for the organization's deletion below.
update public.orders set waiter_id = (select id from public.organization_members where user_id = pg_temp.uuid_of(4))
where id = pg_temp.ord(6);
select pg_temp.new_item(4, 6, now());
update public.order_items set voided_at = now(), void_reason = 'x',
  voided_by = (select id from public.organization_members where user_id = pg_temp.uuid_of(4))
where id = pg_temp.uuid_of(204);
insert into public.order_events (org_id, location_id, order_id, order_item_id, actor_id, kind)
select org_id, location_id, order_id, id, voided_by, 'item_voided' from public.order_items where id = pg_temp.uuid_of(204);
select private.lock_orders_for_billing(array[pg_temp.ord(6)]);

-- Deleting the organization removes everything.
select lives_ok($$delete from public.organizations where slug = 'orders-a'$$, 'the organization can be deleted');
select is((select count(*)::int from public.orders) + (select count(*)::int from public.order_items)
  + (select count(*)::int from public.order_events), 0, 'with its orders');

select * from finish();
rollback;
