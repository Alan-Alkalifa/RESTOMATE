-- M3-QA-00: early check of the order schema (M3-BE-01), beside orders_schema.test.sql: snapshots,
-- void markers, no deletes, order numbers in several timezones and the billing lock.
begin;
select plan(48);

create function pg_temp.id(n int) returns uuid language sql as $$
  select ('00000000-0000-4000-9000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.org() returns uuid language sql as $$
  select id from public.organizations where slug = 'qa-orders';
$$;
create function pg_temp.loc(n text) returns uuid language sql as $$
  select id from public.locations where name = n;
$$;
create function pg_temp.member(n int) returns uuid language sql as $$
  select id from public.organization_members where user_id = pg_temp.id(n);
$$;
create function pg_temp.new_order(k int, l text, at timestamptz default null) returns void
language sql as $$
  insert into public.orders (id, org_id, location_id, channel, created_at)
  values (pg_temp.id(100 + k), pg_temp.org(), pg_temp.loc(l), 'takeaway', coalesce(at, now()));
$$;
create function pg_temp.num(k int) returns text language sql as $$
  select business_date || '#' || order_number from public.orders where id = pg_temp.id(100 + k);
$$;
create function pg_temp.new_line(k int, o int, sent timestamptz default null) returns void
language sql as $$
  insert into public.order_items (id, org_id, location_id, order_id, menu_item_id, variant_id,
    item_name, variant_name, qty, unit_price, tax_bps, station_id, sent_at)
  select pg_temp.id(200 + k), x.org_id, x.location_id, x.id, i.id, v.id, i.name, v.name, 1,
    v.price, coalesce(i.tax_bps, l.tax_bps),
    (select s.id from public.kitchen_stations s where s.location_id = x.location_id limit 1), sent
  from public.orders x
  join public.locations l on l.id = x.location_id
  join public.menu_items i on i.org_id = x.org_id
  join public.item_variants v on v.item_id = i.id
  where x.id = pg_temp.id(100 + o);
$$;
create function pg_temp.new_modifier(k int, line int) returns void language sql as $$
  insert into public.order_item_modifiers
    (id, org_id, location_id, order_item_id, modifier_id, name, price_delta)
  select pg_temp.id(300 + k), i.org_id, i.location_id, i.id, m.id, m.name, m.price_delta
  from public.order_items i join public.modifiers m on m.org_id = i.org_id
  where i.id = pg_temp.id(200 + line);
$$;
-- Everything the order holds: lines and modifiers, as text.
create function pg_temp.snapshot(o int) returns text language sql as $$
  select string_agg(concat_ws('/', i.item_name, i.variant_name, i.qty, i.unit_price, i.tax_bps,
    i.station_id, m.name, m.price_delta), ';' order by i.id, m.id)
  from public.order_items i left join public.order_item_modifiers m on m.order_item_id = i.id
  where i.order_id = pg_temp.id(100 + o);
$$;

insert into auth.users (id, email)
select pg_temp.id(n), 'qaorder' || n || '@example.test' from generate_series(1, 2) n;
insert into public.packages (key, name, max_locations, max_staff, max_tables)
values ('qa_orders', 'QA orders', 6, 20, 10);
insert into public.organizations (name, slug) values ('QA Orders', 'qa-orders');
insert into public.subscriptions (org_id, package_id, status)
select pg_temp.org(), id, 'active' from public.packages where key = 'qa_orders';
insert into public.locations (org_id, name, timezone, tax_bps)
select pg_temp.org(), n, z, 1000 from (values
  ('Jakarta', 'Asia/Jakarta'), ('Jayapura', 'Asia/Jayapura'), ('New York', 'America/New_York')) t(n, z);
insert into public.organization_members (org_id, user_id, role_id)
select pg_temp.org(), pg_temp.id(n), r.id from (values (1, 'owner'), (2, 'waiter')) u(n, k)
join public.roles r on r.org_id = pg_temp.org() and r.system_key = u.k;
insert into public.menu_categories (org_id, name) values (pg_temp.org(), 'Food');
insert into public.menu_items (org_id, category_id, name, price, is_published)
select org_id, id, 'Soto', 20000, true from public.menu_categories where org_id = pg_temp.org();
insert into public.item_variants (org_id, item_id, name, price)
select org_id, id, 'Large', 26000 from public.menu_items where org_id = pg_temp.org();
insert into public.modifier_groups (org_id, name) values (pg_temp.org(), 'Extras');
insert into public.modifiers (org_id, group_id, name, price_delta)
select org_id, id, 'Egg', 5000 from public.modifier_groups where org_id = pg_temp.org();
insert into public.kitchen_stations (org_id, location_id, name, sort_order, is_default)
values (pg_temp.org(), pg_temp.loc('Jakarta'), 'Wok', 0, true);

-- ---------------------------------------------------------------------------------------------
-- Order numbers. 2026-03-08 is also the night New York moves its clocks forward.
-- ---------------------------------------------------------------------------------------------
-- 15:30 UTC: Jakarta 22:30, Jayapura 00:30 the next day.
select pg_temp.new_order(1, 'Jakarta', '2026-06-01 15:30+00');
select pg_temp.new_order(2, 'Jayapura', '2026-06-01 15:30+00');
select is(pg_temp.num(1), '2026-06-01#1', 'Jakarta is still on the 1st');
select is(pg_temp.num(2), '2026-06-02#1', 'Jayapura is already on the 2nd at the same moment');
select pg_temp.new_order(3, 'Jayapura', '2026-06-01 14:59:59+00');
select pg_temp.new_order(4, 'Jayapura', '2026-06-01 15:00+00');
select is(pg_temp.num(3), '2026-06-01#1', 'a second before Jayapura midnight is the old day');
select is(pg_temp.num(4), '2026-06-02#2', 'midnight itself is the new day');
select pg_temp.new_order(5, 'New York', '2026-03-08 04:59:59+00');
select pg_temp.new_order(6, 'New York', '2026-03-08 05:00+00');
select pg_temp.new_order(7, 'New York', '2026-03-09 03:59:59+00');
select pg_temp.new_order(8, 'New York', '2026-03-09 04:00+00');
select is(pg_temp.num(5) || ' ' || pg_temp.num(6), '2026-03-07#1 2026-03-08#1', 'restarts at local midnight before the clock change');
select is(pg_temp.num(7) || ' ' || pg_temp.num(8), '2026-03-08#2 2026-03-09#1', 'and an hour earlier in UTC after it');
select pg_temp.new_order(9, 'Jakarta');
select is(
  (select business_date from public.orders where id = pg_temp.id(109)),
  (now() at time zone 'Asia/Jakarta')::date, 'an order without a given time gets the local date of now');

-- ---------------------------------------------------------------------------------------------
-- Snapshots: change everything the lines were copied from.
-- ---------------------------------------------------------------------------------------------
select pg_temp.new_order(10, 'Jakarta');
select pg_temp.new_line(1, 10);
select pg_temp.new_modifier(1, 1);
update public.order_items set sent_at = now() where id = pg_temp.id(201);
select pg_temp.new_line(2, 10);
select pg_temp.new_modifier(2, 2);
select set_config('qa.before', pg_temp.snapshot(10), true);
update public.menu_items set name = 'Soto B', price = 1, tax_bps = 500, archived_at = now() where org_id = pg_temp.org();
update public.menu_categories set name = 'Old food' where org_id = pg_temp.org();
update public.modifiers set name = 'Duck egg', price_delta = 9000 where org_id = pg_temp.org();
update public.locations set tax_bps = 1100, name = 'Jakarta' where id = pg_temp.loc('Jakarta');
update public.kitchen_stations set name = 'Grill' where org_id = pg_temp.org();
select lives_ok($$delete from public.item_variants where org_id = pg_temp.org()$$, 'an ordered variant can still be removed from the menu');
select lives_ok($$delete from public.modifiers where org_id = pg_temp.org()$$, 'so can an ordered modifier');
select is(pg_temp.snapshot(10), current_setting('qa.before'), 'the order keeps its names, prices, tax rate, station and modifiers');

-- ---------------------------------------------------------------------------------------------
-- Voids: all three markers or none.
-- ---------------------------------------------------------------------------------------------
select throws_ok($$update public.order_items set voided_at = now() where id = pg_temp.id(201)$$, '23514', null, 'a line void needs a reason');
select throws_ok($$update public.order_items set voided_at = now(), void_reason = '   ' where id = pg_temp.id(201)$$, '23514', null, 'a blank reason is none');
select throws_ok($$update public.order_items set void_reason = 'x' where id = pg_temp.id(201)$$, '23514', null, 'a reason without a void is refused');
select throws_ok($$update public.orders set voided_at = now(), void_reason = 'x' where id = pg_temp.id(110)$$, '23514', null, 'a voided order is a cancelled one');
select lives_ok(
  $$update public.order_items set voided_at = now(), void_reason = 'spilled', voided_by = pg_temp.member(2)
    where id = pg_temp.id(201)$$, 'a sent line can be voided');
select lives_ok(
  $$update public.orders set status = 'cancelled', voided_at = now(), void_reason = 'left', voided_by = pg_temp.member(2),
    waiter_id = pg_temp.member(2) where id = pg_temp.id(110)$$, 'and its order');
select is(pg_temp.snapshot(10), current_setting('qa.before'), 'voiding changes no amount or name');
insert into public.order_events (org_id, location_id, order_id, order_item_id, actor_id, kind, reason)
values (pg_temp.org(), pg_temp.loc('Jakarta'), pg_temp.id(110), pg_temp.id(201), pg_temp.member(2), 'item_voided', 'spilled');

-- Whoever voided stays on record: a member can't be deleted while the organization exists.
select throws_ok($$delete from auth.users where id = pg_temp.id(2)$$, 'P0001', 'MEMBER_DELETE', 'the account of a member who voided cannot be deleted');
select is(
  (select voided_by from public.order_items where id = pg_temp.id(201)), pg_temp.member(2), 'so the void keeps its name');

-- ---------------------------------------------------------------------------------------------
-- A sent line and a billed order keep their modifiers.
-- ---------------------------------------------------------------------------------------------
insert into public.modifiers (org_id, group_id, name, price_delta)
select org_id, id, 'Rice', 4000 from public.modifier_groups where org_id = pg_temp.org();
select pg_temp.new_order(11, 'Jakarta');
insert into public.item_variants (org_id, item_id, name, price)
select org_id, id, 'Small', 15000 from public.menu_items where org_id = pg_temp.org();
select pg_temp.new_line(3, 11);
select pg_temp.new_modifier(3, 3);
update public.order_items set sent_at = now() where id = pg_temp.id(203);
select pg_temp.new_line(4, 11);
select pg_temp.new_order(12, 'Jakarta');
select pg_temp.new_line(5, 12);
select pg_temp.new_modifier(5, 5);
select throws_ok($$update public.order_item_modifiers set price_delta = 0 where id = pg_temp.id(303)$$, 'P0001', 'ORDER_FROZEN', 'a sent line''s modifier cannot be repriced');
select todo('BUG-028: the guard checks only the line a modifier moves to', 2);
select throws_ok($$update public.order_item_modifiers set order_item_id = pg_temp.id(204) where id = pg_temp.id(303)$$, 'P0001', 'ORDER_FROZEN', 'nor moved off the sent line');
select private.lock_orders_for_billing(array[pg_temp.id(112)]);
select throws_ok($$update public.order_item_modifiers set order_item_id = pg_temp.id(204) where id = pg_temp.id(305)$$, 'P0001', 'ORDER_LOCKED', 'nor off a billed order');

-- ---------------------------------------------------------------------------------------------
-- Billing lock.
-- ---------------------------------------------------------------------------------------------
select throws_ok($$select pg_temp.new_modifier(6, 5)$$, 'P0001', 'ORDER_LOCKED', 'a billed order takes no modifier');
select throws_ok($$update public.order_items set qty = 2 where id = pg_temp.id(205)$$, 'P0001', 'ORDER_LOCKED', 'not even an unsent line changes');
select throws_ok($$update public.orders set status = 'cancelled' where id = pg_temp.id(112)$$, 'P0001', 'ORDER_LOCKED', 'it cannot be cancelled either');
select lives_ok($$update public.orders set status = 'preparing' where id = pg_temp.id(112)$$, 'the kitchen still moves it on');
select throws_ok($$select private.lock_orders_for_billing(array[pg_temp.id(110)])$$, 'P0001', 'ORDER_CANCELLED', 'a cancelled order is not billed');
select throws_ok($$select private.lock_orders_for_billing(array[pg_temp.id(111), null])$$, 'P0001', 'ORDER_NOT_FOUND', 'a null id is refused');
select todo('BUG-029: a repeated id is accepted', 1);
select throws_ok($$select private.lock_orders_for_billing(array[pg_temp.id(111), pg_temp.id(111)])$$, 'P0001', 'ORDER_NOT_FOUND', 'a repeated id is refused, as the contract says');

-- A billed line can be sent to the kitchen (sent_at and station only), and nothing else.
insert into public.kitchen_stations (org_id, location_id, name, sort_order)
values (pg_temp.org(), pg_temp.loc('Jakarta'), 'Bar', 1);
create function pg_temp.bar() returns uuid language sql as $$
  select id from public.kitchen_stations where name = 'Bar';
$$;
select throws_ok($$update public.order_items set station_id = pg_temp.bar() where id = pg_temp.id(205)$$, 'P0001', 'ORDER_LOCKED', 'the station alone cannot change');
select throws_ok($$update public.order_items set sent_at = now(), qty = 2 where id = pg_temp.id(205)$$, 'P0001', 'ORDER_LOCKED', 'sending cannot change the quantity');
select throws_ok($$update public.order_items set sent_at = now(), note = 'x' where id = pg_temp.id(205)$$, 'P0001', 'ORDER_LOCKED', 'or the note');
select throws_ok($$update public.order_items set sent_at = now(), voided_at = now(), void_reason = 'x' where id = pg_temp.id(205)$$, 'P0001', 'ORDER_LOCKED', 'or void the line');
select lives_ok($$update public.order_items set sent_at = now(), station_id = pg_temp.bar() where id = pg_temp.id(205)$$, 'the billed line is sent');
select throws_ok($$update public.order_items set sent_at = null where id = pg_temp.id(205)$$, 'P0001', 'ORDER_LOCKED', 'and cannot be unsent');
select throws_ok($$update public.order_items set sent_at = now() + interval '1 minute' where id = pg_temp.id(205)$$, 'P0001', 'ORDER_LOCKED', 'or sent again');

-- ---------------------------------------------------------------------------------------------
-- Payment never skips the kitchen.
-- ---------------------------------------------------------------------------------------------
insert into public.areas (org_id, location_id, name, sort_order) values (pg_temp.org(), pg_temp.loc('Jakarta'), 'Hall', 0);
insert into public.tables (org_id, location_id, area_id, label, capacity)
select a.org_id, a.location_id, a.id, t, 4 from public.areas a, unnest(array['Q1', 'Q2', 'Q3']) t where a.org_id = pg_temp.org();
create function pg_temp.seat(k int, t text) returns void language sql as $$
  insert into public.orders (id, org_id, location_id, channel, table_id)
  select pg_temp.id(100 + k), org_id, location_id, 'dine_in', id from public.tables where label = t and org_id = pg_temp.org();
$$;
create function pg_temp.st(k int) returns text language sql as $$
  select status || case when paid_at is null then '' else '+paid' end from public.orders where id = pg_temp.id(100 + k);
$$;
create function pg_temp.go(k int, s text) returns void language sql as $$
  update public.orders set status = s where id = pg_temp.id(100 + k);
$$;
create function pg_temp.pay(variadic k int[]) returns void language sql as $$
  select private.lock_orders_for_billing(array(select pg_temp.id(100 + x) from unnest(k) x));
  select private.complete_orders_after_payment(array(select pg_temp.id(100 + x) from unnest(k) x));
$$;
create function pg_temp.service(t text) returns text language sql as $$
  select service_status from public.tables where label = t and org_id = pg_temp.org();
$$;

select private.complete_orders_after_payment(array[pg_temp.id(112)]);
select is(pg_temp.st(12), 'preparing+paid', 'a takeaway paid before it is ready keeps its state');
select throws_ok($$select private.unlock_orders_for_billing(array[pg_temp.id(112)])$$, 'P0001', 'ORDER_PAID', 'a paid order stays locked');
select throws_ok($$select pg_temp.go(12, 'cancelled')$$, 'P0001', 'ORDER_LOCKED', 'and cannot be cancelled');
select pg_temp.go(12, 'served');
select is(pg_temp.st(12), 'completed+paid', 'serving it completes it');

select pg_temp.seat(20, 'Q1');
select pg_temp.seat(21, 'Q1');
select pg_temp.go(20, 'served');
select is(pg_temp.st(20) || ' ' || pg_temp.service('Q1'), 'served available', 'served but unpaid is not completed');
select pg_temp.pay(20);
select is(pg_temp.st(20) || ' ' || pg_temp.service('Q1'), 'completed+paid available', 'paid after serving completes; the other order holds the table');
select pg_temp.go(21, 'preparing');
select pg_temp.pay(21);
select is(pg_temp.st(21) || ' ' || pg_temp.service('Q1'), 'preparing+paid available', 'paid but not served holds it too');
select pg_temp.go(21, 'served');
select is(pg_temp.st(21) || ' ' || pg_temp.service('Q1'), 'completed+paid needs_cleaning', 'the last one served: needs cleaning');
update public.tables set service_status = 'available' where label = 'Q1';
select set_config('qa.paid_at', (select paid_at::text || '/' || version from public.orders where id = pg_temp.id(121)), true);
select private.complete_orders_after_payment(array[pg_temp.id(121)]);
select is(
  pg_temp.service('Q1') || ' ' || (select paid_at::text || '/' || version from public.orders where id = pg_temp.id(121)),
  'available ' || current_setting('qa.paid_at'), 'a repeated payment call changes nothing');

select pg_temp.seat(22, 'Q2');
select pg_temp.seat(23, 'Q2');
select pg_temp.go(22, 'served');
select pg_temp.go(23, 'served');
select pg_temp.pay(22, 23);
select is(pg_temp.service('Q2'), 'needs_cleaning', 'two served orders on one bill: needs cleaning');
select pg_temp.seat(24, 'Q3');
select pg_temp.seat(25, 'Q3');
select pg_temp.go(24, 'cancelled');
select pg_temp.go(25, 'served');
select pg_temp.pay(25);
select is(pg_temp.service('Q3'), 'needs_cleaning', 'a cancelled order does not hold the table');

-- Deleting the organization, with a station, modifiers and paid orders in place.
select lives_ok($$delete from public.organizations where id = pg_temp.org()$$, 'the organization can be deleted');

select * from finish();
rollback;
