-- M1-BE-04: platform_list_tenants. Server only; search, filters, pagination and last activity.
-- Runs on the seed (demo on Growth, kopi-kedua on Starter) plus one suspended organization.
begin;
select plan(22);

select ok(not has_function_privilege('anon', 'public.platform_list_tenants(text,text,text,integer,integer)', 'execute'), 'anon cannot execute');
select ok(not has_function_privilege('authenticated', 'public.platform_list_tenants(text,text,text,integer,integer)', 'execute'), 'authenticated cannot execute');
select ok(has_function_privilege('service_role', 'public.platform_list_tenants(text,text,text,integer,integer)', 'execute'), 'service_role can');

set local role authenticated;
select throws_ok($$select public.platform_list_tenants()$$, '42501', null, 'a signed-in user is refused');
reset role;
set local role anon;
select throws_ok($$select public.platform_list_tenants()$$, '42501', null, 'an anonymous caller is refused');
reset role;

insert into public.organizations (id, name, slug, status, created_at) values
  ('99999999-9999-9999-9999-999999999999', 'Zeta 100%_Test', 'zeta-closed', 'suspended', now() + interval '1 day');

create function pg_temp.slugs(p jsonb) returns text[] language sql as $$
  select coalesce(array_agg(i.value ->> 'slug' order by i.ordinality), '{}')
  from jsonb_array_elements(p -> 'items') with ordinality i;
$$;
create function pg_temp.item(p_slug text) returns jsonb language sql as $$
  select i from jsonb_array_elements(public.platform_list_tenants(p_slug) -> 'items') i
  where i ->> 'slug' = p_slug;
$$;
grant execute on function pg_temp.slugs(jsonb) to service_role;
grant execute on function pg_temp.item(text) to service_role;

set local role service_role;
select is(public.platform_list_tenants() ->> 'total', '3', 'all organizations');
select is((pg_temp.slugs(public.platform_list_tenants()))[1], 'zeta-closed', 'newest signup first');

-- Search
select is(pg_temp.slugs(public.platform_list_tenants('KEDUA')), array['kopi-kedua'], 'by name or slug, ignoring case');
select is(pg_temp.slugs(public.platform_list_tenants('  Demo Rest ')), array['demo'], 'by name, trimmed');
select is(pg_temp.slugs(public.platform_list_tenants('%_')), array['zeta-closed'], 'wildcards are plain characters');
select is(public.platform_list_tenants('no-such-tenant'), '{"total": 0, "items": []}'::jsonb, 'no match');

-- Filters
select is(pg_temp.slugs(public.platform_list_tenants(p_package_key => 'growth')), array['demo'], 'by plan');
select is(pg_temp.slugs(public.platform_list_tenants(p_status => 'suspended')), array['zeta-closed'], 'by status');
select is(public.platform_list_tenants(p_package_key => 'growth', p_status => 'suspended') ->> 'total', '0', 'filters combine');

-- Pagination
select is(jsonb_array_length(public.platform_list_tenants(p_limit => 2) -> 'items'), 2, 'page size');
select is(
  pg_temp.slugs(public.platform_list_tenants(p_limit => 2))
    || pg_temp.slugs(public.platform_list_tenants(p_limit => 2, p_offset => 2)),
  pg_temp.slugs(public.platform_list_tenants()),
  'pages cover the list in order without overlap'
);
select is(public.platform_list_tenants(p_offset => 50), '{"total": 3, "items": []}'::jsonb, 'past the end still reports the total');

-- Row content
select is(
  (select row(i ->> 'location_count', i ->> 'package_key', i ->> 'package_name', i ->> 'subscription_status', i ->> 'status')::text
   from pg_temp.item('demo') i),
  row('2', 'growth', (select name from public.packages where key = 'growth'), 'active', 'active')::text,
  'plan, status and location count'
);
select is(
  (select row(i ->> 'package_key', i ->> 'location_count', i ->> 'last_activity_at')::text from pg_temp.item('zeta-closed') i),
  row(null::text, '0', null::text)::text,
  'no subscription, no location and no activity'
);
reset role;

-- Last activity: the platform's own actions do not count; tenant entries and sign-ins do.
update auth.users set last_sign_in_at = null;
delete from public.audit_logs;
insert into public.audit_logs (org_id, action, created_at)
select id, 'platform.owner_password_reset_requested', '2031-01-01' from public.organizations where slug = 'demo';
select is(pg_temp.item('demo') ->> 'last_activity_at', null, 'a platform action is not tenant activity');
insert into public.audit_logs (org_id, action, created_at)
select id, 'location.updated', '2029-01-01T00:00:00Z' from public.organizations where slug = 'demo';
select is((pg_temp.item('demo') ->> 'last_activity_at')::timestamptz, '2029-01-01T00:00:00Z'::timestamptz, 'latest audit entry');
update auth.users set last_sign_in_at = '2030-01-01T00:00:00Z' where email = 'waiter@demo.example.test';
select is((pg_temp.item('demo') ->> 'last_activity_at')::timestamptz, '2030-01-01T00:00:00Z'::timestamptz, 'a later member sign-in');

select * from finish();
rollback;
