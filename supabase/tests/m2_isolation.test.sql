-- M2-QA-01 (MVA-T26): location access, cross-tenant writes, over-limit writes and QR tokens for M2.
--
-- Tenant A has two locations (A1, A2), tenant B has one (B1); each location has an area, a table, two stations,
-- a category route and a menu override. The "restricted" member of A holds a custom role with every M2 write
-- permission but works at A1 only, so anything they can do to A2 is a location-access hole, not a permission one.
begin;
select no_plan();

create function pg_temp.id(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.uid(n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(n), 'role', 'authenticated')::text, true);
$$;
-- 'ok', or the error's SQLSTATE and message.
create function pg_temp.run(q text) returns text language plpgsql as $$
begin
  execute q;
  return 'ok';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;
grant execute on function pg_temp.id(int), pg_temp.uid(int), pg_temp.run(text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Fixture. Ids: users 1 owner A, 2 restricted A, 3 owner B; orgs 10/20; locations 11,12 (A) 21 (B);
-- areas 111,121,211; tables 112,122,212; stations 113+114, 123+124, 213+214; categories 15/25; items 16/26;
-- variants 17/27; modifier groups 18/28.
-- ---------------------------------------------------------------------------------------------
insert into auth.users (id, email) select pg_temp.id(n), 'm2iso' || n || '@example.test' from generate_series(1, 3) n;
insert into public.packages (key, name, max_locations, max_staff, max_tables) values ('m2iso', 'M2 isolation', 10, 20, 20);
insert into public.organizations (id, name, slug) values (pg_temp.id(10), 'M2 A', 'm2iso-a'), (pg_temp.id(20), 'M2 B', 'm2iso-b');
insert into public.subscriptions (org_id, package_id, status)
select o.id, p.id, 'active' from public.organizations o, public.packages p where o.slug like 'm2iso-%' and p.key = 'm2iso';
insert into public.locations (id, org_id, name) values
  (pg_temp.id(11), pg_temp.id(10), 'A one'), (pg_temp.id(12), pg_temp.id(10), 'A two'), (pg_temp.id(21), pg_temp.id(20), 'B one');

insert into public.roles (org_id, name) values (pg_temp.id(10), 'Venue lead');
insert into public.role_permissions (org_id, role_id, permission_key)
select r.org_id, r.id, p.key from public.roles r, public.permissions p
where r.org_id = pg_temp.id(10) and r.name = 'Venue lead'
  and p.key in ('menu.manage', 'tables.manage', 'tables.view', 'kitchen.view', 'pos.use', 'settings.manage');
insert into public.organization_members (id, org_id, user_id, role_id)
select pg_temp.id(100 + v.n), v.org, pg_temp.id(v.n), r.id
from (values (1, pg_temp.id(10), 'owner'), (2, pg_temp.id(10), null), (3, pg_temp.id(20), 'owner')) v(n, org, key)
join public.roles r on r.org_id = v.org and (r.system_key = v.key or (v.key is null and r.name = 'Venue lead'));
insert into public.location_staff (member_id, location_id, org_id) values (pg_temp.id(102), pg_temp.id(11), pg_temp.id(10));

insert into public.menu_categories (id, org_id, name) values (pg_temp.id(15), pg_temp.id(10), 'A mains'), (pg_temp.id(25), pg_temp.id(20), 'B mains');
insert into public.menu_items (id, org_id, category_id, name, price) values
  (pg_temp.id(16), pg_temp.id(10), pg_temp.id(15), 'A rice', 1000), (pg_temp.id(26), pg_temp.id(20), pg_temp.id(25), 'B rice', 1000);
insert into public.item_variants (id, org_id, item_id, name, price) values
  (pg_temp.id(17), pg_temp.id(10), pg_temp.id(16), 'Big', 1500), (pg_temp.id(27), pg_temp.id(20), pg_temp.id(26), 'Big', 1500);
insert into public.modifier_groups (id, org_id, name) values (pg_temp.id(18), pg_temp.id(10), 'A extras'), (pg_temp.id(28), pg_temp.id(20), 'B extras');
insert into public.areas (id, org_id, location_id, name, sort_order)
select pg_temp.id(l * 10 + 1), o, pg_temp.id(l), 'Hall ' || l, 0
from (values (11, pg_temp.id(10)), (12, pg_temp.id(10)), (21, pg_temp.id(20))) v(l, o);
insert into public.tables (id, org_id, location_id, area_id, label, capacity)
select pg_temp.id(l * 10 + 2), o, pg_temp.id(l), pg_temp.id(l * 10 + 1), 'T' || l, 4
from (values (11, pg_temp.id(10)), (12, pg_temp.id(10)), (21, pg_temp.id(20))) v(l, o);
insert into public.kitchen_stations (id, org_id, location_id, name, sort_order, is_default)
select pg_temp.id(l * 10 + 3 + k), o, pg_temp.id(l), 'S' || l || '-' || k, k, k = 0
from (values (11, pg_temp.id(10)), (12, pg_temp.id(10)), (21, pg_temp.id(20))) v(l, o), generate_series(0, 1) k;
insert into public.station_category_routes (org_id, location_id, category_id, station_id)
select o, pg_temp.id(l), pg_temp.id(c), pg_temp.id(l * 10 + 4)
from (values (11, pg_temp.id(10), 15), (12, pg_temp.id(10), 15), (21, pg_temp.id(20), 25)) v(l, o, c);
insert into public.location_menu_overrides (org_id, location_id, item_id, price_override)
select o, pg_temp.id(l), pg_temp.id(i), 1200
from (values (11, pg_temp.id(10), 16), (12, pg_temp.id(10), 16), (21, pg_temp.id(20), 26)) v(l, o, i);

-- Everything a write could change for one location, as one string.
create function pg_temp.state(l uuid) returns text language sql as $$
  select concat_ws(' # ',
    (select string_agg(concat_ws(':', name, sort_order, is_active), ',' order by id) from public.areas where location_id = l),
    (select string_agg(concat_ws(':', label, area_id, capacity, pos_x, pos_y, shape, is_active, qr_token), ',' order by id) from public.tables where location_id = l),
    (select string_agg(concat_ws(':', name, sort_order, is_default, is_active), ',' order by id) from public.kitchen_stations where location_id = l),
    (select string_agg(concat_ws(':', category_id, station_id), ',' order by category_id) from public.station_category_routes where location_id = l),
    (select string_agg(concat_ws(':', item_id, variant_id, price_override, is_available, sold_out_on), ',' order by item_id, variant_id) from public.location_menu_overrides where location_id = l));
$$;
select set_config('qa.a2', pg_temp.state(pg_temp.id(12)), true), set_config('qa.b1', pg_temp.state(pg_temp.id(21)), true);

-- Every location-scoped write, as SQL, for location %1 with its area/table/station (%2 %3 %4 = default, %5 = second),
-- an item %6 and a category %7.
create function pg_temp.writes(l int, c int, i int) returns table (name text, q text) language sql as $$
  select name, format(q, pg_temp.id(l), pg_temp.id(l * 10 + 1), pg_temp.id(l * 10 + 2), pg_temp.id(l * 10 + 3),
                      pg_temp.id(l * 10 + 4), pg_temp.id(i), pg_temp.id(c))
  from (values
    ('create_area', $q$select public.create_area(%1$L, 'x')$q$),
    ('rename_area', $q$select public.rename_area(%1$L, %2$L, 'x')$q$),
    ('reorder_areas', $q$select public.reorder_areas(%1$L, array[%2$L]::uuid[])$q$),
    ('set_area_active', $q$select public.set_area_active(%1$L, %2$L, false)$q$),
    ('create_table', $q$select public.create_table(%1$L, %2$L, 'x', 2)$q$),
    ('update_table', $q$select public.update_table(%1$L, %3$L, %2$L, 'x', 2)$q$),
    ('save_table_positions', $q$select public.save_table_positions(%1$L, %2$L, jsonb_build_array(jsonb_build_object('id', %3$L::uuid, 'x', 9, 'y', 9, 'shape', 'round', 'rotation', 0)))$q$),
    ('set_table_active', $q$select public.set_table_active(%1$L, %3$L, false)$q$),
    ('rotate_table_qr', $q$select public.rotate_table_qr(%1$L, %3$L)$q$),
    ('create_station', $q$select public.create_station(%1$L, 'x')$q$),
    ('rename_station', $q$select public.rename_station(%1$L, %4$L, 'x')$q$),
    ('reorder_stations', $q$select public.reorder_stations(%1$L, array[%5$L, %4$L]::uuid[])$q$),
    ('set_default_station', $q$select public.set_default_station(%1$L, %5$L)$q$),
    ('set_station_active', $q$select public.set_station_active(%1$L, %5$L, false)$q$),
    ('set_category_station', $q$select public.set_category_station(%1$L, %7$L, %4$L)$q$),
    ('set_menu_override', $q$select public.set_menu_override(%1$L, %6$L, null, 1, false)$q$),
    ('set_menu_sold_out', $q$select public.set_menu_sold_out(%1$L, %6$L, null, true)$q$)
  ) v(name, q);
$$;
grant execute on function pg_temp.writes(int, int, int) to authenticated, anon;

-- ---------------------------------------------------------------------------------------------
-- 1. The restricted member: A2 is in their tenant, but not their location
-- ---------------------------------------------------------------------------------------------
select pg_temp.uid(2);
set local role authenticated;

select is((select count(location_id)::int from public.areas where location_id = pg_temp.id(12)), 0, 'no access: areas of A2 are hidden');
select is((select count(location_id)::int from public.tables where location_id = pg_temp.id(12)), 0, 'no access: tables of A2 are hidden');
select is((select count(location_id)::int from public.kitchen_stations where location_id = pg_temp.id(12)), 0, 'no access: stations of A2 are hidden');
select is((select count(location_id)::int from public.station_category_routes where location_id = pg_temp.id(12)), 0, 'no access: routes of A2 are hidden');
select is((select count(location_id)::int from public.location_menu_overrides where location_id = pg_temp.id(12)), 0, 'no access: overrides of A2 are hidden');
select is((select count(*)::int from public.location_menu_items where location_id = pg_temp.id(12)), 0, 'no access: the menu view has nothing for A2');
select is((select count(*)::int from public.location_menu_variants where location_id = pg_temp.id(12)), 0, 'no access: the variant view has nothing for A2');
select is((select count(*)::int from public.locations where id = pg_temp.id(12)), 0, 'no access: the A2 row is hidden');
select ok(
  (select count(location_id) from public.areas where location_id = pg_temp.id(11)) = 1
  and (select count(location_id) from public.tables where location_id = pg_temp.id(11)) = 1
  and (select count(location_id) from public.kitchen_stations where location_id = pg_temp.id(11)) = 2
  and (select count(location_id) from public.station_category_routes where location_id = pg_temp.id(11)) = 1
  and (select count(location_id) from public.location_menu_overrides where location_id = pg_temp.id(11)) = 1,
  'control: their own location A1 is visible');
select is(private.can_join_menu_channel('location:' || pg_temp.id(12) || ':menu'), false, 'no access: cannot join the A2 menu channel');
select is(private.can_join_menu_channel('location:' || pg_temp.id(11) || ':menu'), true, 'control: can join the A1 menu channel');

select alike(pg_temp.run(q), '42501%', 'no access: ' || name || ' on A2 is forbidden') from pg_temp.writes(12, 15, 16)
where name not in ('set_menu_override', 'set_menu_sold_out');
select alike(pg_temp.run(format('select public.station_for_category(%L, %L)', pg_temp.id(12), pg_temp.id(15))), '42501%', 'no access: station_for_category on A2');
select alike(pg_temp.run(format('select * from public.category_stations(%L)', pg_temp.id(12))), '42501%', 'no access: category_stations on A2');
select alike(pg_temp.run(format('select * from public.create_sample_data(%L, %L, ''en'')', pg_temp.id(10), pg_temp.id(12))), '42501%', 'no access: sample data into A2');
reset role;
select is(pg_temp.state(pg_temp.id(12)), current_setting('qa.a2'), 'no access: A2 is unchanged after every attempt');

-- BUG-016 (fixed by MVA-T36): overrides and sold out are location data, so menu.manage also needs the location.
set local role authenticated;
select alike(pg_temp.run(q), '42501%', 'no access: ' || name || ' on A2 is forbidden') from pg_temp.writes(12, 15, 16)
where name in ('set_menu_override', 'set_menu_sold_out');
reset role;
select is(pg_temp.state(pg_temp.id(12)), current_setting('qa.a2'), 'no access: A2 overrides are unchanged');

-- Who may still write them. 4: a Manager listed at A1 only (Managers reach every location); 5: a Cashier at A1.
-- No signed-in user while writing the fixture: the escalation guards would judge it as them.
select set_config('request.jwt.claims', '', true);
insert into auth.users (id, email) select pg_temp.id(n), 'm2iso' || n || '@example.test' from generate_series(4, 5) n;
insert into public.organization_members (id, org_id, user_id, role_id)
select pg_temp.id(100 + v.n), r.org_id, pg_temp.id(v.n), r.id
from (values (4, 'manager'), (5, 'cashier')) v(n, key)
join public.roles r on r.org_id = pg_temp.id(10) and r.system_key = v.key;
insert into public.location_staff (member_id, location_id, org_id)
select pg_temp.id(100 + n), pg_temp.id(11), pg_temp.id(10) from generate_series(4, 5) n;

-- Both override functions, on location l, as user u.
create function pg_temp.override_and_sold_out(u int, l int) returns text language plpgsql as $$
declare r text;
begin
  perform pg_temp.uid(u);
  r := pg_temp.run(format('select public.set_menu_override(%L, %L, null, 900, true)', pg_temp.id(l), pg_temp.id(16)));
  return r || ' / ' || pg_temp.run(format('select public.set_menu_sold_out(%L, %L, null, true)', pg_temp.id(l), pg_temp.id(16)));
end $$;
grant execute on function pg_temp.override_and_sold_out(int, int) to authenticated;

set local role authenticated;
select is(pg_temp.override_and_sold_out(1, 12), 'ok / ok', 'Owner: override and sold out anywhere');
select is(pg_temp.override_and_sold_out(4, 12), 'ok / ok', 'Manager: override and sold out anywhere');
select is(pg_temp.override_and_sold_out(2, 11), 'ok / ok', 'menu.manage at their own location');
select is(pg_temp.override_and_sold_out(5, 11), '42501 FORBIDDEN / ok', 'Cashier (pos.use): sold out only, at their location');
select is(pg_temp.override_and_sold_out(5, 12), '42501 FORBIDDEN / 42501 FORBIDDEN', 'Cashier: nothing at another location');
reset role;

-- ---------------------------------------------------------------------------------------------
-- 2. Tenant B's owner and tenant A's owner against each other
-- ---------------------------------------------------------------------------------------------
select pg_temp.uid(1);
set local role authenticated;
-- B's location with B's ids
select isnt(pg_temp.run(q), 'ok', 'cross-tenant: ' || name || ' on B is refused') from pg_temp.writes(21, 25, 26);
-- A's location with B's ids: every write that names something of B's must be refused
select isnt(pg_temp.run(format(q, pg_temp.id(11))), 'ok', 'cross-tenant ids: ' || name) from (values
  ('rename B area through A1', 'select public.rename_area(%L, ''00000000-0000-4000-8000-000000000211'', ''x'')'),
  ('reorder B area through A1', 'select public.reorder_areas(%L, array[''00000000-0000-4000-8000-000000000211'']::uuid[])'),
  ('deactivate B area through A1', 'select public.set_area_active(%L, ''00000000-0000-4000-8000-000000000211'', false)'),
  ('table in B area', 'select public.create_table(%L, ''00000000-0000-4000-8000-000000000211'', ''x'', 2)'),
  ('update B table through A1', 'select public.update_table(%L, ''00000000-0000-4000-8000-000000000212'', ''00000000-0000-4000-8000-000000000111'', ''x'', 2)'),
  ('move own table to B area', 'select public.update_table(%L, ''00000000-0000-4000-8000-000000000112'', ''00000000-0000-4000-8000-000000000211'', ''x'', 2)'),
  ('position B table', 'select public.save_table_positions(%L, ''00000000-0000-4000-8000-000000000111'', ''[{"id":"00000000-0000-4000-8000-000000000212","x":1,"y":1,"shape":"round","rotation":0}]'')'),
  ('deactivate B table through A1', 'select public.set_table_active(%L, ''00000000-0000-4000-8000-000000000212'', false)'),
  ('rotate B QR through A1', 'select public.rotate_table_qr(%L, ''00000000-0000-4000-8000-000000000212'')'),
  ('rename B station through A1', 'select public.rename_station(%L, ''00000000-0000-4000-8000-000000000213'', ''x'')'),
  ('default B station for A1', 'select public.set_default_station(%L, ''00000000-0000-4000-8000-000000000214'')'),
  ('deactivate B station through A1', 'select public.set_station_active(%L, ''00000000-0000-4000-8000-000000000214'', false)'),
  ('route own category to B station', 'select public.set_category_station(%L, ''00000000-0000-4000-8000-000000000015'', ''00000000-0000-4000-8000-000000000214'')'),
  ('route B category to own station', 'select public.set_category_station(%L, ''00000000-0000-4000-8000-000000000025'', ''00000000-0000-4000-8000-000000000113'')'),
  ('override B item at A1', 'select public.set_menu_override(%L, ''00000000-0000-4000-8000-000000000026'', null, 1, false)'),
  ('override own item with B variant', 'select public.set_menu_override(%L, ''00000000-0000-4000-8000-000000000016'', ''00000000-0000-4000-8000-000000000027'', 1, false)'),
  ('sold out B item at A1', 'select public.set_menu_sold_out(%L, ''00000000-0000-4000-8000-000000000026'')')
) v(name, q);
-- Menu writes by id
select isnt(pg_temp.run(q), 'ok', 'cross-tenant menu: ' || name) from (values
  ('save into B org', $q$select public.save_menu_item('00000000-0000-4000-8000-000000000020', null, '00000000-0000-4000-8000-000000000025', 'x', 1, null, array[]::text[], true, '[]', array[]::uuid[])$q$),
  ('edit B item as A', $q$select public.save_menu_item('00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000026', '00000000-0000-4000-8000-000000000015', 'x', 1, null, array[]::text[], true, '[]', array[]::uuid[])$q$),
  ('own item into B category', $q$select public.save_menu_item('00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000016', '00000000-0000-4000-8000-000000000025', 'x', 1, null, array[]::text[], true, '[]', array[]::uuid[])$q$),
  ('own item with B modifier group', $q$select public.save_menu_item('00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000016', '00000000-0000-4000-8000-000000000015', 'x', 1, null, array[]::text[], true, '[]', array['00000000-0000-4000-8000-000000000028']::uuid[])$q$),
  ('edit B modifier group', $q$select public.save_modifier_group('00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000028', 'x', 0, 1, '[{"name":"x","priceDelta":0}]')$q$),
  ('delete B modifier group', $q$select public.delete_modifier_group('00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000028')$q$),
  ('reorder B categories', $q$select public.reorder_menu('00000000-0000-4000-8000-000000000020', 'categories', array['00000000-0000-4000-8000-000000000025']::uuid[])$q$),
  ('set image on B item', $q$select public.set_menu_item_image('00000000-0000-4000-8000-000000000020', '00000000-0000-4000-8000-000000000026', null)$q$),
  ('list B stale images', $q$select * from public.stale_menu_images('00000000-0000-4000-8000-000000000020')$q$),
  ('clear B image paths', $q$select public.clear_menu_image_paths('00000000-0000-4000-8000-000000000020', array['x'])$q$),
  ('sample data into B', $q$select * from public.create_sample_data('00000000-0000-4000-8000-000000000020', '00000000-0000-4000-8000-000000000021', 'en')$q$),
  ('sample data into A org, B location', $q$select * from public.create_sample_data('00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000021', 'en')$q$),
  ('link B group to own item', $q$insert into public.item_modifier_groups (org_id, item_id, group_id) values ('00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000016', '00000000-0000-4000-8000-000000000028')$q$),
  ('own item row into B category', $q$insert into public.menu_items (org_id, category_id, name, price) values ('00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000025', 'x', 1)$q$),
  ('variant on B item', $q$insert into public.item_variants (org_id, item_id, name, price) values ('00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000026', 'x', 1)$q$),
  ('modifier in B group', $q$insert into public.modifiers (org_id, group_id, name) values ('00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000028', 'x')$q$)
) v(name, q);
select is(private.can_join_menu_channel('location:' || pg_temp.id(21) || ':menu'), false, 'cross-tenant: cannot join B''s menu channel');
reset role;
select is(pg_temp.state(pg_temp.id(21)), current_setting('qa.b1'), 'cross-tenant: B1 is unchanged after every attempt');
select is((select name || '/' || category_id::text from public.menu_items where id = pg_temp.id(26)), 'B rice/' || pg_temp.id(25), 'cross-tenant: B''s item is unchanged');
select is((select count(*)::int from public.menu_items where org_id = pg_temp.id(20)), 1, 'cross-tenant: B got no new item');

select pg_temp.uid(3);
set local role authenticated;
select isnt(pg_temp.run(q), 'ok', 'reverse: ' || name || ' by B on A1 is refused') from pg_temp.writes(11, 15, 16);
reset role;

set local role anon;
select alike(pg_temp.run(q), '42501%', 'anon: ' || name) from pg_temp.writes(11, 15, 16);
reset role;

-- ---------------------------------------------------------------------------------------------
-- 3. QR tokens
-- ---------------------------------------------------------------------------------------------
select set_config('qa.ta', (select qr_token from public.tables where id = pg_temp.id(112)), true),
       set_config('qa.tb', (select qr_token from public.tables where id = pg_temp.id(212)), true);
select is(public.resolve_table_qr(current_setting('qa.ta')) ->> 'slug', 'm2iso-a', 'A''s token resolves to A only');
select is(public.resolve_table_qr(current_setting('qa.tb')) ->> 'slug', 'm2iso-b', 'B''s token resolves to B only');
select pg_temp.uid(1);
select public.rotate_table_qr(pg_temp.id(11), pg_temp.id(112));
select is(public.resolve_table_qr(current_setting('qa.ta')), null, 'a rotated token no longer resolves');
select is(public.resolve_table_qr((select qr_token from public.tables where id = pg_temp.id(112))) ->> 'table_label', 'T11', 'the new token resolves');
update public.tables set is_active = false where id = pg_temp.id(212);
select is(public.resolve_table_qr(current_setting('qa.tb')), null, 'an inactive table does not resolve');
update public.tables set is_active = true where id = pg_temp.id(212);
update public.areas set is_active = false where id = pg_temp.id(211);
select is(public.resolve_table_qr(current_setting('qa.tb')), null, 'a table in an inactive area does not resolve');
update public.areas set is_active = true where id = pg_temp.id(211);
update public.organizations set status = 'suspended' where id = pg_temp.id(20);
select is(public.resolve_table_qr(current_setting('qa.tb')), null, 'a suspended restaurant''s token does not resolve');
update public.organizations set status = 'active' where id = pg_temp.id(20);
select ok(not has_function_privilege('anon', 'public.resolve_table_qr(text)', 'execute')
  and not has_function_privilege('authenticated', 'public.resolve_table_qr(text)', 'execute'), 'clients cannot call resolve_table_qr');

-- ---------------------------------------------------------------------------------------------
-- 4. Over-limit writes. B has 1 table, 1 location, 1 area and 2 stations at B1.
-- ---------------------------------------------------------------------------------------------
update public.packages set max_tables = 2, max_locations = 3 where key = 'm2iso';
select pg_temp.uid(3);
set local role authenticated;
select is(pg_temp.run(format('select public.create_table(%L, %L, ''T2'', 2)', pg_temp.id(21), pg_temp.id(211))), 'ok', 'tables: the last slot');
select is(pg_temp.run(format('select public.create_table(%L, %L, ''T3'', 2)', pg_temp.id(21), pg_temp.id(211))), 'P0001 PLAN_LIMIT:tables', 'tables: one over is refused');
select lives_ok(format('select public.set_table_active(%L, %L, false)', pg_temp.id(21), pg_temp.id(212)), 'tables: free a slot');
select is(pg_temp.run(format('select public.create_table(%L, %L, ''T3'', 2)', pg_temp.id(21), pg_temp.id(211))), 'ok', 'tables: the freed slot');
select is(pg_temp.run(format('select public.set_table_active(%L, %L, true)', pg_temp.id(21), pg_temp.id(212))), 'P0001 PLAN_LIMIT:tables', 'tables: reactivating over the limit is refused');

select is(pg_temp.run(format('select public.create_location(%L, ''B two'')', pg_temp.id(20))), 'ok', 'locations: second');
select is(pg_temp.run(format('select public.create_location(%L, ''B three'')', pg_temp.id(20))), 'ok', 'locations: the last slot');
select is(pg_temp.run(format('select public.create_location(%L, ''B four'')', pg_temp.id(20))), 'P0001 PLAN_LIMIT:locations', 'locations: one over is refused');

select is((select count(pg_temp.run(format('select public.create_area(%L, ''a%s'')', pg_temp.id(21), n))) filter (where true)::int from generate_series(1, 49) n), 49, 'areas: 49 more calls');
select is((select count(location_id)::int from public.areas where location_id = pg_temp.id(21)), 50, 'areas: 50 exist');
select is(pg_temp.run(format('select public.create_area(%L, ''over'')', pg_temp.id(21))), 'P0001 AREA_LIMIT', 'areas: the 51st is refused');
select is((select count(pg_temp.run(format('select public.create_station(%L, ''s%s'')', pg_temp.id(21), n)))::int from generate_series(1, 18) n), 18, 'stations: 18 more calls');
select is((select count(location_id)::int from public.kitchen_stations where location_id = pg_temp.id(21)), 20, 'stations: 20 exist');
select is(pg_temp.run(format('select public.create_station(%L, ''over'')', pg_temp.id(21))), 'P0001 STATION_LIMIT', 'stations: the 21st is refused');

-- Around the RPCs: clients hold no write grant on these tables, so the limits cannot be skipped.
select alike(pg_temp.run(q), '42501%', 'direct write is refused: ' || name) from (values
  ('tables', 'insert into public.tables default values'),
  ('areas', 'insert into public.areas default values'),
  ('kitchen_stations', 'insert into public.kitchen_stations default values'),
  ('locations', 'insert into public.locations default values')
) v(name, q);
reset role;

select * from finish();
rollback;
