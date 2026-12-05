-- M1-BE-08: the before-user-created hook. Open: nothing changes. Closed: only an address with a
-- pending invitation to an active restaurant. Only Supabase Auth may call it.
begin;
select plan(18);

insert into public.organizations (id, name, slug) values
  ('00000000-0000-0000-0000-0000000000d1', 'Hook Open', 'hook-open'),
  ('00000000-0000-0000-0000-0000000000d2', 'Hook Shut', 'hook-shut');
-- Invitations need a plan with staff seats (M0-BE-11 guards).
insert into public.packages (key, name) values ('test_unlimited', 'Unlimited (test)');
insert into public.subscriptions (org_id, package_id, status)
select o.id, (select id from public.packages where key = 'test_unlimited'), 'active'
from public.organizations o where o.slug in ('hook-open', 'hook-shut');

create function pg_temp.invite(p_org text, p_email text, p_extra text default 'pending') returns void language sql as $$
  insert into public.staff_invitations (org_id, email, role_id, token_hash, created_at, expires_at, accepted_at, revoked_at)
  select r.org_id, p_email, r.id, sha256(convert_to(p_email || p_extra, 'UTF8')),
         case when p_extra = 'expired' then now() - interval '3 days' else now() end,
         case when p_extra = 'expired' then now() - interval '1 day' else now() + interval '7 days' end,
         case when p_extra = 'accepted' then now() end,
         case when p_extra = 'revoked' then now() end
  from public.roles r
  where r.org_id = ('00000000-0000-0000-0000-0000000000' || p_org)::uuid and r.system_key = 'cashier';
$$;
select pg_temp.invite('d1', 'invited@example.test');
select pg_temp.invite('d1', 'expired@example.test', 'expired');
select pg_temp.invite('d1', 'accepted@example.test', 'accepted');
select pg_temp.invite('d1', 'revoked@example.test', 'revoked');
select pg_temp.invite('d2', 'suspended@example.test');
update public.organizations set status = 'suspended' where id = '00000000-0000-0000-0000-0000000000d2';

create function pg_temp.hook(p_email text) returns jsonb language sql as $$
  select private.hook_before_user_created(jsonb_build_object('user', jsonb_build_object('email', p_email)));
$$;
create function pg_temp.refused() returns jsonb language sql immutable as $$
  select '{"error": {"http_code": 403, "message": "signup_closed"}}'::jsonb;
$$;

-- Access
select ok(has_function_privilege('supabase_auth_admin', 'private.hook_before_user_created(jsonb)', 'execute'), 'Supabase Auth may execute the hook');
select ok(has_schema_privilege('supabase_auth_admin', 'private', 'usage'), 'and reach its schema');
select ok(
  not exists (
    select 1 from unnest(array['anon', 'authenticated', 'service_role']) r
    where has_function_privilege(r, 'private.hook_before_user_created(jsonb)', 'execute')
  ),
  'no API role may execute it'
);
select ok(
  (select prosecdef and proconfig @> array['search_path=""'] from pg_proc
   where oid = 'private.hook_before_user_created(jsonb)'::regprocedure),
  'security definer with an empty search_path'
);

-- Signup on: nothing changes
update public.platform_settings set value = 'true' where key = 'signup_enabled';
select is(pg_temp.hook('anyone@example.test'), '{}'::jsonb, 'on: anyone may sign up');
delete from public.platform_settings where key = 'signup_enabled';
select is(pg_temp.hook('anyone@example.test'), '{}'::jsonb, 'no setting row: open');

-- Signup off
insert into public.platform_settings (key, value) values ('signup_enabled', 'false');
select is(pg_temp.hook('anyone@example.test'), pg_temp.refused(), 'off: an uninvited address is refused');
select is(pg_temp.hook('invited@example.test'), '{}'::jsonb, 'off: an invited address may sign up');
select is(pg_temp.hook('  Invited@Example.TEST '), '{}'::jsonb, 'whatever its capitals or spaces');
select is(pg_temp.hook('expired@example.test'), pg_temp.refused(), 'an expired invitation does not count');
select is(pg_temp.hook('accepted@example.test'), pg_temp.refused(), 'nor an accepted one');
select is(pg_temp.hook('revoked@example.test'), pg_temp.refused(), 'nor a revoked one');
select is(pg_temp.hook('suspended@example.test'), pg_temp.refused(), 'nor one from a suspended restaurant');
select is(pg_temp.hook('%@example.test'), pg_temp.refused(), 'the address is compared, not matched as a pattern');
select is(pg_temp.hook(null), pg_temp.refused(), 'no address (phone signup): refused');
select is(private.hook_before_user_created('{}'), pg_temp.refused(), 'an empty event: refused');
update public.platform_settings set value = '"true"' where key = 'signup_enabled';
select is(pg_temp.hook('anyone@example.test'), pg_temp.refused(), 'a stored value that is not true means closed');
select is(pg_temp.hook('invited@example.test'), '{}'::jsonb, 'and invitations still work then');

select * from finish();
rollback;
