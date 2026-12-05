-- M1-BE-05: suspend and reactivate a restaurant, with a reason (PROJECT 5.1.3, 5.1.11).
--
-- Server only: execute is granted to service_role alone. The server action calls it after
-- requirePlatformAdmin and passes that admin's user id, because a service-role request has no
-- auth.uid(); the id is checked against platform_admins here too.
--
-- Nothing else has to change for the effect: every access helper and client function already
-- requires an active organization, and get_storefront answers only "suspended" for the others.
--
-- Errors (message / code): NOT_PLATFORM_ADMIN 42501, STATUS_INVALID, REASON_INVALID,
-- ORG_NOT_FOUND, STATUS_UNCHANGED (all P0001).
create function public.admin_set_org_status(
  p_org_id uuid,
  p_status text,
  p_reason text,
  p_actor_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Whitespace at either end, including tabs and line breaks, is not part of the reason.
  v_reason text := regexp_replace(coalesce(p_reason, ''), '^\s+|\s+$', '', 'g');
  v_current text;
begin
  if not exists (select 1 from public.platform_admins a where a.user_id = p_actor_id) then
    raise exception 'NOT_PLATFORM_ADMIN' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('active', 'suspended') then
    raise exception 'STATUS_INVALID' using errcode = 'P0001';
  end if;
  if char_length(v_reason) not between 3 and 500 then
    raise exception 'REASON_INVALID' using errcode = 'P0001';
  end if;

  -- Locked, so two concurrent calls can't both record the same change.
  select o.status into v_current
  from public.organizations o
  where o.id = p_org_id
  for no key update;
  if not found then
    raise exception 'ORG_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_current = p_status then
    raise exception 'STATUS_UNCHANGED' using errcode = 'P0001';
  end if;

  update public.organizations set status = p_status where id = p_org_id;

  insert into public.audit_logs (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (
    p_org_id,
    p_actor_id,
    case p_status when 'suspended' then 'platform.org_suspended' else 'platform.org_reactivated' end,
    'organization',
    p_org_id::text,
    jsonb_build_object('reason', v_reason)
  );
end;
$$;

revoke all on function public.admin_set_org_status(uuid, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.admin_set_org_status(uuid, text, text, uuid) to service_role;
