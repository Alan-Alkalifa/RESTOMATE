-- M1-BE-07: the platform settings (PROJECT 5.1.10), their starting values and the audited write.
--
-- platform_settings stays deny by default: only the server reads it, with the service role. Writes
-- from the app go through admin_set_platform_setting, which records the value before and after.
-- The values are validated by the application's schema; the checks here only keep a wrong key or a
-- wrongly typed value (which the signup check depends on) out.

insert into public.platform_settings (key, value) values
  ('signup_enabled', 'true'),
  ('maintenance_banner', '{"enabled": false, "level": "info", "message": {"en": "", "id": ""}}'),
  ('default_currencies', '["IDR"]'),
  ('tax_presets', '[]')
on conflict (key) do nothing;

-- Errors (message / code): NOT_PLATFORM_ADMIN 42501, SETTING_UNKNOWN, SETTING_INVALID (P0001).
create function public.admin_set_platform_setting(p_actor_id uuid, p_key text, p_value jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type text;
  v_before jsonb;
begin
  perform private.assert_platform_actor(p_actor_id);
  v_type := case p_key
    when 'signup_enabled' then 'boolean'
    when 'maintenance_banner' then 'object'
    when 'default_currencies' then 'array'
    when 'tax_presets' then 'array'
  end;
  if v_type is null then
    raise exception 'SETTING_UNKNOWN' using errcode = 'P0001';
  end if;
  if p_value is null or jsonb_typeof(p_value) <> v_type then
    raise exception 'SETTING_INVALID' using errcode = 'P0001';
  end if;

  -- One writer per setting at a time, also when the row does not exist yet.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('public.platform_settings.' || p_key));
  select s.value into v_before from public.platform_settings s where s.key = p_key;
  if v_before = p_value then
    return;
  end if;

  insert into public.platform_settings (key, value, updated_by)
  values (p_key, p_value, p_actor_id)
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (p_actor_id, 'platform.setting_updated', 'platform_setting', p_key,
          jsonb_build_object('before', v_before, 'after', p_value));
end;
$$;

revoke all on function public.admin_set_platform_setting(uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.admin_set_platform_setting(uuid, text, jsonb) to service_role;
