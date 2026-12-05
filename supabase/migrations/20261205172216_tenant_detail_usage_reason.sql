-- M1-BE-04b: the staff usage on the platform admin's tenant page is the count the staff limit
-- enforces: active members plus open, unexpired invitations.
--
-- A wrapper around private.org_usage (the function private.check_plan_limit counts with), so the
-- two can't drift. Server only: execute is granted to service_role alone. The app calls it after
-- requirePlatformAdmin.
create function public.platform_tenant_staff_usage(p_org_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select private.org_usage(p_org_id, 'staff', true);
$$;

revoke all on function public.platform_tenant_staff_usage(uuid) from public, anon, authenticated;
grant execute on function public.platform_tenant_staff_usage(uuid) to service_role;
