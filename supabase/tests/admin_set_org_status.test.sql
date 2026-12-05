-- M1-BE-05: admin_set_org_status. Server only; suspend and reactivate with a reason, one audit row
-- per change, the effect on the tenant's access and storefront, and that the platform's audit rows
-- are hidden from the tenant but not from the server. Runs on the seed (demo).
begin;
select plan(36);

create temp table ctx on commit drop as
select
  'd0000000-0000-4000-8000-000000000201'::uuid as org,
  'd0000000-0000-4000-8000-000000000101'::uuid as admin,
  'd0000000-0000-4000-8000-000000000102'::uuid as owner;
grant select on ctx to anon, authenticated, service_role;

create function pg_temp.as_owner() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true) from ctx;
$$;
grant execute on function pg_temp.as_owner() to authenticated;
create function pg_temp.set_status(p_status text, p_reason text) returns void language sql as $$
  select public.admin_set_org_status(org, p_status, p_reason, admin) from ctx;
$$;
grant execute on function pg_temp.set_status(text, text) to service_role;
create function pg_temp.audits() returns int language sql security definer as $$
  select count(*)::int from public.audit_logs where action in ('platform.org_suspended', 'platform.org_reactivated');
$$;
grant execute on function pg_temp.audits() to authenticated, service_role;

select ok(not has_function_privilege('anon', 'public.admin_set_org_status(uuid,text,text,uuid)', 'execute'), 'anon cannot execute');
select ok(not has_function_privilege('authenticated', 'public.admin_set_org_status(uuid,text,text,uuid)', 'execute'), 'authenticated cannot execute');
select ok(has_function_privilege('service_role', 'public.admin_set_org_status(uuid,text,text,uuid)', 'execute'), 'service_role can');

-- Refusals through the client roles, whatever actor they name.
set local role authenticated;
select pg_temp.as_owner();
select throws_ok($$select public.admin_set_org_status(org, 'suspended', 'because', admin) from ctx$$, '42501', null, 'a restaurant owner is refused, even naming a real admin');
reset role;
set local role anon;
select throws_ok($$select public.admin_set_org_status(org, 'suspended', 'because', admin) from ctx$$, '42501', null, 'an anonymous caller is refused');
reset role;
select set_config('request.jwt.claims', '', true);

set local role service_role;
select throws_ok($$select public.admin_set_org_status(org, 'suspended', 'because', owner) from ctx$$, '42501', 'NOT_PLATFORM_ADMIN', 'an actor who is not a platform admin');
select throws_ok($$select public.admin_set_org_status(org, 'suspended', 'because', null) from ctx$$, '42501', 'NOT_PLATFORM_ADMIN', 'no actor');
select throws_ok($$select pg_temp.set_status('closed', 'because')$$, 'P0001', 'STATUS_INVALID', 'unknown status');
select throws_ok($$select pg_temp.set_status(null, 'because')$$, 'P0001', 'STATUS_INVALID', 'no status');
select throws_ok($$select pg_temp.set_status('suspended', null)$$, 'P0001', 'REASON_INVALID', 'no reason');
select throws_ok($$select pg_temp.set_status('suspended', E' \n\t ab \n ')$$, 'P0001', 'REASON_INVALID', 'two characters once trimmed');
select throws_ok($$select pg_temp.set_status('suspended', repeat('a', 501))$$, 'P0001', 'REASON_INVALID', 'too long');
select throws_ok($$select public.admin_set_org_status(gen_random_uuid(), 'suspended', 'because', admin) from ctx$$, 'P0001', 'ORG_NOT_FOUND', 'unknown organization');
select throws_ok($$select pg_temp.set_status('active', 'because')$$, 'P0001', 'STATUS_UNCHANGED', 'already active');
select is(pg_temp.audits(), 0, 'refused calls leave no audit row');

-- Suspend
select lives_ok($$select pg_temp.set_status('suspended', E'  Unpaid invoice\n')$$, 'suspends');
select throws_ok($$select pg_temp.set_status('suspended', 'again')$$, 'P0001', 'STATUS_UNCHANGED', 'not twice');
select is(pg_temp.audits(), 1, 'one audit row for one change');
reset role;
select is(
  (select row(a.actor_id = c.admin, a.entity_type, a.entity_id = c.org::text, a.metadata ->> 'reason')::text
   from public.audit_logs a, ctx c where a.action = 'platform.org_suspended' and a.org_id = c.org),
  row(true, 'organization', true, 'Unpaid invoice')::text,
  'with the actor and the trimmed reason'
);

-- The effect, at once, for the owner and for guests.
set local role authenticated;
select pg_temp.as_owner();
select is_empty($$select 1 from public.locations$$, 'the owner reads no locations');
select is_empty($$select public.my_permissions(org) from ctx$$, 'and holds no permission');
select is((select org_status from public.my_org_membership((select org from ctx))), 'suspended', 'the membership says suspended, for the notice');
reset role;
set local role anon;
select is(public.get_storefront('demo'), '{"slug": "demo", "suspended": true}'::jsonb, 'the storefront reports only suspended');
reset role;
select set_config('request.jwt.claims', '', true);

-- Reactivate
set local role service_role;
select lives_ok($$select pg_temp.set_status('active', 'Paid')$$, 'reactivates');
select is(pg_temp.audits(), 2, 'one more audit row');
reset role;
select is(
  (select a.metadata ->> 'reason' from public.audit_logs a, ctx c where a.action = 'platform.org_reactivated' and a.org_id = c.org),
  'Paid',
  'with its reason'
);
set local role authenticated;
select pg_temp.as_owner();
select is((select count(*)::int from public.locations), 2, 'the owner reads the locations again');
select isnt_empty($$select public.my_permissions(org) from ctx$$, 'and has the permissions back');
reset role;
set local role anon;
select is(public.get_storefront('demo') ->> 'suspended', 'false', 'the storefront is back');
select is(public.get_storefront('demo') ->> 'name', 'Demo Restaurant', 'with the restaurant');
reset role;

-- ---------------------------------------------------------------------------------------------
-- The platform's audit rows (and their reasons) are internal. The Owner is active again here.
-- ---------------------------------------------------------------------------------------------
insert into public.audit_logs (org_id, action) select org, 'platform.owner_password_reset_requested' from ctx;
insert into public.audit_logs (org_id, action) select org, 'location.updated' from ctx;

set local role authenticated;
select pg_temp.as_owner();
select is_empty(
  $$select 1 from public.audit_logs where org_id = (select org from ctx) and starts_with(action, 'platform.')$$,
  'the Owner reads no platform.* row of their own org'
);
select is_empty(
  $$select 1 from public.audit_logs where metadata ? 'reason'$$,
  'so never a suspension reason'
);
select isnt_empty(
  $$select 1 from public.audit_logs where org_id = (select org from ctx) and action = 'location.updated'$$,
  'and still reads the restaurant''s own entries'
);
reset role;
select set_config('request.jwt.claims', '', true);

-- The platform admin pages read with the service role, after requirePlatformAdmin.
set local role service_role;
select results_eq(
  $$select action from public.audit_logs
    where org_id = (select org from ctx) and starts_with(action, 'platform.') order by action$$,
  array['platform.org_reactivated', 'platform.org_suspended', 'platform.owner_password_reset_requested'],
  'the server reads every platform row'
);
select is(
  (select metadata ->> 'reason' from public.audit_logs where org_id = (select org from ctx) and action = 'platform.org_suspended'),
  'Unpaid invoice',
  'with the reason'
);
reset role;
select ok(
  not has_table_privilege('anon', 'public.audit_logs', 'select'),
  'anon has no read at all'
);

select * from finish();
rollback;
