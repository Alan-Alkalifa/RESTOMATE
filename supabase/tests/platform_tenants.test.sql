-- M1-BE-04: platform_list_tenants. Server only; search, filters, pagination and last activity.
-- M1-BE-04b: the tenant detail's staff usage and the reason of a status change.
-- Runs on the seed (demo on Growth, kopi-kedua on Starter) plus one suspended organization.
begin;
select plan(32);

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

-- M1-BE-04b: staff usage is the number the staff limit enforces.
select ok(not has_function_privilege('anon', 'public.platform_tenant_staff_usage(uuid)', 'execute'), 'anon cannot execute the staff usage');
select ok(not has_function_privilege('authenticated', 'public.platform_tenant_staff_usage(uuid)', 'execute'), 'authenticated cannot either');
select ok(has_function_privilege('service_role', 'public.platform_tenant_staff_usage(uuid)', 'execute'), 'service_role can');

insert into public.organizations (id, name, slug) values ('88888888-8888-8888-8888-888888888888', 'Usage Org', 'usage-org');
insert into public.packages (id, key, name, max_staff) values ('77777777-7777-7777-7777-777777777777', 'test_usage', 'Usage (test)', 10);
insert into public.subscriptions (org_id, package_id, status)
values ('88888888-8888-8888-8888-888888888888', '77777777-7777-7777-7777-777777777777', 'active');

create function pg_temp.invite(p_email text, p_state text) returns void language sql as $$
  insert into public.staff_invitations (org_id, email, role_id, token_hash, created_at, expires_at, accepted_at, revoked_at)
  select r.org_id, p_email, r.id, sha256(convert_to(p_email, 'UTF8')),
         case when p_state = 'expired' then now() - interval '3 days' else now() end,
         case when p_state = 'expired' then now() - interval '1 day' else now() + interval '7 days' end,
         case when p_state = 'accepted' then now() end,
         case when p_state = 'revoked' then now() end
  from public.roles r
  where r.org_id = '88888888-8888-8888-8888-888888888888' and r.system_key = 'cashier';
$$;
insert into public.organization_members (org_id, user_id, role_id)
select r.org_id, u.id, r.id
from public.roles r, auth.users u
where r.org_id = '88888888-8888-8888-8888-888888888888' and r.system_key = 'owner' and u.email = 'owner@demo.example.test';

select is(public.platform_tenant_staff_usage('88888888-8888-8888-8888-888888888888'), 1, 'one active member');
select pg_temp.invite('open1@example.test', 'open');
select pg_temp.invite('open2@example.test', 'open');
select pg_temp.invite('expired@example.test', 'expired');
select pg_temp.invite('accepted@example.test', 'accepted');
select pg_temp.invite('revoked@example.test', 'revoked');
select is(
  public.platform_tenant_staff_usage('88888888-8888-8888-8888-888888888888'), 3,
  'open invitations count; expired, accepted and revoked ones do not'
);

-- The same number the limit enforces: at a limit equal to it nothing more fits, one above it does.
update public.packages set max_staff = 3 where key = 'test_usage';
select throws_ok($$select pg_temp.invite('over@example.test', 'open')$$, 'P0001', 'PLAN_LIMIT:staff', 'full at limit = usage');
update public.packages set max_staff = 4 where key = 'test_usage';
select lives_ok($$select pg_temp.invite('fits@example.test', 'open')$$, 'room at limit = usage + 1');
select is(public.platform_tenant_staff_usage('88888888-8888-8888-8888-888888888888'), 4, 'and the usage follows');

-- A status change keeps its reason where the server reads it, and the restaurant can't.
select public.admin_set_org_status(
  '88888888-8888-8888-8888-888888888888', 'suspended', 'Unpaid invoices',
  (select user_id from public.platform_admins limit 1));
set local role service_role;
select is(
  (select metadata ->> 'reason' from public.audit_logs
   where org_id = '88888888-8888-8888-8888-888888888888' and action = 'platform.org_suspended'),
  'Unpaid invoices', 'the server reads the reason'
);
reset role;
-- Reactivated, so the Owner has access again and only the row policy hides the entries.
select public.admin_set_org_status(
  '88888888-8888-8888-8888-888888888888', 'active', 'Paid',
  (select user_id from public.platform_admins limit 1));
select set_config('request.jwt.claims', json_build_object('sub', (select id from auth.users where email = 'owner@demo.example.test'), 'role', 'authenticated')::text, true);
set local role authenticated;
select is(
  (select count(*) from public.audit_logs
   where org_id = '88888888-8888-8888-8888-888888888888' and action like 'platform.%'),
  0::bigint, 'the restaurant''s Owner reads neither entry'
);
reset role;

select * from finish();
rollback;
