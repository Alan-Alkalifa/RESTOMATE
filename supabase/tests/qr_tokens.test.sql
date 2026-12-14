-- M2-BE-04: table QR tokens.
begin;
select plan(17);

create function pg_temp.uuid_of(n int) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.uid(n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.uuid_of(n), 'role', 'authenticated')::text, true);
$$;
create function pg_temp.loc() returns uuid language sql as $$
  select id from public.locations where name = 'QR hall';
$$;
create function pg_temp.tbl(n text) returns uuid language sql as $$
  select id from public.tables where label = n;
$$;
create function pg_temp.token(n text) returns text language sql as $$
  select qr_token from public.tables where label = n;
$$;

insert into auth.users (id, email) select pg_temp.uuid_of(n), 'qr' || n || '@example.test' from generate_series(1, 2) n;
insert into public.packages (key, name, max_locations, max_staff, max_tables) values ('qr_test', 'QR test', 5, 20, 100);
insert into public.organizations (name, slug) values ('QR', 'qr-a');
insert into public.subscriptions (org_id, package_id, status)
select o.id, p.id, 'active' from public.organizations o, public.packages p where o.slug = 'qr-a' and p.key = 'qr_test';
insert into public.locations (org_id, name)
select id, n from public.organizations, unnest(array['QR hall', 'QR annex']) n where slug = 'qr-a';
insert into public.organization_members (org_id, user_id, role_id)
select r.org_id, pg_temp.uuid_of(u.n), r.id
from (values (1, 'owner'), (2, 'waiter')) u(n, k)
join public.roles r on r.system_key = u.k
join public.organizations o on o.id = r.org_id and o.slug = 'qr-a';
insert into public.areas (org_id, location_id, name, sort_order)
select org_id, id, 'QR floor', 0 from public.locations where name = 'QR hall';
insert into public.tables (org_id, location_id, area_id, label, capacity)
select a.org_id, a.location_id, a.id, 'Q' || n, 2 from public.areas a, generate_series(1, 50) n where a.name = 'QR floor';

select is((select count(*)::int from public.tables where label like 'Q%' and qr_token ~ '^[A-Za-z0-9_-]{22}$'), 50,
  'every table gets 22 URL-safe characters');
select is((select count(distinct qr_token)::int from public.tables where label like 'Q%'), 50, 'tokens are unique');

select is(public.resolve_table_qr(pg_temp.token('Q1')),
  jsonb_build_object('slug', 'qr-a', 'location_name', 'QR hall', 'table_id', pg_temp.tbl('Q1'), 'table_label', 'Q1'),
  'a token resolves to the slug, location name and table only');
select is(public.resolve_table_qr('AAAAAAAAAAAAAAAAAAAAAA'), null, 'an unknown token resolves to nothing');

select set_config('qa.old', pg_temp.token('Q1'), true);
select pg_temp.uid(1);
select lives_ok($$select public.rotate_table_qr(pg_temp.loc(), pg_temp.tbl('Q1'))$$, 'rotate');
select is(public.resolve_table_qr(current_setting('qa.old')), null, 'the old token resolves to nothing at once');
select is(public.resolve_table_qr(pg_temp.token('Q1')) ->> 'table_label', 'Q1', 'the new token works');
select is((select count(*)::int from public.audit_logs where action = 'table.qr_rotated'), 1, 'audited');
select pg_temp.uid(2);
select throws_ok($$select public.rotate_table_qr(pg_temp.loc(), pg_temp.tbl('Q1'))$$, '42501', 'FORBIDDEN', 'a waiter cannot rotate');

update public.tables set is_active = false where label = 'Q2';
select is(public.resolve_table_qr(pg_temp.token('Q2')), null, 'a deactivated table');
update public.areas set is_active = false where name = 'QR floor';
select is(public.resolve_table_qr(pg_temp.token('Q1')), null, 'a deactivated area');
update public.areas set is_active = true where name = 'QR floor';
update public.locations set is_active = false where name = 'QR hall';
select is(public.resolve_table_qr(pg_temp.token('Q1')), null, 'a deactivated location');
update public.locations set is_active = true where name = 'QR hall';
update public.organizations set status = 'suspended' where slug = 'qr-a';
select is(public.resolve_table_qr(pg_temp.token('Q1')), null, 'a suspended organization');

select ok(not has_function_privilege('anon', 'public.resolve_table_qr(text)', 'execute'), 'anon cannot resolve');
select ok(not has_function_privilege('authenticated', 'public.resolve_table_qr(text)', 'execute'), 'signed-in users cannot resolve');
select ok(has_function_privilege('service_role', 'public.resolve_table_qr(text)', 'execute'), 'the app server resolves');
select ok(not has_function_privilege('anon', 'public.rotate_table_qr(uuid,uuid)', 'execute'), 'anon cannot rotate');

select * from finish();
rollback;
