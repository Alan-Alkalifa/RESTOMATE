-- M1-BE-02: the onboarding step functions. Permissions, order, resume, double submit, plan choice
-- and trial, and that a failed step changes nothing.
begin;
select plan(42);

-- 1 owner1, 2 manager1, 3 owner2, 4 owner3 (suspended org)
insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'onb' || n || '@example.test'
from generate_series(1, 4) n;

insert into public.organizations (id, name, slug) values
  ('11111111-1111-1111-1111-111111111111', 'One', 'onb-one'),
  ('22222222-2222-2222-2222-222222222222', 'Two', 'onb-two'),
  ('33333333-3333-3333-3333-333333333333', 'Three', 'onb-three');

insert into public.packages (key, name, trial_days, max_locations, max_staff, is_public, is_active) values
  ('onb_big', 'Big', 30, 3, 10, true, true),
  ('onb_tiny', 'Tiny', 30, 1, 1, true, true),
  ('onb_hidden', 'Hidden', 30, null, null, false, true),
  ('onb_gone', 'Gone', 30, null, null, true, false),
  ('onb_notrial', 'No trial', 0, null, null, true, true);

-- The trial create_organization would have started, three days ago.
insert into public.subscriptions (org_id, package_id, status, trial_ends_at, current_period_start, current_period_end)
select o.id, p.id, 'trialing', now() + interval '11 days', now() - interval '3 days', now() + interval '11 days'
from public.organizations o, public.packages p
where o.slug like 'onb-%' and p.is_default;

insert into public.organization_members (org_id, user_id, role_id)
select r.org_id, ('00000000-0000-0000-0000-0000000000' || lpad(v.n::text, 2, '0'))::uuid, r.id
from (values
  ('11111111-1111-1111-1111-111111111111'::uuid, 1, 'owner'),
  ('11111111-1111-1111-1111-111111111111'::uuid, 2, 'manager'),
  ('22222222-2222-2222-2222-222222222222'::uuid, 3, 'owner'),
  ('33333333-3333-3333-3333-333333333333'::uuid, 4, 'owner')
) v(org_id, n, key)
join public.roles r on r.org_id = v.org_id and r.system_key = v.key;

insert into public.locations (org_id, name)
select id, name from public.organizations where slug like 'onb-%';
update public.organizations set status = 'suspended' where slug = 'onb-three';

create function pg_temp.act_as(p_user int) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-0000000000' || lpad(p_user::text, 2, '0'), 'role', 'authenticated')::text,
    true);
$$;
grant execute on function pg_temp.act_as(int) to authenticated;

create function pg_temp.step(p_slug text) returns text language sql security definer as $$
  select onboarding_step from public.organizations where slug = p_slug;
$$;
grant execute on function pg_temp.step(text) to authenticated;

select ok(
  not has_function_privilege('anon', 'public.onboarding_save_location(uuid,text,text,text,text,integer,integer,boolean,boolean)', 'execute')
  and not has_function_privilege('anon', 'public.onboarding_save_branding(uuid,text,text,text,boolean)', 'execute')
  and not has_function_privilege('anon', 'public.onboarding_complete(uuid,text)', 'execute'),
  'anon can execute none of them'
);

set local role authenticated;

-- Order and permissions
select pg_temp.act_as(1);
select throws_ok($$select * from public.onboarding_save_branding('11111111-1111-1111-1111-111111111111')$$,
  'P0001', 'ONBOARDING_STEP', 'branding waits for the location');
select throws_ok($$select * from public.onboarding_complete('11111111-1111-1111-1111-111111111111')$$,
  'P0001', 'ONBOARDING_STEP', 'the plan waits for the location');

select pg_temp.act_as(2);
select throws_ok($$select * from public.onboarding_save_location('11111111-1111-1111-1111-111111111111', 'X')$$,
  '42501', 'FORBIDDEN', 'a manager has no locations.manage');
select pg_temp.act_as(3);
select throws_ok($$select * from public.onboarding_save_location('11111111-1111-1111-1111-111111111111', 'X')$$,
  '42501', 'FORBIDDEN', 'another tenant''s owner: location');
select throws_ok($$select * from public.onboarding_save_branding('11111111-1111-1111-1111-111111111111', null, null, null, true)$$,
  '42501', 'FORBIDDEN', 'another tenant''s owner: branding');
select throws_ok($$select * from public.onboarding_complete('11111111-1111-1111-1111-111111111111')$$,
  '42501', 'FORBIDDEN', 'another tenant''s owner: plan');
select pg_temp.act_as(4);
select throws_ok($$select * from public.onboarding_save_location('33333333-3333-3333-3333-333333333333', 'X')$$,
  '42501', 'FORBIDDEN', 'a suspended organization');

-- Location
select pg_temp.act_as(1);
select throws_ok($$select * from public.onboarding_save_location('11111111-1111-1111-1111-111111111111', 'Pusat', null, 'US/Eastern')$$,
  '22023', 'invalid timezone', 'a bad timezone fails');
select is(pg_temp.step('onb-one'), 'location', 'and the step did not move');
select results_eq(
  $$select current_step from public.onboarding_save_location('11111111-1111-1111-1111-111111111111', 'Pusat', 'Jl. Satu', null, null, 1100)$$,
  $$values ('branding'::text)$$, 'saving the location moves to branding');
select results_eq(
  $$select current_step from public.onboarding_save_location('11111111-1111-1111-1111-111111111111', 'Pusat', 'Jl. Satu', null, null, 1100)$$,
  $$values ('branding'::text)$$, 'a double submit stays there');
select results_eq(
  $$select name, tax_bps from public.locations where org_id = '11111111-1111-1111-1111-111111111111'$$,
  $$values ('Pusat'::text, 1100)$$, 'one location, edited');

-- Branding
select throws_ok($$select * from public.onboarding_save_branding('11111111-1111-1111-1111-111111111111', 'red')$$,
  '23514', null, 'a bad color fails');
select throws_ok($$select * from public.onboarding_save_branding('11111111-1111-1111-1111-111111111111', null, null, '22222222-2222-2222-2222-222222222222/a.png')$$,
  '23514', null, 'another organization''s logo folder fails');
select is(pg_temp.step('onb-one'), 'branding', 'and the step did not move');

select pg_temp.act_as(2);
select results_eq(
  $$select current_step, previous_logo_path from public.onboarding_save_branding('11111111-1111-1111-1111-111111111111', '#112233', '#445566', '11111111-1111-1111-1111-111111111111/a.png')$$,
  $$values ('plan'::text, null::text)$$, 'a manager saves branding, and the step moves to plan');
select results_eq(
  $$select current_step, previous_logo_path from public.onboarding_save_branding('11111111-1111-1111-1111-111111111111', '#112233', null, '11111111-1111-1111-1111-111111111111/b.png')$$,
  $$values ('plan'::text, '11111111-1111-1111-1111-111111111111/a.png'::text)$$, 'a new logo reports the old one');
select results_eq(
  $$select current_step, previous_logo_path from public.onboarding_save_branding('11111111-1111-1111-1111-111111111111', null, null, null, true)$$,
  $$values ('plan'::text, null::text)$$, 'skip');
select results_eq(
  $$select brand_primary, brand_accent, logo_path from public.organizations where id = '11111111-1111-1111-1111-111111111111'$$,
  $$values ('#112233'::text, null::text, '11111111-1111-1111-1111-111111111111/b.png'::text)$$,
  'skip keeps what is stored; a null color cleared the accent');

-- Plan: refusals change nothing
select throws_ok($$select * from public.onboarding_complete('11111111-1111-1111-1111-111111111111')$$,
  '42501', 'FORBIDDEN', 'a manager has no billing.manage');
select pg_temp.act_as(1);
select throws_ok($$select * from public.onboarding_complete('11111111-1111-1111-1111-111111111111', 'onb_hidden')$$,
  'P0001', 'PACKAGE_UNAVAILABLE', 'a private package');
select throws_ok($$select * from public.onboarding_complete('11111111-1111-1111-1111-111111111111', 'onb_gone')$$,
  'P0001', 'PACKAGE_UNAVAILABLE', 'an archived package');
select throws_ok($$select * from public.onboarding_complete('11111111-1111-1111-1111-111111111111', 'onb_notrial')$$,
  'P0001', 'PACKAGE_NO_TRIAL', 'a package without a trial');
select throws_ok($$select * from public.onboarding_complete('11111111-1111-1111-1111-111111111111', 'onb_tiny')$$,
  'P0001', 'PLAN_LIMIT:staff', 'a package too small for the two members');
select is(pg_temp.step('onb-one'), 'plan', 'still at plan');
reset role;
select results_eq(
  $$select p.is_default, s.status from public.subscriptions s join public.packages p on p.id = s.package_id
    where s.org_id = '11111111-1111-1111-1111-111111111111'$$,
  $$values (true, 'trialing'::text)$$, 'the subscription is untouched');
set local role authenticated;
select pg_temp.act_as(1);

-- Named explicitly, the current package is refused too when it has no trial.
reset role;
update public.packages set trial_days = 0 where is_default;
set local role authenticated;
select pg_temp.act_as(1);
select throws_ok(
  $$select * from public.onboarding_complete('11111111-1111-1111-1111-111111111111', 'trial')$$,
  'P0001', 'PACKAGE_NO_TRIAL', 'the current package without a trial, named');
reset role;
update public.packages set trial_days = 14 where is_default;
set local role authenticated;
select pg_temp.act_as(1);

-- Plan: choose
select results_eq(
  $$select chosen_package_key, trial_end = now() + interval '27 days', completed_at = now()
    from public.onboarding_complete('11111111-1111-1111-1111-111111111111', 'onb_big')$$,
  $$values ('onb_big'::text, true, true)$$, 'the trial moves to the package, counted from its start');
select is(pg_temp.step('onb-one'), 'done', 'onboarding is done');
select results_eq(
  $$select chosen_package_key, trial_end = now() + interval '27 days'
    from public.onboarding_complete('11111111-1111-1111-1111-111111111111', 'onb_big')$$,
  $$values ('onb_big'::text, true)$$, 'a double submit answers the same');
select results_eq(
  $$select chosen_package_key from public.onboarding_complete('11111111-1111-1111-1111-111111111111')$$,
  $$values ('onb_big'::text)$$, 'so does a repeat without a package');
select throws_ok($$select * from public.onboarding_complete('11111111-1111-1111-1111-111111111111', 'onb_tiny')$$,
  'P0001', 'ONBOARDING_COMPLETE', 'no other plan after completion');
select results_eq(
  $$select current_step from public.onboarding_save_location('11111111-1111-1111-1111-111111111111', 'Pusat 2')$$,
  $$values ('done'::text)$$, 'saving an earlier step never moves back');
reset role;
select is((select count(*)::int from public.subscriptions where org_id = '11111111-1111-1111-1111-111111111111'), 1,
  'one subscription');
select is((select count(*)::int from public.audit_logs where org_id = '11111111-1111-1111-1111-111111111111' and action = 'subscription.plan_chosen'), 1,
  'the choice is audited once');
select is((select count(*)::int from public.audit_logs where org_id = '11111111-1111-1111-1111-111111111111' and action = 'organization.onboarding_completed'), 1,
  'completion is audited once');

-- Keeping the default trial
set local role authenticated;
select pg_temp.act_as(3);
select lives_ok($$select * from public.onboarding_save_location('22222222-2222-2222-2222-222222222222', 'Two')$$, 'org two: location');
select lives_ok($$select * from public.onboarding_save_branding('22222222-2222-2222-2222-222222222222', null, null, null, true)$$, 'org two: skip branding');
select results_eq(
  $$select trial_end = now() + interval '11 days' from public.onboarding_complete('22222222-2222-2222-2222-222222222222')$$,
  $$values (true)$$, 'no package: the default trial is kept as it is');
select is(pg_temp.step('onb-two'), 'done', 'org two is done');
reset role;
select is((select count(*)::int from public.audit_logs where org_id = '22222222-2222-2222-2222-222222222222' and action = 'subscription.plan_chosen'), 0,
  'no plan change was recorded');

select * from finish();
rollback;
