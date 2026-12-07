-- M1-BE-13: location isolation; create_location and save_first_location permission, plan limit,
-- rate ranges, idempotency and audit.
begin;
select plan(44);

-- ---------------------------------------------------------------------------------------------
-- Fixture: two organizations on a package that allows two locations.
-- ---------------------------------------------------------------------------------------------
insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'loc' || n || '@example.test'
from generate_series(1, 4) n;
-- 1 owner1, 2 manager1, 3 owner2, 4 non-member

insert into public.organizations (id, name, slug, timezone) values
  ('11111111-1111-1111-1111-111111111111', 'One', 'loc-one', 'Asia/Makassar'),
  ('22222222-2222-2222-2222-222222222222', 'Two', 'loc-two', 'Asia/Jakarta');

insert into public.packages (key, name, max_locations) values ('test_two_locations', 'Two (test)', 2);
insert into public.subscriptions (org_id, package_id, status)
select o.id, p.id, 'active'
from public.organizations o, public.packages p
where o.slug in ('loc-one', 'loc-two') and p.key = 'test_two_locations';

insert into public.organization_members (org_id, user_id, role_id)
select r.org_id, ('00000000-0000-0000-0000-0000000000' || lpad(v.n::text, 2, '0'))::uuid, r.id
from (values
  ('11111111-1111-1111-1111-111111111111'::uuid, 1, 'owner'),
  ('11111111-1111-1111-1111-111111111111'::uuid, 2, 'manager'),
  ('22222222-2222-2222-2222-222222222222'::uuid, 3, 'owner')
) v(org_id, n, key)
join public.roles r on r.org_id = v.org_id and r.system_key = v.key;

create function pg_temp.act_as(p_user int) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-0000000000' || lpad(p_user::text, 2, '0'), 'role', 'authenticated')::text,
    true);
$$;
grant execute on function pg_temp.act_as(int) to authenticated;

select ok(
  not has_function_privilege('anon', 'public.create_location(uuid,text,text,text,text,integer,integer,boolean,boolean)', 'execute'),
  'anon cannot execute create_location'
);

-- ---------------------------------------------------------------------------------------------
-- Create
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as(1);
select lives_ok(
  $$select public.create_location('11111111-1111-1111-1111-111111111111', '  Central  ', '  ', null, null, 1100, 500, true, false)$$,
  'owner creates a location'
);
select results_eq(
  $$select name, address, timezone, currency, tax_bps, service_charge_bps, tax_on_service, tax_inclusive, is_active
    from public.locations$$,
  $$values ('Central', null::text, 'Asia/Makassar', 'IDR', 1100, 500, true, false, true)$$,
  'trimmed, with the org''s timezone and currency, and active'
);

-- Rates and other values the database refuses.
select throws_ok($$select public.create_location('11111111-1111-1111-1111-111111111111', 'x', null, null, null, 10001, 0)$$, '23514', null, 'tax above 100% refused');
select throws_ok($$select public.create_location('11111111-1111-1111-1111-111111111111', 'x', null, null, null, -1, 0)$$, '23514', null, 'negative tax refused');
select throws_ok($$select public.create_location('11111111-1111-1111-1111-111111111111', 'x', null, null, null, 0, 10001)$$, '23514', null, 'service charge above 100% refused');
select throws_ok($$select public.create_location('11111111-1111-1111-1111-111111111111', 'x', null, null, null, 0, -1)$$, '23514', null, 'negative service charge refused');
select throws_ok($$select public.create_location('11111111-1111-1111-1111-111111111111', '   ')$$, 'P0001', 'NAME_INVALID', 'blank name refused');
select throws_ok($$select public.create_location('11111111-1111-1111-1111-111111111111', repeat('a', 121))$$, 'P0001', 'NAME_INVALID', 'long name refused');
select throws_ok($$select public.create_location('11111111-1111-1111-1111-111111111111', 'x', repeat('a', 501))$$, '23514', null, 'long address refused');
select throws_ok($$select public.create_location('11111111-1111-1111-1111-111111111111', 'x', null, 'UTC+7')$$, '22023', 'invalid timezone', 'non-IANA timezone refused');
select throws_ok($$select public.create_location('11111111-1111-1111-1111-111111111111', 'x', null, null, 'rupiah')$$, '23514', null, 'bad currency refused');
select throws_ok($$select public.create_location('22222222-2222-2222-2222-222222222222', 'x')$$, '42501', 'FORBIDDEN', 'cannot create in another org');

select lives_ok(
  $$select public.create_location('11111111-1111-1111-1111-111111111111', 'Harbor', 'Jl. Contoh 1', 'Asia/Jayapura', 'IDR', 0, 10000, false, true)$$,
  'second location, up to the limit'
);
select throws_ok(
  $$select public.create_location('11111111-1111-1111-1111-111111111111', 'Third')$$,
  'P0001', 'PLAN_LIMIT:locations', 'past max_locations refused'
);

-- A direct write is not a way around the function.
select throws_ok($$insert into public.locations (org_id, name) values ('11111111-1111-1111-1111-111111111111', 'direct')$$, '42501', null, 'no direct insert');
select throws_ok($$update public.locations set tax_bps = 1$$, '42501', null, 'no direct update');

select pg_temp.act_as(2);
select throws_ok($$select public.create_location('11111111-1111-1111-1111-111111111111', 'x')$$, '42501', 'FORBIDDEN', 'manager lacks locations.manage');
select pg_temp.act_as(4);
select throws_ok($$select public.create_location('11111111-1111-1111-1111-111111111111', 'x')$$, '42501', 'FORBIDDEN', 'non-member refused');
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$select public.create_location('11111111-1111-1111-1111-111111111111', 'x')$$, '28000', 'UNAUTHENTICATED', 'no user refused');

-- ---------------------------------------------------------------------------------------------
-- Isolation
-- ---------------------------------------------------------------------------------------------
select pg_temp.act_as(3);
select is_empty($$select 1 from public.locations where org_id = '11111111-1111-1111-1111-111111111111'$$, 'org two''s owner sees none of org one''s locations');
select lives_ok($$select public.create_location('22222222-2222-2222-2222-222222222222', 'Other')$$, 'org two has its own limit');
select results_eq($$select name from public.locations$$, array['Other'], 'and sees only its own');
select pg_temp.act_as(1);
select results_eq($$select name from public.locations order by name$$, array['Central', 'Harbor'], 'org one sees only its own');
select pg_temp.act_as(4);
select is_empty($$select 1 from public.locations$$, 'non-member sees nothing');
reset role;

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$select 1 from public.locations$$, '42501', null, 'anon cannot read locations');
reset role;

-- ---------------------------------------------------------------------------------------------
-- Audit, and a suspended organization
-- ---------------------------------------------------------------------------------------------
select is(
  (select count(*)::int from public.audit_logs a
   join public.locations l on l.id::text = a.entity_id and l.org_id = a.org_id
   where a.action = 'location.created' and a.entity_type = 'location'
     and a.org_id = '11111111-1111-1111-1111-111111111111'
     and a.actor_id = '00000000-0000-0000-0000-000000000001'),
  2, 'one audit row per created location, with the actor'
);
select is(
  (select count(*)::int from public.audit_logs where action = 'location.created' and org_id = '11111111-1111-1111-1111-111111111111'),
  2, 'refused calls left no audit row'
);
select is((select count(*)::int from public.locations where org_id = '11111111-1111-1111-1111-111111111111'), 2, 'and no location');

update public.organizations set status = 'suspended' where slug = 'loc-two';
set local role authenticated;
select pg_temp.act_as(3);
select throws_ok($$select public.create_location('22222222-2222-2222-2222-222222222222', 'x')$$, '42501', 'FORBIDDEN', 'suspended org refused');
reset role;

-- ---------------------------------------------------------------------------------------------
-- save_first_location. Org three starts like a new restaurant: one location, a limit of one.
-- ---------------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '', true); -- fixtures run with no acting user
insert into public.organizations (id, name, slug) values
  ('33333333-3333-3333-3333-333333333333', 'Three', 'loc-three'),
  ('44444444-4444-4444-4444-444444444444', 'Four', 'loc-four');
insert into public.packages (key, name, max_locations) values ('test_one_location', 'One (test)', 1);
insert into public.subscriptions (org_id, package_id, status)
select o.id, p.id, 'active' from public.organizations o, public.packages p
where o.slug in ('loc-three', 'loc-four') and p.key = 'test_one_location';
insert into public.organization_members (org_id, user_id, role_id)
select r.org_id, '00000000-0000-0000-0000-000000000004'::uuid, r.id
from public.roles r
where r.org_id in ('33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444')
  and r.system_key = 'owner';
insert into public.locations (id, org_id, name) values
  ('33333333-0000-0000-0000-000000000001', '33333333-3333-3333-3333-333333333333', 'Three');

set local role authenticated;
select pg_temp.act_as(4);
select is(
  public.save_first_location('33333333-3333-3333-3333-333333333333', 'Pusat', 'Jl. 1', 'Asia/Makassar', 'IDR', 1000, 500, true, false),
  '33333333-0000-0000-0000-000000000001'::uuid,
  'edits the existing first location at the plan limit'
);
select lives_ok(
  $$select public.save_first_location('33333333-3333-3333-3333-333333333333', 'Pusat', 'Jl. 1', 'Asia/Makassar', 'IDR', 1000, 500, true, false)$$,
  'saving the same values again'
);
select lives_ok(
  $$select public.save_first_location('33333333-3333-3333-3333-333333333333', 'Pusat Baru', null, null, null, 1100, 0, false, true)$$,
  'saving new values'
);
select results_eq(
  $$select name, address, timezone, currency, tax_bps, service_charge_bps, tax_on_service, tax_inclusive
    from public.locations where org_id = '33333333-3333-3333-3333-333333333333'$$,
  $$values ('Pusat Baru', null::text, 'Asia/Makassar', 'IDR', 1100, 0, false, true)$$,
  'exactly one location with the latest values; timezone kept'
);
select lives_ok($$select public.save_first_location('44444444-4444-4444-4444-444444444444', 'First')$$, 'creates it when there is none');
select lives_ok($$select public.save_first_location('44444444-4444-4444-4444-444444444444', 'First again')$$, 'and then edits it');
select results_eq(
  $$select name from public.locations where org_id = '44444444-4444-4444-4444-444444444444'$$,
  array['First again'],
  'never a second location'
);
select throws_ok($$select public.save_first_location('33333333-3333-3333-3333-333333333333', 'x', null, null, null, 10001)$$, '23514', null, 'save refuses a tax out of range');
select throws_ok($$select public.save_first_location('33333333-3333-3333-3333-333333333333', 'x', null, null, null, 0, -1)$$, '23514', null, 'save refuses a negative service charge');
select pg_temp.act_as(1);
select throws_ok($$select public.save_first_location('33333333-3333-3333-3333-333333333333', 'Stolen')$$, '42501', 'FORBIDDEN', 'another org''s owner cannot change it');
select pg_temp.act_as(2);
select throws_ok($$select public.save_first_location('11111111-1111-1111-1111-111111111111', 'x')$$, '42501', 'FORBIDDEN', 'manager cannot save');
reset role;
select is(
  (select array_agg(action order by action) from public.audit_logs
   where entity_type = 'location' and org_id = '33333333-3333-3333-3333-333333333333'),
  array['location.updated', 'location.updated'],
  'one audit row per real change, none for a repeat or a refusal'
);
select is(
  (select array_agg(action order by action) from public.audit_logs
   where entity_type = 'location' and org_id = '44444444-4444-4444-4444-444444444444'),
  array['location.created', 'location.updated'],
  'creation and edit are audited'
);
select ok(
  not has_function_privilege('anon', 'public.save_first_location(uuid,text,text,text,text,integer,integer,boolean,boolean)', 'execute'),
  'anon cannot execute save_first_location'
);

select * from finish();
rollback;
