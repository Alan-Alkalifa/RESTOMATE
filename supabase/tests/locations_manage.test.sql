-- M2-BE-01: edit, deactivate and reactivate locations.
begin;
select plan(31);

create function pg_temp.uuid_of(n int) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.uid(n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.uuid_of(n), 'role', 'authenticated')::text, true);
$$;
create function pg_temp.org(s text default 'chain') returns uuid language sql as $$
  select id from public.organizations where slug = s;
$$;
create function pg_temp.loc(n text) returns uuid language sql as $$
  select id from public.locations where name = n;
$$;
create function pg_temp.add(s text, n int, k text) returns void language sql as $$
  insert into public.organization_members (org_id, user_id, role_id)
  select pg_temp.org(s), pg_temp.uuid_of(n), id from public.roles where org_id = pg_temp.org(s) and system_key = k;
$$;
create function pg_temp.off(n text) returns void language sql as $$
  select public.set_location_active(pg_temp.org(), pg_temp.loc(n), false, 'Lease ended');
$$;

insert into auth.users (id, email) select pg_temp.uuid_of(n), 'lm' || n || '@example.test' from generate_series(1, 3) n;
insert into public.packages (key, name, max_locations, max_staff) values ('lm_test', 'Locations test', 2, 20);
insert into public.organizations (name, slug) values ('Chain', 'chain'), ('Other', 'other-chain');
insert into public.subscriptions (org_id, package_id, status)
select o.id, p.id, 'active' from public.organizations o, public.packages p
where o.slug in ('chain', 'other-chain') and p.key = 'lm_test';
select pg_temp.add('chain', 1, 'owner');
select pg_temp.add('chain', 2, 'manager');
select pg_temp.add('other-chain', 3, 'owner');
insert into public.locations (org_id, name) values
  (pg_temp.org(), 'North'), (pg_temp.org(), 'South'), (pg_temp.org('other-chain'), 'Elsewhere');

select pg_temp.uid(1);
select lives_ok($$select public.update_location(pg_temp.org(), pg_temp.loc('North'), ' North ', null, null, null, 1100, 500)$$, 'an Owner edits');
select is((select tax_bps || '/' || service_charge_bps from public.locations where name = 'North'), '1100/500', 'the rates are stored');
select throws_ok($$select public.update_location(pg_temp.org(), pg_temp.loc('North'), 'SOUTH')$$, '23505', null, 'active names are unique, ignoring case');
select throws_ok($$select public.update_location(pg_temp.org(), pg_temp.loc('North'), 'North', null, null, 'USD')$$, 'P0001', 'CURRENCY_UNSUPPORTED', 'a currency the platform does not offer');
select throws_ok($$select public.update_location(pg_temp.org(), pg_temp.loc('Elsewhere'), 'Mine')$$, '42501', 'FORBIDDEN', 'another org''s location');
select throws_ok($$select public.update_location(pg_temp.org('other-chain'), pg_temp.loc('Elsewhere'), 'Mine')$$, '42501', 'FORBIDDEN', 'another org');
select throws_ok($$select pg_temp.off('Elsewhere')$$, '42501', 'FORBIDDEN', 'cannot deactivate another org''s location');

select pg_temp.uid(2);
select throws_ok($$select public.update_location(pg_temp.org(), pg_temp.loc('North'), 'North')$$, '42501', 'FORBIDDEN', 'a Manager has no locations.manage');
select throws_ok($$select pg_temp.off('North')$$, '42501', 'FORBIDDEN', 'nor can they deactivate');

select pg_temp.uid(1);
select throws_ok($$select public.set_location_active(pg_temp.org(), pg_temp.loc('South'), false, '  ')$$, 'P0001', 'REASON_INVALID', 'a reason is needed');
select lives_ok($$select pg_temp.off('South')$$, 'deactivate');
select lives_ok($$select pg_temp.off('South')$$, 'twice is fine');
select results_eq(
  $$select actor_id, metadata ->> 'reason' from public.audit_logs where action = 'location.deactivated' and entity_id = pg_temp.loc('South')::text$$,
  $$values (pg_temp.uuid_of(1), 'Lease ended')$$, 'one audit row, with who and why');
select is(public.get_storefront('chain') -> 'locations' @> '[{"name": "South"}]', false, 'the storefront drops it');
select throws_ok($$select pg_temp.off('North')$$, 'P0001', 'LAST_LOCATION', 'the last active location stays');

-- The slot is free again, and the freed name can be reused.
select lives_ok($$select public.create_location(pg_temp.org(), 'East')$$, 'an inactive location does not count');
select throws_ok($$select public.set_location_active(pg_temp.org(), pg_temp.loc('South'), true)$$, 'P0001', 'PLAN_LIMIT:locations', 'reactivating needs a free slot');
select lives_ok($$select pg_temp.off('East')$$, 'free one');
select lives_ok($$select public.set_location_active(pg_temp.org(), pg_temp.loc('South'), true)$$, 'then reactivate');
select is((select count(*)::int from public.audit_logs where action = 'location.reactivated'), 1, 'reactivation is audited');
select lives_ok($$select public.update_location(pg_temp.org(), pg_temp.loc('North'), 'East')$$, 'an inactive name can be taken');

select ok(not has_function_privilege('anon', 'public.set_location_active(uuid,uuid,boolean,text)', 'execute'), 'anon: set_location_active');
select ok(not has_column_privilege('authenticated', 'public.locations', 'is_active', 'update'), 'clients cannot write is_active');
select set_config('request.jwt.claims', '', true);
select throws_ok($$select public.update_location(pg_temp.org(), gen_random_uuid(), 'x')$$, '28000', 'UNAUTHENTICATED', 'needs a user');

-- SMS-T37: tax on the service charge is the default for new locations.
update public.packages set max_locations = 10 where key = 'lm_test';
select pg_temp.uid(3);
select public.create_location(pg_temp.org('other-chain'), 'Defaulted');
select public.create_location(pg_temp.org('other-chain'), 'Nulled', p_tax_on_service => null);
select public.create_location(pg_temp.org('other-chain'), 'Refused', p_tax_on_service => false);
select is((select tax_on_service from public.locations where name = 'Defaulted'), true, 'create_location without the flag');
select is((select tax_on_service from public.locations where name = 'Nulled'), true, 'a null flag is no flag');
select is((select tax_on_service from public.locations where name = 'Refused'), false, 'false is still honoured');
select is((select tax_on_service from public.locations where name = 'Elsewhere'), true, 'so is the column default');
select public.create_organization('Fresh', 'fresh-co');
select is(
  (select l.tax_on_service from public.locations l where l.org_id = pg_temp.org('fresh-co')), true,
  'a new organization''s first location');
update public.locations set tax_on_service = false where org_id = pg_temp.org('fresh-co');
select public.onboarding_save_location(pg_temp.org('fresh-co'), 'Fresh', p_tax_on_service => false);
select is(
  (select l.tax_on_service from public.locations l where l.org_id = pg_temp.org('fresh-co')), false,
  'onboarding keeps an unchecked box');
select public.onboarding_save_location(pg_temp.org('fresh-co'), 'Fresh');
select is(
  (select l.tax_on_service from public.locations l where l.org_id = pg_temp.org('fresh-co')), true,
  'the onboarding step without the flag');

select * from finish();
rollback;
