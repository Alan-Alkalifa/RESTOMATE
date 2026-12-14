-- M2-BE-18: the onboarding plan step checks the tables limit like the locations and staff limits.
-- Only active tables count; a null limit is unlimited; a refusal changes nothing.
begin;
select plan(10);

insert into auth.users (id, instance_id, aud, role, email)
values ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'opl1@example.test');
insert into public.organizations (id, name, slug, onboarding_step)
values ('11111111-1111-1111-1111-111111111111', 'One', 'opl-one', 'plan');

-- A starting package with no limits, so the test can fill the organization first.
insert into public.packages (key, name, trial_days, max_locations, max_staff, max_tables, is_public, is_active) values
  ('opl_start', 'Start', 30, null, null, null, false, true),
  ('opl_one', 'One table', 30, null, null, 1, true, true),
  ('opl_two', 'Two tables', 30, null, null, 2, true, true),
  ('opl_three', 'Three tables', 30, null, null, 3, true, true),
  ('opl_zero', 'No tables', 30, null, null, 0, true, true),
  ('opl_free', 'Unlimited tables', 30, null, null, null, true, true);
insert into public.subscriptions (org_id, package_id, status, trial_ends_at, current_period_start, current_period_end)
select o.id, p.id, 'trialing', now() + interval '11 days', now() - interval '3 days', now() + interval '11 days'
from public.organizations o, public.packages p where o.slug = 'opl-one' and p.key = 'opl_start';
insert into public.organization_members (org_id, user_id, role_id)
select r.org_id, '00000000-0000-0000-0000-000000000001', r.id
from public.roles r where r.org_id = '11111111-1111-1111-1111-111111111111' and r.system_key = 'owner';

insert into public.locations (id, org_id, name)
values ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Main');
insert into public.areas (id, org_id, location_id, name, sort_order)
values ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111',
        'a1000000-0000-0000-0000-000000000001', 'Hall', 0);
-- Two active tables and one deactivated.
insert into public.tables (org_id, location_id, area_id, label, capacity, is_active)
select '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001',
       'b1000000-0000-0000-0000-000000000001', v.label, 4, v.active
from (values ('T1', true), ('T2', true), ('T3', false)) v(label, active);

create function pg_temp.act_as(p_user int) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-0000000000' || lpad(p_user::text, 2, '0'), 'role', 'authenticated')::text,
    true);
$$;
grant execute on function pg_temp.act_as(int) to authenticated;
create function pg_temp.state() returns text language sql security definer as $$
  select p.key || '/' || o.onboarding_step
  from public.organizations o
  join public.subscriptions s on s.org_id = o.id
  join public.packages p on p.id = s.package_id
  where o.slug = 'opl-one';
$$;
grant execute on function pg_temp.state() to authenticated;

set local role authenticated;
select pg_temp.act_as(1);

select throws_ok($$select * from public.onboarding_complete('11111111-1111-1111-1111-111111111111', 'opl_one')$$,
  'P0001', 'PLAN_LIMIT:tables', 'two active tables do not fit a package of one');
select throws_ok($$select * from public.onboarding_complete('11111111-1111-1111-1111-111111111111', 'opl_zero')$$,
  'P0001', 'PLAN_LIMIT:tables', 'nor a package of none');
select is(pg_temp.state(), 'opl_start/plan', 'a refusal changes neither the package nor the step');
reset role;
select is(
  (select count(*)::int from public.audit_logs where org_id = '11111111-1111-1111-1111-111111111111' and action = 'subscription.plan_chosen'),
  0, 'and writes no audit row');
set local role authenticated;
select pg_temp.act_as(1);

select lives_ok($$select * from public.onboarding_complete('11111111-1111-1111-1111-111111111111', 'opl_two')$$,
  'a package of exactly two (the active count) fits: the deactivated table does not count');
select is(pg_temp.state(), 'opl_two/done', 'the plan is chosen and onboarding is done');

-- Below the limit
reset role;
update public.organizations set onboarding_step = 'plan', onboarding_completed_at = null where slug = 'opl-one';
update public.subscriptions s set package_id = (select id from public.packages where key = 'opl_start')
where s.org_id = '11111111-1111-1111-1111-111111111111';
set local role authenticated;
select pg_temp.act_as(1);
select lives_ok($$select * from public.onboarding_complete('11111111-1111-1111-1111-111111111111', 'opl_three')$$,
  'a package of three (above the usage of two) fits');

-- Unlimited
reset role;
update public.organizations set onboarding_step = 'plan', onboarding_completed_at = null where slug = 'opl-one';
update public.subscriptions s set package_id = (select id from public.packages where key = 'opl_start')
where s.org_id = '11111111-1111-1111-1111-111111111111';
set local role authenticated;
select pg_temp.act_as(1);
select lives_ok($$select * from public.onboarding_complete('11111111-1111-1111-1111-111111111111', 'opl_free')$$,
  'a package with no tables limit is unlimited');
select is(pg_temp.state(), 'opl_free/done', 'and is chosen');

reset role;
select is(
  (select count(*)::int from public.tables where org_id = '11111111-1111-1111-1111-111111111111' and is_active),
  2, 'the organization still has two active tables (nothing was changed or deleted)');

select * from finish();
rollback;
