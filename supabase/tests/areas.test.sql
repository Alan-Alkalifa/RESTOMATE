-- M2-BE-02: areas.
begin;
select plan(23);

create function pg_temp.uuid_of(n int) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.uid(n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.uuid_of(n), 'role', 'authenticated')::text, true);
$$;
create function pg_temp.org(s text) returns uuid language sql security definer as $$
  select id from public.organizations where slug = s;
$$;
create function pg_temp.loc(n text) returns uuid language sql security definer as $$
  select id from public.locations where name = n;
$$;
create function pg_temp.area(n text) returns uuid language sql security definer as $$
  select id from public.areas where name = n;
$$;
create function pg_temp.order_of(n text) returns text language sql security definer as $$
  select string_agg(name || ':' || sort_order, ',' order by sort_order)
  from public.areas where location_id = pg_temp.loc(n);
$$;
create function pg_temp.add(s text, n int, k text) returns uuid language sql as $$
  insert into public.organization_members (org_id, user_id, role_id)
  select pg_temp.org(s), pg_temp.uuid_of(n), id from public.roles where org_id = pg_temp.org(s) and system_key = k
  returning id;
$$;
-- How many areas user n reads through RLS.
create function pg_temp.sees(n int) returns int language plpgsql as $$
declare v int;
begin
  perform pg_temp.uid(n);
  set local role authenticated;
  select count(*) into v from public.areas;
  reset role;
  return v;
end;
$$;

insert into auth.users (id, email) select pg_temp.uuid_of(n), 'ar' || n || '@example.test' from generate_series(1, 4) n;
insert into public.packages (key, name, max_locations, max_staff) values ('ar_test', 'Areas test', 5, 20);
insert into public.organizations (name, slug) values ('Areas', 'areas-a'), ('Areas B', 'areas-b');
insert into public.subscriptions (org_id, package_id, status)
select o.id, p.id, 'active' from public.organizations o, public.packages p
where o.slug in ('areas-a', 'areas-b') and p.key = 'ar_test';
insert into public.locations (org_id, name) values
  (pg_temp.org('areas-a'), 'Hall'), (pg_temp.org('areas-a'), 'Annex'), (pg_temp.org('areas-b'), 'Far');
select pg_temp.add('areas-a', 1, 'owner');
-- u2 waiter (tables.view, no tables.manage) at Hall; u3 manager; u4 owns the other org.
insert into public.location_staff (member_id, location_id, org_id)
select pg_temp.add('areas-a', 2, 'waiter'), pg_temp.loc('Hall'), pg_temp.org('areas-a');
select pg_temp.add('areas-a', 3, 'manager');
select pg_temp.add('areas-b', 4, 'owner');

select pg_temp.uid(1);
select lives_ok($$select public.create_area(pg_temp.loc('Hall'), '  Indoor ')$$, 'create');
select public.create_area(pg_temp.loc('Hall'), 'Terrace');
select public.create_area(pg_temp.loc('Annex'), 'Indoor');
select is(pg_temp.order_of('Hall'), 'Indoor:0,Terrace:1', 'trimmed, appended in order');
select throws_ok($$select public.create_area(pg_temp.loc('Hall'), 'INDOOR')$$, '23505', null, 'names are unique per location');
select throws_ok($$select public.create_area(pg_temp.loc('Hall'), repeat('x', 61))$$, 'P0001', 'NAME_INVALID', '60 characters at most');
select lives_ok($$select public.rename_area(pg_temp.loc('Hall'), pg_temp.area('Terrace'), 'Garden')$$, 'rename');
select throws_ok($$select public.rename_area(pg_temp.loc('Annex'), pg_temp.area('Garden'), 'x')$$, '42501', 'FORBIDDEN', 'an area of another location');

select lives_ok($$select public.reorder_areas(pg_temp.loc('Hall'), array[pg_temp.area('Garden'), (select id from public.areas where name = 'Indoor' and location_id = pg_temp.loc('Hall'))])$$, 'reorder');
set constraints public.areas_location_order_key immediate;
set constraints public.areas_location_order_key deferred;
select is(pg_temp.order_of('Hall'), 'Garden:0,Indoor:1', 'the new order, no gaps');
select throws_ok($$select public.reorder_areas(pg_temp.loc('Hall'), array[pg_temp.area('Garden')])$$, 'P0001', 'ORDER_INVALID', 'a partial list');
select throws_ok($$select public.reorder_areas(pg_temp.loc('Hall'), array[pg_temp.area('Garden'), pg_temp.area('Garden')])$$, 'P0001', 'ORDER_INVALID', 'a repeated id');

select lives_ok($$select public.set_area_active(pg_temp.loc('Hall'), pg_temp.area('Garden'), false)$$, 'deactivate');
select is((select is_active from public.areas where name = 'Garden'), false, 'and it stays');
select is((select count(*)::int from public.audit_logs where action like 'area.%' and org_id = pg_temp.org('areas-a')), 6, 'each change is audited');

select is(pg_temp.sees(2), 2, 'a waiter reads only the areas of their location');
select is(pg_temp.sees(1), 3, 'the owner reads all');
select is(pg_temp.sees(4), 0, 'another tenant reads none');
select pg_temp.uid(2);
select throws_ok($$select public.create_area(pg_temp.loc('Hall'), 'Bar')$$, '42501', 'FORBIDDEN', 'tables.view cannot write');
select pg_temp.uid(4);
select throws_ok($$select public.create_area(pg_temp.loc('Hall'), 'Bar')$$, '42501', 'FORBIDDEN', 'another tenant cannot write');
select throws_ok($$select public.set_area_active(pg_temp.loc('Far'), pg_temp.area('Garden'), true)$$, '42501', 'FORBIDDEN', 'nor through their own location');

-- A member with tables.manage but without this location
insert into public.role_permissions (role_id, org_id, permission_key)
select r.id, r.org_id, 'tables.manage' from public.roles r where r.org_id = pg_temp.org('areas-a') and r.system_key = 'waiter';
select pg_temp.uid(2);
select throws_ok($$select public.create_area(pg_temp.loc('Annex'), 'Bar')$$, '42501', 'FORBIDDEN', 'tables.manage still needs location access');

select pg_temp.uid(1);
insert into public.areas (org_id, location_id, name, sort_order)
select pg_temp.org('areas-a'), pg_temp.loc('Annex'), 'A' || n, n from generate_series(1, 49) n;
select throws_ok($$select public.create_area(pg_temp.loc('Annex'), 'One too many')$$, 'P0001', 'AREA_LIMIT', '50 per location');

select ok(not has_table_privilege('authenticated', 'public.areas', 'insert, update, delete'), 'clients cannot write the table');
select ok(not has_function_privilege('anon', 'public.create_area(uuid,text)', 'execute'), 'anon cannot create');

select * from finish();
rollback;
