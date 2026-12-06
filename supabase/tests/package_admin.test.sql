-- M1-BE-06: package management. Server only, platform actor only, audited; archiving leaves the
-- tenants on a package unchanged; there is always exactly one active default.
begin;
select plan(34);

-- Own fixtures: a platform admin, and a restaurant with its owner on a package of its own.
insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-0000-0000-0000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'pkg' || n || '@example.test'
from unnest(array['a1', 'a2']) n;
insert into public.platform_admins (user_id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.packages (id, key, name, max_locations, max_staff, max_tables, feature_reservations)
values ('00000000-0000-0000-0000-0000000000b1', 'tap_tenant', 'Tenant Plan', 3, 5, 10, true);
insert into public.organizations (id, name, slug)
values ('00000000-0000-0000-0000-0000000000c1', 'Tap Venue', 'tap-venue');
insert into public.subscriptions (org_id, package_id, status, current_period_end)
values ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b1', 'active', now() + interval '30 days');
insert into public.organization_members (org_id, user_id, role_id)
select r.org_id, '00000000-0000-0000-0000-0000000000a2', r.id from public.roles r
where r.org_id = '00000000-0000-0000-0000-0000000000c1' and r.system_key = 'owner';

create temp table ctx on commit drop as
select
  '00000000-0000-0000-0000-0000000000a1'::uuid as admin,
  '00000000-0000-0000-0000-0000000000a2'::uuid as owner,
  '00000000-0000-0000-0000-0000000000c1'::uuid as org,
  '00000000-0000-0000-0000-0000000000b1'::uuid as used;
grant select on ctx to anon, authenticated, service_role;
create temp table ids (name text primary key, id uuid) on commit drop;
grant select, insert on ids to service_role;

create function pg_temp.vals(p jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object(
    'key', 'tap_plan', 'name', 'Tap Plan', 'description', null, 'currency', 'IDR',
    'price_monthly', 100000, 'price_yearly', 1000000, 'trial_days', 14,
    'max_locations', 2, 'max_staff', null, 'max_tables', 30,
    'feature_online_payments', true, 'feature_reservations', false, 'feature_customers', false,
    'feature_custom_roles', false, 'feature_staff_schedules', false,
    'feature_advanced_reports', false, 'feature_csv_export', false,
    'feature_theme_customization', false, 'feature_custom_domain', false,
    'feature_loyalty', false, 'is_public', true, 'sort_order', 9
  ) || p;
$$;
grant execute on function pg_temp.vals(jsonb) to authenticated, anon, service_role;
create function pg_temp.audits(p_action text) returns int language sql security definer as $$
  select count(*)::int from public.audit_logs where action = p_action and org_id is null;
$$;
grant execute on function pg_temp.audits(text) to service_role;

select ok(
  not exists (
    select 1 from unnest(array['anon', 'authenticated']) r,
      unnest(array['public.admin_save_package(uuid,uuid,jsonb)', 'public.admin_archive_package(uuid,uuid)',
                   'public.admin_set_default_package(uuid,uuid)']) f
    where has_function_privilege(r, f, 'execute')
  ),
  'no client role may execute the functions'
);
select ok(
  not exists (
    select 1 from unnest(array['anon', 'authenticated']) r, unnest(array['insert', 'update', 'delete']) p
    where has_table_privilege(r, 'public.packages', p)
  ),
  'no client role may write packages directly'
);

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true) from ctx;
select throws_ok($$select public.admin_save_package(admin, null, pg_temp.vals()) from ctx$$, '42501', null, 'a restaurant owner is refused, even naming a real admin');
reset role;
set local role anon;
select throws_ok($$select public.admin_archive_package(admin, used) from ctx$$, '42501', null, 'anon is refused');
reset role;
select set_config('request.jwt.claims', '', true);

set local role service_role;
select throws_ok($$select public.admin_save_package(owner, null, pg_temp.vals()) from ctx$$, '42501', 'NOT_PLATFORM_ADMIN', 'save: actor must be a platform admin');
select throws_ok($$select public.admin_archive_package(owner, used) from ctx$$, '42501', 'NOT_PLATFORM_ADMIN', 'archive: the same');
select throws_ok($$select public.admin_set_default_package(null, used) from ctx$$, '42501', 'NOT_PLATFORM_ADMIN', 'default: the same');

-- Create
select lives_ok($$insert into ids select 'tap', public.admin_save_package(admin, null, pg_temp.vals()) from ctx$$, 'creates a package');
select is(
  (select row(p.price_monthly, p.max_staff, p.feature_online_payments, p.is_active, p.is_default)::text
   from public.packages p join ids on ids.id = p.id),
  row(100000, null::int, true, true, false)::text,
  'with its values, active and not the default; null is unlimited'
);
select is(pg_temp.audits('platform.package_created'), 1, 'audited');
select throws_ok($$select public.admin_save_package(admin, null, pg_temp.vals()) from ctx$$, '23505', null, 'a key is unique');
select throws_ok($$select public.admin_save_package(admin, null, pg_temp.vals('{"key":"neg","price_monthly":-1}')) from ctx$$, '23514', null, 'negative price refused');

-- Edit
select lives_ok(
  $$select public.admin_save_package(admin, (select id from ids where name = 'tap'),
      pg_temp.vals('{"key":"renamed","name":"Tap Two","max_tables":null,"is_active":false,"is_default":true}')) from ctx$$,
  'edits a package'
);
select is(
  (select row(p.key, p.name, p.max_tables, p.is_active, p.is_default)::text from public.packages p join ids on ids.id = p.id),
  row('tap_plan', 'Tap Two', null::int, true, false)::text,
  'the key, is_active and is_default do not change through an edit'
);
select is(
  (select metadata -> 'changes' from public.audit_logs where action = 'platform.package_updated'),
  '{"name": ["Tap Plan", "Tap Two"], "max_tables": [30, null]}'::jsonb,
  'the audit row holds old and new values of what changed'
);
select public.admin_save_package(admin, (select id from ids where name = 'tap'), pg_temp.vals('{"name":"Tap Two","max_tables":null}')) from ctx;
select is(pg_temp.audits('platform.package_updated'), 1, 'an edit that changes nothing writes no audit row');
select throws_ok($$select public.admin_save_package(admin, gen_random_uuid(), pg_temp.vals()) from ctx$$, 'P0001', 'PACKAGE_NOT_FOUND', 'unknown package');

-- Archive a package a tenant is on
reset role;
create temp table before on commit drop as
select to_jsonb(s) as sub from public.subscriptions s, ctx c where s.org_id = c.org;
set local role service_role;
select lives_ok($$select public.admin_archive_package(admin, used) from ctx$$, 'archives a package in use');
select is((select is_active from public.packages p, ctx c where p.id = c.used), false, 'it is inactive');
select public.admin_archive_package(admin, used) from ctx;
select is(pg_temp.audits('platform.package_archived'), 1, 'audited once, and archiving again changes nothing');
reset role;
select results_eq(
  $$select to_jsonb(s) from public.subscriptions s, ctx c where s.org_id = c.org$$,
  $$select sub from before$$,
  'the tenant''s subscription is unchanged'
);
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true) from ctx;
select is(
  (select row(package_key, max_locations, (features ->> 'reservations')::boolean)::text
   from public.get_org_package((select org from ctx))),
  row('tap_tenant', 3, true)::text,
  'and it keeps its package, limits and features'
);
reset role;
select set_config('request.jwt.claims', '', true);
set local role service_role;
select throws_ok($$select public.admin_archive_package(admin, gen_random_uuid()) from ctx$$, 'P0001', 'PACKAGE_NOT_FOUND', 'unknown package');

-- Default
select throws_ok(
  $$select public.admin_archive_package(admin, (select id from public.packages where is_default)) from ctx$$,
  'P0001', 'PACKAGE_IS_DEFAULT', 'the default cannot be archived'
);
select throws_ok($$select public.admin_set_default_package(admin, used) from ctx$$, 'P0001', 'PACKAGE_ARCHIVED', 'an archived package cannot become the default');
select throws_ok($$select public.admin_set_default_package(admin, gen_random_uuid()) from ctx$$, 'P0001', 'PACKAGE_NOT_FOUND', 'unknown package');
select lives_ok($$select public.admin_set_default_package(admin, (select id from ids where name = 'tap')) from ctx$$, 'changes the default');
select results_eq($$select key from public.packages where is_default$$, array['tap_plan'], 'exactly one default');
select public.admin_set_default_package(admin, (select id from ids where name = 'tap')) from ctx;
select is(pg_temp.audits('platform.package_default_changed'), 1, 'audited once');
select is(
  (select metadata ->> 'key' from public.audit_logs where action = 'platform.package_default_changed'),
  'tap_plan',
  'with the new default'
);
select isnt(
  (select metadata ->> 'previous_key' from public.audit_logs where action = 'platform.package_default_changed'),
  null,
  'and the previous one'
);

-- The seed's plans
reset role;
select is(
  (select count(*)::int from public.packages where key in ('starter', 'growth', 'pro') and is_public),
  3,
  'the seed holds Starter, Growth and Pro'
);
select is(
  (select row(max_locations, max_staff, max_tables)::text from public.packages where key = 'pro'),
  row(null::int, null::int, null::int)::text,
  'Pro is unlimited'
);
select is(
  (select count(*)::int from public.packages where key = 'trial' and is_public),
  0,
  'the placeholder trial plan is not public'
);

select * from finish();
rollback;
