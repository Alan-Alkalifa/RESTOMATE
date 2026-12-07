-- M1-BE-08: the signup switch in Supabase Auth itself, so a direct call to /signup is refused too.
--
-- Supabase Auth calls this "before user created" hook for every new account
-- (supabase/config.toml locally; on a hosted project it is switched on in the dashboard).
-- While the platform setting signup_enabled is off, only an address with a pending invitation to
-- an active restaurant may create an account. As in the app: no setting row means open, and any
-- stored value other than true means closed.
--
-- The refusal's message is the stable string 'signup_closed'. If this function fails, Auth refuses
-- the signup.
create function private.hook_before_user_created(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_enabled jsonb;
  v_email text := lower(btrim(coalesce(event -> 'user' ->> 'email', '')));
begin
  select s.value into v_enabled from public.platform_settings s where s.key = 'signup_enabled';
  if v_enabled is null or v_enabled = 'true'::jsonb then
    return '{}'::jsonb;
  end if;

  if v_email <> '' and exists (
    select 1
    from public.staff_invitations i
    join public.organizations o on o.id = i.org_id
    where i.email = v_email
      and i.accepted_at is null
      and i.revoked_at is null
      and i.expires_at > now()
      and o.status = 'active'
  ) then
    return '{}'::jsonb;
  end if;

  return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'signup_closed'));
end;
$$;

-- Only Supabase Auth may call it.
revoke all on function private.hook_before_user_created(jsonb)
  from public, anon, authenticated, service_role;
grant usage on schema private to supabase_auth_admin;
grant execute on function private.hook_before_user_created(jsonb) to supabase_auth_admin;
