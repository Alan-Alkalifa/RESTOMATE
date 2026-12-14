-- M2-BE-14: all-locations members.
begin;
select plan(23);

create function pg_temp.uuid_of(n int) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.uid(n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.uuid_of(n), 'role', 'authenticated')::text, true);
$$;
create function pg_temp.org() returns uuid language sql as $$
  select id from public.organizations where slug = 'all-loc';
$$;
create function pg_temp.role(k text) returns uuid language sql as $$
  select id from public.roles where org_id = pg_temp.org() and (system_key = k or name = k);
$$;
create function pg_temp.member(n int) returns uuid language sql as $$
  select id from public.organization_members where org_id = pg_temp.org() and user_id = pg_temp.uuid_of(n);
$$;
create function pg_temp.flag(n int) returns boolean language sql as $$
  select all_locations from public.organization_members where id = pg_temp.member(n);
$$;
create function pg_temp.loc(n text) returns uuid language sql as $$
  select id from public.locations where org_id = pg_temp.org() and name = n;
$$;
-- The locations user n can read through RLS.
create function pg_temp.sees(n int) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.uid(n);
  set local role authenticated;
  select coalesce(string_agg(name, ',' order by name), '') into v from public.locations;
  reset role;
  return v;
end;
$$;

insert into auth.users (id, email, email_confirmed_at)
select pg_temp.uuid_of(n), 'al' || n || '@example.test', now() from generate_series(1, 5) n;
insert into public.packages (key, name, max_locations, max_staff) values ('al_test', 'All locations test', 10, 20);
insert into public.organizations (name, slug) values ('All Loc', 'all-loc');
insert into public.subscriptions (org_id, package_id, status)
select pg_temp.org(), id, 'active' from public.packages where key = 'al_test';
insert into public.locations (org_id, name) values (pg_temp.org(), 'One'), (pg_temp.org(), 'Two');
insert into public.roles (org_id, name) values (pg_temp.org(), 'Supervisor');
insert into public.role_permissions (role_id, org_id, permission_key)
select pg_temp.role('Supervisor'), pg_temp.org(), k
from unnest(array['staff.manage', 'kitchen.view', 'kitchen.update', 'orders.view']) k;
-- u1 owner, u2 kitchen with an explicit row (an existing member), u4 supervisor with every current
-- location but no flag.
insert into public.organization_members (org_id, user_id, role_id) values
  (pg_temp.org(), pg_temp.uuid_of(1), pg_temp.role('owner')),
  (pg_temp.org(), pg_temp.uuid_of(2), pg_temp.role('kitchen')),
  (pg_temp.org(), pg_temp.uuid_of(4), pg_temp.role('Supervisor'));
insert into public.location_staff (member_id, location_id, org_id)
select pg_temp.member(2), pg_temp.loc('One'), pg_temp.org();
insert into public.location_staff (member_id, location_id, org_id)
select pg_temp.member(4), id, org_id from public.locations where org_id = pg_temp.org();

select is(pg_temp.flag(2), false, 'the flag defaults to false');

-- u3 accepts an all-locations invitation
insert into public.staff_invitations (org_id, email, role_id, token_hash, all_locations, expires_at)
values (pg_temp.org(), 'al3@example.test', pg_temp.role('kitchen'), sha256(convert_to('al-tok', 'UTF8')), true, now() + interval '1 day');
select pg_temp.uid(3);
select lives_ok($$select * from public.accept_invitation('al-tok')$$, 'an all-locations invitation is accepted');
select is(pg_temp.flag(3), true, 'accepting sets the flag');

insert into public.locations (org_id, name) values (pg_temp.org(), 'Later');
select is(pg_temp.sees(3), 'Later,One,Two', 'a flagged member reads a location created after they joined');
select is(pg_temp.sees(2), 'One', 'a member without the flag keeps only their rows');

update public.locations set is_active = false where id = pg_temp.loc('Later');
select is(pg_temp.sees(3), 'One,Two', 'the flag does not reach an inactive location');
update public.locations set is_active = true where id = pg_temp.loc('Later');

-- Who may give or take the flag
select pg_temp.uid(4);
insert into public.location_staff (member_id, location_id, org_id)
select pg_temp.member(4), pg_temp.loc('Later'), pg_temp.org();
select throws_ok($$select public.set_member_all_locations(pg_temp.member(2))$$, '42501', 'FORBIDDEN',
  'reaching every current location is not enough to give the flag');
select throws_ok($$select public.set_member_locations(pg_temp.member(3), array[pg_temp.loc('One')])$$, '42501', 'FORBIDDEN',
  'nor to take it away');
select throws_ok($$select public.create_staff_invitation(pg_temp.org(), 'x@example.test', pg_temp.role('kitchen'), sha256('a'::bytea), true, null)$$,
  'P0001', 'LOCATION_INVALID', 'nor to invite to all locations');
select pg_temp.uid(2);
select throws_ok($$select public.set_member_all_locations(pg_temp.member(2))$$, '42501', 'FORBIDDEN', 'no staff.manage');
select set_config('request.jwt.claims', '', true);
select throws_ok($$select public.set_member_all_locations(pg_temp.member(2))$$, '28000', 'UNAUTHENTICATED', 'needs a user');
select ok(not has_function_privilege('anon', 'public.set_member_all_locations(uuid)', 'execute'), 'anon cannot execute it');
select ok(not has_column_privilege('authenticated', 'public.organization_members', 'all_locations', 'update'),
  'clients cannot write the column');

select pg_temp.uid(1);
select throws_ok($$select public.set_member_all_locations(gen_random_uuid())$$, '42501', 'FORBIDDEN', 'an unknown member');
select lives_ok($$select public.set_member_all_locations(pg_temp.member(2))$$, 'an Owner gives the flag');
select lives_ok($$select public.set_member_all_locations(pg_temp.member(2))$$, 'twice is fine');
select is(pg_temp.sees(2), 'Later,One,Two', 'and the member reaches everything');
select is((select count(*)::int from public.audit_logs
    where action = 'staff_member.all_locations_granted' and entity_id = pg_temp.member(2)::text
      and actor_id = pg_temp.uuid_of(1)), 1, 'granting is audited once, not on the repeat');

select pg_temp.uid(1);
select lives_ok($$select public.set_member_locations(pg_temp.member(2), array[pg_temp.loc('One')])$$, 'an Owner sets a list');
select is(pg_temp.flag(2), false, 'a list turns the flag off');
select is((select count(*)::int from public.audit_logs
    where action = 'staff_member.all_locations_revoked' and entity_id = pg_temp.member(2)::text
      and actor_id = pg_temp.uuid_of(1)), 1, 'and revoking is audited');
select is(pg_temp.sees(2), 'One', 'and narrows the access');

-- Reactivation takes the new invitation's flag
update public.organization_members set status = 'deactivated', deactivated_at = now() where id = pg_temp.member(3);
insert into public.staff_invitations (org_id, email, role_id, token_hash, expires_at)
values (pg_temp.org(), 'al3@example.test', pg_temp.role('kitchen'), sha256(convert_to('al-tok2', 'UTF8')), now() + interval '1 day');
select pg_temp.uid(3);
select * from public.accept_invitation('al-tok2');
select is(pg_temp.flag(3), false, 'reactivation through a list invitation clears the flag');

select * from finish();
rollback;
