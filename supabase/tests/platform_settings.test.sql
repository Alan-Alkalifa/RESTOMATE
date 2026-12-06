-- M1-BE-07: platform settings. No client access, writes only for a platform actor through the
-- server, audited with the value before and after.
begin;
select plan(18);

insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-0000-0000-0000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'set' || n || '@example.test'
from unnest(array['a1', 'a2']) n;
insert into public.platform_admins (user_id) values ('00000000-0000-0000-0000-0000000000a1');

select results_eq(
  $$select key from public.platform_settings
    where key in ('signup_enabled', 'maintenance_banner', 'default_currencies', 'tax_presets') order by key$$,
  array['default_currencies', 'maintenance_banner', 'signup_enabled', 'tax_presets'],
  'the four settings exist after the migrations'
);
-- Known starting values, whatever ran before.
update public.platform_settings set value = 'true' where key = 'signup_enabled';
delete from public.platform_settings where key = 'tax_presets';
create temp table before_count on commit drop as
select count(*)::int as n from public.audit_logs where action = 'platform.setting_updated';
grant select on before_count to service_role;
create function pg_temp.audits() returns int language sql security definer as $$
  select (select count(*)::int from public.audit_logs where action = 'platform.setting_updated') - n from before_count;
$$;
grant execute on function pg_temp.audits() to service_role;

select ok(
  not exists (
    select 1 from unnest(array['anon', 'authenticated']) r, unnest(array['select', 'insert', 'update', 'delete']) p
    where has_table_privilege(r, 'public.platform_settings', p)
  ),
  'no client role may read or write the table'
);
select ok(
  not has_function_privilege('anon', 'public.admin_set_platform_setting(uuid,text,jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.admin_set_platform_setting(uuid,text,jsonb)', 'execute'),
  'nor execute the write'
);
set local role authenticated;
select throws_ok(
  $$select public.admin_set_platform_setting('00000000-0000-0000-0000-0000000000a1', 'signup_enabled', 'false')$$,
  '42501', null, 'a signed-in client is refused, even naming a real admin'
);
reset role;

set local role service_role;
select throws_ok($$select public.admin_set_platform_setting('00000000-0000-0000-0000-0000000000a2', 'signup_enabled', 'false')$$, '42501', 'NOT_PLATFORM_ADMIN', 'the actor must be a platform admin');
select throws_ok($$select public.admin_set_platform_setting('00000000-0000-0000-0000-0000000000a1', 'other', 'false')$$, 'P0001', 'SETTING_UNKNOWN', 'unknown key');
select throws_ok($$select public.admin_set_platform_setting('00000000-0000-0000-0000-0000000000a1', 'signup_enabled', '"no"')$$, 'P0001', 'SETTING_INVALID', 'a string is not the flag');
select throws_ok($$select public.admin_set_platform_setting('00000000-0000-0000-0000-0000000000a1', 'signup_enabled', null)$$, 'P0001', 'SETTING_INVALID', 'no value');
select throws_ok($$select public.admin_set_platform_setting('00000000-0000-0000-0000-0000000000a1', 'tax_presets', '{}')$$, 'P0001', 'SETTING_INVALID', 'a list must be a list');
select is(pg_temp.audits(), 0, 'refused calls leave no audit row');

select lives_ok($$select public.admin_set_platform_setting('00000000-0000-0000-0000-0000000000a1', 'signup_enabled', 'false')$$, 'writes');
select is((select value from public.platform_settings where key = 'signup_enabled'), 'false'::jsonb, 'the new value is stored');
select is((select updated_by from public.platform_settings where key = 'signup_enabled'), '00000000-0000-0000-0000-0000000000a1'::uuid, 'with who wrote it');
select public.admin_set_platform_setting('00000000-0000-0000-0000-0000000000a1', 'signup_enabled', 'false');
select is(pg_temp.audits(), 1, 'one audit row; writing the same value again adds none');
reset role;
select is(
  (select row(actor_id, entity_type, org_id, metadata)::text from public.audit_logs
   where action = 'platform.setting_updated' and entity_id = 'signup_enabled' order by created_at desc limit 1),
  row('00000000-0000-0000-0000-0000000000a1'::uuid, 'platform_setting', null::uuid, '{"before": true, "after": false}'::jsonb)::text,
  'with the actor and the values before and after'
);
set local role service_role;
select lives_ok($$select public.admin_set_platform_setting('00000000-0000-0000-0000-0000000000a1', 'tax_presets', '[{"name": "PB1", "rateBps": 1000, "inclusive": false}]')$$, 'writes a setting that has no row');
select is(pg_temp.audits(), 2, 'audited');
select is(
  (select metadata -> 'before' from public.audit_logs where action = 'platform.setting_updated' and entity_id = 'tax_presets' and actor_id = '00000000-0000-0000-0000-0000000000a1'),
  'null'::jsonb,
  'with no value before'
);
reset role;

select * from finish();
rollback;
