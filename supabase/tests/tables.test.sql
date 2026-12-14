-- M2-BE-03: tables.
begin;
select plan(26);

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
create function pg_temp.area(n text) returns uuid language sql as $$
  select id from public.areas where name = n;
$$;
create function pg_temp.tbl(n text) returns uuid language sql as $$
  select id from public.tables where label = n;
$$;
create function pg_temp.new(l text, a text, n text) returns uuid language sql as $$
  select public.create_table(pg_temp.loc(l), pg_temp.area(a), n, 4);
$$;
create function pg_temp.pos(n text, x int) returns jsonb language sql as $$
  select jsonb_build_object('id', pg_temp.tbl(n), 'x', x, 'y', 20, 'shape', 'round', 'rotation', 90);
$$;

insert into auth.users (id, email) select pg_temp.uuid_of(n), 'tb' || n || '@example.test' from generate_series(1, 3) n;
insert into public.packages (key, name, max_locations, max_staff, max_tables) values ('tb_test', 'Tables test', 5, 20, 3);
insert into public.organizations (name, slug) values ('Tables', 'tables-a'), ('Tables B', 'tables-b');
insert into public.subscriptions (org_id, package_id, status)
select o.id, p.id, 'active' from public.organizations o, public.packages p
where o.slug in ('tables-a', 'tables-b') and p.key = 'tb_test';
insert into public.locations (org_id, name) values
  (pg_temp.org('tables-a'), 'Hall'), (pg_temp.org('tables-a'), 'Annex'), (pg_temp.org('tables-b'), 'Far');
insert into public.organization_members (org_id, user_id, role_id)
select pg_temp.org(s), pg_temp.uuid_of(n), r.id
from (values ('tables-a', 1, 'owner'), ('tables-a', 2, 'waiter'), ('tables-b', 3, 'owner')) u(s, n, k)
join public.roles r on r.org_id = pg_temp.org(u.s) and r.system_key = u.k;
insert into public.areas (org_id, location_id, name, sort_order)
select l.org_id, l.id, a.name, a.n
from (values ('Hall', 'Inside', 0), ('Hall', 'Patio', 1), ('Annex', 'Loft', 0), ('Far', 'Yard', 0)) a(loc, name, n)
join public.locations l on l.name = a.loc;

select pg_temp.uid(1);
select lives_ok($$select pg_temp.new('Hall', 'Inside', ' T1 ')$$, 'create');
select throws_ok($$select pg_temp.new('Hall', 'Inside', 't1')$$, '23505', null, 'labels are unique per location');
select lives_ok($$select pg_temp.new('Annex', 'Loft', 'T1b')$$, 'another location');
select throws_ok($$select pg_temp.new('Hall', 'Loft', 'T2')$$, 'P0001', 'AREA_INVALID', 'an area of another location');
select throws_ok($$select pg_temp.new('Hall', 'Yard', 'T2')$$, 'P0001', 'AREA_INVALID', 'another tenant''s area');
select throws_ok(
  $$insert into public.tables (org_id, location_id, area_id, label, capacity)
    select pg_temp.org('tables-a'), pg_temp.loc('Hall'), pg_temp.area('Yard'), 'X', 2$$,
  '23503', null, 'the key refuses another tenant''s area even for the server');
select throws_ok($$select public.create_table(pg_temp.loc('Hall'), pg_temp.area('Inside'), 'T2', 51)$$, 'P0001', 'CAPACITY_INVALID', 'capacity 1 to 50');

select pg_temp.new('Hall', 'Inside', 'T2');
select throws_ok($$select pg_temp.new('Hall', 'Inside', 'T3')$$, 'P0001', 'PLAN_LIMIT:tables', 'the limit is across the org');
select lives_ok($$select public.set_table_active(pg_temp.loc('Annex'), pg_temp.tbl('T1b'), false)$$, 'deactivate');
select lives_ok($$select pg_temp.new('Hall', 'Inside', 'T3')$$, 'a deactivated table does not count');
select throws_ok($$select public.set_table_active(pg_temp.loc('Annex'), pg_temp.tbl('T1b'), true)$$, 'P0001', 'PLAN_LIMIT:tables', 'reactivating needs a slot');

select lives_ok($$select public.update_table(pg_temp.loc('Hall'), pg_temp.tbl('T2'), pg_temp.area('Patio'), 'T2', 6)$$, 'move to another area');
select is((select a.name || '/' || t.capacity from public.tables t join public.areas a on a.id = t.area_id where t.label = 'T2'), 'Patio/6', 'it moved');
select throws_ok($$select public.update_table(pg_temp.loc('Hall'), pg_temp.tbl('T2'), pg_temp.area('Loft'), 'T2', 6)$$, 'P0001', 'AREA_INVALID', 'not to another location''s area');

select lives_ok($$select public.save_table_positions(pg_temp.loc('Hall'), pg_temp.area('Inside'), jsonb_build_array(pg_temp.pos('T1', 10), pg_temp.pos('T3', 30)))$$, 'save positions');
select throws_ok($$select public.save_table_positions(pg_temp.loc('Hall'), pg_temp.area('Inside'), jsonb_build_array(pg_temp.pos('T1', 99), pg_temp.pos('T2', 30)))$$, 'P0001', 'TABLE_INVALID', 'a table of another area');
select throws_ok($$select public.save_table_positions(pg_temp.loc('Hall'), pg_temp.area('Inside'), jsonb_build_array(pg_temp.pos('T1', 99), pg_temp.pos('T3', 1001)))$$, 'P0001', 'POSITION_INVALID', 'off the grid');
select is((select string_agg(label || ':' || pos_x, ',' order by label) from public.tables where label in ('T1', 'T3')), 'T1:10,T3:30', 'a refused save changes nothing');

select pg_temp.uid(2);
select throws_ok($$select pg_temp.new('Hall', 'Inside', 'W1')$$, '42501', 'FORBIDDEN', 'a waiter cannot write');
select pg_temp.uid(3);
select throws_ok($$select public.set_table_active(pg_temp.loc('Hall'), pg_temp.tbl('T1'), false)$$, '42501', 'FORBIDDEN', 'another tenant cannot write');
select throws_ok($$select public.set_table_active(pg_temp.loc('Far'), pg_temp.tbl('T1'), false)$$, '42501', 'FORBIDDEN', 'nor through their own location');
select set_config('qa.t', pg_temp.tbl('T1')::text, true);
set local role authenticated;
select is((select count(id)::int from public.tables), 0, 'another tenant reads nothing');
reset role;
select pg_temp.uid(1);
set local role authenticated;
select is((select count(id)::int from public.tables), 4, 'the owner reads them all');
select throws_ok($$select qr_token from public.tables$$, '42501', null, 'no client reads qr_token');
reset role;
select ok(not has_table_privilege('authenticated', 'public.tables', 'insert, update, delete'), 'clients cannot write the table');
select ok(not has_function_privilege('anon', 'public.create_table(uuid,uuid,text,integer,integer,integer,text,integer)', 'execute'), 'anon cannot create');

select * from finish();
rollback;
