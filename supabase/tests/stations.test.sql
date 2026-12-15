-- M2-BE-05: kitchen stations.
begin;
select plan(32);

create function pg_temp.uuid_of(n int) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.uid(n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.uuid_of(n), 'role', 'authenticated')::text, true);
$$;
create function pg_temp.loc(n text) returns uuid language sql as $$
  select id from public.locations where name = n;
$$;
create function pg_temp.st(n text) returns uuid language sql as $$
  select id from public.kitchen_stations where name = n;
$$;
create function pg_temp.new(n text) returns uuid language sql as $$
  select public.create_station(pg_temp.loc('Kitchen A'), n);
$$;

insert into auth.users (id, email) select pg_temp.uuid_of(n), 'ks' || n || '@example.test' from generate_series(1, 3) n;
insert into public.packages (key, name, max_locations, max_staff, max_tables) values ('ks_test', 'Stations test', 5, 20, 10);
insert into public.organizations (name, slug) values ('Kitchen', 'kitchen-a'), ('Kitchen B', 'kitchen-b');
insert into public.subscriptions (org_id, package_id, status)
select o.id, p.id, 'active' from public.organizations o, public.packages p
where o.slug in ('kitchen-a', 'kitchen-b') and p.key = 'ks_test';
insert into public.locations (org_id, name)
select o.id, l.n from public.organizations o
join (values ('kitchen-a', 'Kitchen A'), ('kitchen-b', 'Kitchen B')) l(slug, n) on l.slug = o.slug;
insert into public.organization_members (org_id, user_id, role_id)
select r.org_id, pg_temp.uuid_of(u.n), r.id
from (values ('kitchen-a', 1, 'owner'), ('kitchen-a', 2, 'waiter'), ('kitchen-b', 3, 'owner')) u(slug, n, k)
join public.organizations o on o.slug = u.slug
join public.roles r on r.org_id = o.id and r.system_key = u.k;

select pg_temp.uid(1);
select lives_ok($$select pg_temp.new(' Grill ')$$, 'create');
select pg_temp.new('Bar');
select is((select string_agg(name, ',') from public.kitchen_stations where is_default), 'Grill', 'the first station is the default');
select throws_ok($$select pg_temp.new('grill')$$, '23505', null, 'names are unique per location');
select throws_ok($$select pg_temp.new(repeat('x', 41))$$, 'P0001', 'STATION_NAME_INVALID', 'name 1 to 40');
select throws_ok($$select public.set_station_active(pg_temp.loc('Kitchen A'), pg_temp.st('Grill'), false)$$, 'P0001', 'STATION_DEFAULT', 'the default stays active');
select lives_ok($$select public.set_default_station(pg_temp.loc('Kitchen A'), pg_temp.st('Bar'))$$, 'move the default');
select lives_ok($$select public.set_station_active(pg_temp.loc('Kitchen A'), pg_temp.st('Grill'), false)$$, 'then deactivate the old one');
select throws_ok($$select public.set_default_station(pg_temp.loc('Kitchen A'), pg_temp.st('Grill'))$$, 'P0001', 'STATION_INACTIVE', 'an inactive station cannot be the default');
select is((select string_agg(name, ',') from public.kitchen_stations where is_default), 'Bar', 'exactly one default');
select lives_ok($$select public.reorder_stations(pg_temp.loc('Kitchen A'), array[pg_temp.st('Bar'), pg_temp.st('Grill')])$$, 'reorder');
select throws_ok($$select public.reorder_stations(pg_temp.loc('Kitchen A'), array[pg_temp.st('Bar')])$$, 'P0001', 'STATION_ORDER_INVALID', 'every station, each once');
select pg_temp.new('S' || n) from generate_series(3, 20) n;
select throws_ok($$select pg_temp.new('S21')$$, 'P0001', 'STATION_LIMIT', 'at most 20 per location');

select pg_temp.uid(2);
select throws_ok($$select pg_temp.new('W')$$, '42501', 'FORBIDDEN', 'a waiter cannot write');
select pg_temp.uid(3);
select throws_ok($$select pg_temp.new('X')$$, '42501', 'FORBIDDEN', 'another tenant cannot write');
select throws_ok($$select public.rename_station(pg_temp.loc('Kitchen B'), pg_temp.st('Bar'), 'Y')$$, '42501', 'FORBIDDEN', 'nor through their own location');
set local role authenticated;
select is((select count(*)::int from public.kitchen_stations), 0, 'another tenant reads nothing');
reset role;
select ok(not has_table_privilege('authenticated', 'public.kitchen_stations', 'insert, update, delete'), 'clients cannot write the table');
select ok(not has_function_privilege('anon', 'public.create_station(uuid,text)', 'execute'), 'anon cannot create');

-- Category routing.
create function pg_temp.cat(n text) returns uuid language sql as $$
  select id from public.menu_categories where name = n;
$$;
create function pg_temp.goes(n text) returns text language sql as $$
  select s.name from public.kitchen_stations s
  where s.id = public.station_for_category(pg_temp.loc('Kitchen A'), pg_temp.cat(n));
$$;
create function pg_temp.route(c text, s text) returns void language sql as $$
  select public.set_category_station(pg_temp.loc('Kitchen A'), pg_temp.cat(c), pg_temp.st(s));
$$;
insert into public.menu_categories (org_id, name, sort_order)
select o.id, c.name, c.n from public.organizations o
join (values ('kitchen-a', 'Food', 0), ('kitchen-a', 'Drinks', 1), ('kitchen-b', 'Theirs', 0)) c(slug, name, n)
  on c.slug = o.slug;

select pg_temp.uid(1);
select is(pg_temp.goes('Food'), 'Bar', 'no route: the default station');
select lives_ok($$select pg_temp.route('Food', 'S3')$$, 'route a category');
select is(pg_temp.goes('Food'), 'S3', 'the route wins');
select lives_ok($$select public.set_station_active(pg_temp.loc('Kitchen A'), pg_temp.st('S3'), false)$$, 'deactivate a routed station');
select is(pg_temp.goes('Food'), 'Bar', 'it falls back to the default');
select throws_ok($$select pg_temp.route('Drinks', 'S3')$$, 'P0001', 'STATION_INACTIVE', 'no route to an inactive station');
select throws_ok($$select pg_temp.route('Theirs', 'Bar')$$, 'P0001', 'CATEGORY_INVALID', 'another tenant''s category');
select throws_ok(
  $$insert into public.station_category_routes (org_id, location_id, category_id, station_id)
    select s.org_id, s.location_id, pg_temp.cat('Theirs'), s.id from public.kitchen_stations s where s.name = 'Bar'$$,
  '23503', null, 'the key refuses another tenant''s category even for the server');
select pg_temp.uid(3);
select public.create_station(pg_temp.loc('Kitchen B'), 'Far');
select pg_temp.uid(1);
select throws_ok($$select pg_temp.route('Food', 'Far')$$, 'P0001', 'STATION_INVALID', 'another tenant''s station');
select is((select count(*)::int || ':' || count(station_id) || ':' || count(routed_station_id)
  from public.category_stations(pg_temp.loc('Kitchen A'))), '2:2:1', 'every category has a station');
select pg_temp.uid(3);
select is((select station_id from public.category_stations(pg_temp.loc('Kitchen B'))),
  pg_temp.st('Far'), 'each organization sees its own categories');
select throws_ok($$select public.station_for_category(pg_temp.loc('Kitchen A'), pg_temp.cat('Food'))$$, '42501', 'FORBIDDEN', 'another tenant cannot read');
insert into public.locations (org_id, name) select id, 'Bare' from public.organizations where slug = 'kitchen-a';
select pg_temp.uid(1);
select is(public.station_for_category(pg_temp.loc('Bare'), pg_temp.cat('Food')), null, 'no station: unassigned');
select ok(not has_table_privilege('authenticated', 'public.station_category_routes', 'insert, update, delete'), 'clients cannot write routes');

select * from finish();
rollback;
