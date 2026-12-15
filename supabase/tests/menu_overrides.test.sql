-- M2-BE-07: location menu overrides. Override price wins and clearing it inherits, sold out resets
-- at the location's local midnight, pos.use toggles sold out only, cross-org refused.
begin;
select plan(72);

-- Fixture. Org A: Jakarta location (L1), Honolulu location (L2). Org B: one location (LB).
-- Users: 1 owner A, 2 cashier A at L1 (pos.use, no menu.manage), 3 cashier A with no location,
-- 4 owner B, 5 kitchen A (neither permission), 6 manager A, 7 custom role A with menu.manage only,
-- who works at L1 only (BUG-016).
insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ovr' || n || '@example.test'
from generate_series(1, 7) n;

insert into public.organizations (id, name, slug) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'A', 'ovr-a'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'B', 'ovr-b');
insert into public.packages (key, name, max_locations) values ('test_ovr', 'Overrides (test)', 5);
insert into public.subscriptions (org_id, package_id, status)
select o.id, p.id, 'active' from public.organizations o, public.packages p
where o.slug in ('ovr-a', 'ovr-b') and p.key = 'test_ovr';

insert into public.organization_members (org_id, user_id, role_id)
select r.org_id, ('00000000-0000-0000-0000-0000000000' || lpad(v.n::text, 2, '0'))::uuid, r.id
from (values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'::uuid, 1, 'owner'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'::uuid, 2, 'cashier'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'::uuid, 3, 'cashier'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'::uuid, 4, 'owner'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'::uuid, 5, 'kitchen')
) v(org_id, n, key)
join public.roles r on r.org_id = v.org_id and r.system_key = v.key;

insert into public.locations (id, org_id, name, timezone) values
  ('1a000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Jakarta', 'Asia/Jakarta'),
  ('1a000000-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Honolulu', 'Pacific/Honolulu'),
  ('1b000000-0000-0000-0000-000000000001', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'B place', 'Asia/Jakarta');

insert into public.location_staff (member_id, location_id, org_id)
select m.id, '1a000000-0000-0000-0000-000000000001', m.org_id
from public.organization_members m where m.user_id = '00000000-0000-0000-0000-000000000002';

insert into public.menu_categories (id, org_id, name) values
  ('c1000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Mains'),
  ('c2000000-0000-0000-0000-000000000001', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'B mains');
insert into public.menu_items (id, org_id, category_id, name, price, is_published) values
  ('11000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1000000-0000-0000-0000-000000000001', 'Nasi Goreng', 25000, true),
  ('11000000-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1000000-0000-0000-0000-000000000001', 'Draft dish', 9000, false),
  ('12000000-0000-0000-0000-000000000001', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'c2000000-0000-0000-0000-000000000001', 'B dish', 10000, true);
insert into public.item_variants (id, org_id, item_id, name, price, is_default) values
  ('a1000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11000000-0000-0000-0000-000000000001', 'Regular', 25000, true),
  ('a1000000-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11000000-0000-0000-0000-000000000001', 'Large', 32000, false),
  ('b1000000-0000-0000-0000-000000000001', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '12000000-0000-0000-0000-000000000001', 'B var', 12000, true);

create function pg_temp.act_as(p_user int) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-0000000000' || lpad(p_user::text, 2, '0'), 'role', 'authenticated')::text,
    true);
$$;
grant execute on function pg_temp.act_as(int) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- The local-day rule, at the instant the day changes in Jakarta (UTC+7) but not in Honolulu (UTC-10)
-- ---------------------------------------------------------------------------------------------
-- 2026-12-07 16:59:59Z: Jakarta 23:59:59 on the 7th, Honolulu 06:59:59 on the 7th.
-- 2026-12-07 17:00:00Z: Jakarta 00:00:00 on the 8th, Honolulu 07:00:00 on the 7th.
select ok(private.is_sold_out('2026-12-07', 'Asia/Jakarta', '2026-12-07 16:59:59+00'), 'Jakarta: sold out one second before its midnight');
select ok(not private.is_sold_out('2026-12-07', 'Asia/Jakarta', '2026-12-07 17:00:00+00'), 'Jakarta: back on sale at its midnight');
select ok(private.is_sold_out('2026-12-07', 'Pacific/Honolulu', '2026-12-07 16:59:59+00'), 'Honolulu: sold out at the same instant');
select ok(private.is_sold_out('2026-12-07', 'Pacific/Honolulu', '2026-12-07 17:00:00+00'), 'Honolulu: still sold out when Jakarta has reset');
select ok(private.is_sold_out('2026-12-07', 'Pacific/Honolulu', '2026-12-08 09:59:59+00'), 'Honolulu: sold out until its own midnight (10:00Z next day)');
select ok(not private.is_sold_out('2026-12-07', 'Pacific/Honolulu', '2026-12-08 10:00:00+00'), 'Honolulu resets at its own midnight');
select ok(not private.is_sold_out('2026-12-08', 'Asia/Jakarta', '2026-12-07 16:59:59+00'), 'a future date is not sold out yet');
select ok(not private.is_sold_out(null, 'Asia/Jakarta', '2026-12-07 16:59:59+00'), 'null is never sold out');

-- ---------------------------------------------------------------------------------------------
-- Manager writes: override price wins, and clearing it inherits again
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as(1);

select is((select price from public.location_menu_items where location_id = '1a000000-0000-0000-0000-000000000001' and item_id = '11000000-0000-0000-0000-000000000001'),
  25000, 'no override: the base price');
select lives_ok($$select public.set_menu_override('1a000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001', null, 27500)$$, 'owner overrides the price at L1');
select is((select price from public.location_menu_items where location_id = '1a000000-0000-0000-0000-000000000001' and item_id = '11000000-0000-0000-0000-000000000001'),
  27500, 'the override price wins at L1');
select is((select price from public.location_menu_items where location_id = '1a000000-0000-0000-0000-000000000002' and item_id = '11000000-0000-0000-0000-000000000001'),
  25000, 'another location keeps the base price');
select lives_ok($$select public.set_menu_override('1a000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001', null, null)$$, 'owner clears the override');
select is((select price from public.location_menu_items where location_id = '1a000000-0000-0000-0000-000000000001' and item_id = '11000000-0000-0000-0000-000000000001'),
  25000, 'clearing it inherits the base again');
select is_empty($$select 1 from public.location_menu_overrides$$, 'a row that overrides nothing is not kept');
select lives_ok($$select public.set_menu_override('1a000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001', null, 0)$$, 'a price of 0 is a real override');
select is((select price from public.location_menu_items where location_id = '1a000000-0000-0000-0000-000000000001' and item_id = '11000000-0000-0000-0000-000000000001'), 0, '0 wins over the base');
select lives_ok($$select public.set_menu_override('1a000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001', null, null)$$, 'cleared again');

-- Variants
select lives_ok($$select public.set_menu_override('1a000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000002', 35000)$$, 'a variant price override');
select is((select price from public.location_menu_variants where location_id = '1a000000-0000-0000-0000-000000000001' and variant_id = 'a1000000-0000-0000-0000-000000000002'), 35000, 'the variant override wins');
select is((select price from public.location_menu_variants where location_id = '1a000000-0000-0000-0000-000000000001' and variant_id = 'a1000000-0000-0000-0000-000000000001'), 25000, 'the other variant keeps its price');

-- Availability
select lives_ok($$select public.set_menu_override('1a000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001', null, null, false)$$, 'hide the item at L1');
select is((select is_available from public.location_menu_items where location_id = '1a000000-0000-0000-0000-000000000001' and item_id = '11000000-0000-0000-0000-000000000001'), false, 'hidden at L1');
select is((select is_available from public.location_menu_items where location_id = '1a000000-0000-0000-0000-000000000002' and item_id = '11000000-0000-0000-0000-000000000001'), true, 'still available at L2');
select is((select is_available from public.location_menu_items where location_id = '1a000000-0000-0000-0000-000000000002' and item_id = '11000000-0000-0000-0000-000000000002'), false, 'an unpublished item is not available anywhere');
select lives_ok($$select public.set_menu_override('1a000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001', null, null, true)$$, 'show it again');

select throws_ok($$select public.set_menu_override('1a000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001', null, -1)$$, 'P0001', 'PRICE_INVALID', 'a negative price is refused');
select throws_ok($$select public.set_menu_override('1a000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001', null, 100000001)$$, 'P0001', 'PRICE_INVALID', 'a price above the limit is refused');

-- Cross-org
select throws_ok($$select public.set_menu_override('1b000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001', null, 1)$$, 'P0001', 'LOCATION_NOT_FOUND', 'another org''s location is refused');
select throws_ok($$select public.set_menu_override('1a000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', 1)$$, 'P0001', 'VARIANT_NOT_FOUND', 'another item''s variant is refused');
select throws_ok($$select public.set_menu_sold_out('1b000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001')$$, 'P0001', 'LOCATION_NOT_FOUND', 'sold out on another org''s location is refused');

-- ---------------------------------------------------------------------------------------------
-- is_hidden: the override's own state, whatever else makes the item unavailable
-- ---------------------------------------------------------------------------------------------
reset role;
insert into public.menu_categories (id, org_id, name, is_active) values
  ('c1000000-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Off season', false);
insert into public.menu_items (id, org_id, category_id, name, price, is_published) values
  ('11000000-0000-0000-0000-000000000003', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1000000-0000-0000-0000-000000000002', 'Seasonal', 15000, true);
set local role authenticated;
select pg_temp.act_as(1);

create function pg_temp.item_state(p_location int, p_item int) returns text language sql as $$
  select 'hidden=' || is_hidden || ' available=' || is_available
  from public.location_menu_items
  where location_id = ('1a000000-0000-0000-0000-00000000000' || p_location)::uuid
    and item_id = ('11000000-0000-0000-0000-00000000000' || p_item)::uuid;
$$;

select is(pg_temp.item_state(1, 2), 'hidden=false available=false', 'a draft item with no override is not hidden');
select is(pg_temp.item_state(1, 3), 'hidden=false available=false', 'nor is one in an inactive category');
select lives_ok($$select public.set_menu_override('1a000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000002', null, null, false)$$, 'hide the draft item at L1');
select lives_ok($$select public.set_menu_override('1a000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000003', null, null, false)$$, 'hide the inactive-category item at L1');
select is(pg_temp.item_state(1, 2), 'hidden=true available=false', 'the draft item is hidden at L1');
select is(pg_temp.item_state(1, 3), 'hidden=true available=false', 'the inactive-category item is hidden at L1');
select is(pg_temp.item_state(2, 2), 'hidden=false available=false', 'L2 is unaffected (draft)');
select is(pg_temp.item_state(2, 3), 'hidden=false available=false', 'L2 is unaffected (inactive category)');
select lives_ok($$select public.set_menu_override('1a000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', null, false)$$, 'hide one variant at L1');
select is((select is_hidden from public.location_menu_variants where location_id = '1a000000-0000-0000-0000-000000000001' and variant_id = 'a1000000-0000-0000-0000-000000000001'), true, 'the variant is hidden');
select is((select is_hidden from public.location_menu_variants where location_id = '1a000000-0000-0000-0000-000000000001' and variant_id = 'a1000000-0000-0000-0000-000000000002'), false, 'a variant with only a price override is not');
select is((select is_hidden from public.location_menu_variants where location_id = '1a000000-0000-0000-0000-000000000002' and variant_id = 'a1000000-0000-0000-0000-000000000001'), false, 'nor is the variant at L2');
select is(pg_temp.item_state(1, 1), 'hidden=false available=true', 'hiding a variant does not hide its item');

-- ---------------------------------------------------------------------------------------------
-- pos.use: sold out, but not prices
-- ---------------------------------------------------------------------------------------------
select pg_temp.act_as(2);
select lives_ok($$select public.set_menu_sold_out('1a000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001')$$, 'a cashier at L1 marks an item sold out');
select is((select is_sold_out from public.location_menu_items where location_id = '1a000000-0000-0000-0000-000000000001' and item_id = '11000000-0000-0000-0000-000000000001'), true, 'it is sold out at L1');
select is((select is_sold_out from public.location_menu_variants where location_id = '1a000000-0000-0000-0000-000000000001' and variant_id = 'a1000000-0000-0000-0000-000000000001'), true, 'its variants are sold out with it');
select throws_ok($$select public.set_menu_override('1a000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001', null, 1)$$, '42501', 'FORBIDDEN', 'a cashier cannot change a price');
select throws_ok($$select public.set_menu_override('1a000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001', null, null, false)$$, '42501', 'FORBIDDEN', 'nor hide an item');
select throws_ok($$insert into public.location_menu_overrides (org_id, location_id, item_id, price_override) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '1a000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000002', 1)$$, '42501', null, 'no direct write to the table');
select throws_ok($$select public.set_menu_sold_out('1a000000-0000-0000-0000-000000000002', '11000000-0000-0000-0000-000000000001')$$, '42501', 'FORBIDDEN', 'a cashier cannot mark sold out at a location they do not work at');
select lives_ok($$select public.set_menu_sold_out('1a000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001', null, false)$$, 'and puts it back on sale');
select is((select is_sold_out from public.location_menu_items where location_id = '1a000000-0000-0000-0000-000000000001' and item_id = '11000000-0000-0000-0000-000000000001'), false, 'not sold out any more');

select pg_temp.act_as(3);
select throws_ok($$select public.set_menu_sold_out('1a000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001')$$, '42501', 'FORBIDDEN', 'a cashier with no location cannot');
select pg_temp.act_as(5);
select throws_ok($$select public.set_menu_sold_out('1a000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001')$$, '42501', 'FORBIDDEN', 'kitchen (no pos.use, no menu.manage) cannot');

-- ---------------------------------------------------------------------------------------------
-- BUG-016: menu.manage needs access to the location too
-- ---------------------------------------------------------------------------------------------
reset role;
-- No signed-in user while writing the fixture: the escalation guards would judge it as them.
select set_config('request.jwt.claims', '', true);
insert into public.roles (id, org_id, name) values
  ('7a000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Menu editor');
insert into public.role_permissions (role_id, org_id, permission_key) values
  ('7a000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'menu.manage');
insert into public.organization_members (org_id, user_id, role_id)
select r.org_id, v.user_id::uuid, r.id
from (values
  ('00000000-0000-0000-0000-000000000006', 'manager', null),
  ('00000000-0000-0000-0000-000000000007', null, '7a000000-0000-0000-0000-000000000001')
) v(user_id, system_key, role_id)
join public.roles r on r.org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
  and (r.system_key = v.system_key or r.id = v.role_id::uuid);
insert into public.location_staff (member_id, location_id, org_id)
select m.id, '1a000000-0000-0000-0000-000000000001', m.org_id
from public.organization_members m where m.user_id = '00000000-0000-0000-0000-000000000007';
set local role authenticated;

select pg_temp.act_as(7);
select lives_ok($$select public.set_menu_override('1a000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001', null, 26000)$$, 'menu.manage at L1 changes a price there');
select lives_ok($$select public.set_menu_sold_out('1a000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001')$$, 'and marks sold out there');
select lives_ok($$select public.set_menu_sold_out('1a000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001', null, false)$$, 'and back on sale');
select throws_ok($$select public.set_menu_override('1a000000-0000-0000-0000-000000000002', '11000000-0000-0000-0000-000000000001', null, 1)$$, '42501', 'FORBIDDEN', 'menu.manage cannot change a price at a location they do not work at');
select throws_ok($$select public.set_menu_override('1a000000-0000-0000-0000-000000000002', '11000000-0000-0000-0000-000000000001', null, null, false)$$, '42501', 'FORBIDDEN', 'nor hide an item there');
select throws_ok($$select public.set_menu_sold_out('1a000000-0000-0000-0000-000000000002', '11000000-0000-0000-0000-000000000001')$$, '42501', 'FORBIDDEN', 'nor mark it sold out there');
select throws_ok($$select public.set_menu_sold_out('1a000000-0000-0000-0000-000000000002', '11000000-0000-0000-0000-000000000001', null, false)$$, '42501', 'FORBIDDEN', 'nor put it back on sale there');
select throws_ok($$select public.set_menu_override('1b000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001', null, 1)$$, 'P0001', 'LOCATION_NOT_FOUND', 'another org''s location is still not found');

select pg_temp.act_as(6);
select lives_ok($$select public.set_menu_override('1a000000-0000-0000-0000-000000000002', '11000000-0000-0000-0000-000000000001', null, 26000)$$, 'a manager reaches every location (price)');
select lives_ok($$select public.set_menu_sold_out('1a000000-0000-0000-0000-000000000002', '11000000-0000-0000-0000-000000000001')$$, 'a manager reaches every location (sold out)');
select pg_temp.act_as(1);
select lives_ok($$select public.set_menu_override('1a000000-0000-0000-0000-000000000002', '11000000-0000-0000-0000-000000000001', null, null)$$, 'so does the owner (price)');
select lives_ok($$select public.set_menu_sold_out('1a000000-0000-0000-0000-000000000002', '11000000-0000-0000-0000-000000000001', null, false)$$, 'so does the owner (sold out)');
select pg_temp.act_as(2);
select throws_ok($$select public.set_menu_sold_out('1b000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001')$$, '42501', 'FORBIDDEN', 'pos.use is not told about another org''s location');

-- ---------------------------------------------------------------------------------------------
-- Isolation
-- ---------------------------------------------------------------------------------------------
select pg_temp.act_as(4);
select throws_ok($$select public.set_menu_sold_out('1a000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001')$$, '42501', 'FORBIDDEN', 'owner B cannot touch A''s menu');
select throws_ok($$select public.set_menu_override('1a000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001', null, 1)$$, '42501', 'FORBIDDEN', 'owner B cannot override A''s prices');
select is((select count(*)::int from public.location_menu_items), 1, 'owner B sees only B''s items in the view');

-- A row can't mix organizations, whoever writes it
reset role;
select throws_ok(
  $$insert into public.location_menu_overrides (org_id, location_id, item_id) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '1b000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001')$$,
  '23503', null, 'the table itself refuses a location from another organization'
);

select * from finish();
rollback;
