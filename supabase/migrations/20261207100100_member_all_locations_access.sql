-- M2-BE-14 step 2 of 2: use organization_members.all_locations.
--
-- A member with the flag reaches every active location of the org, current and future. Members
-- without it keep reaching only their location_staff rows (Owner and Manager reach everything).
-- location_staff rows are still written for flagged members, for the locations that exist then, so
-- the previous app version keeps listing them.
--
-- Because the flag covers locations that don't exist yet, only an Owner, a Manager or a member who
-- has it may give it or take it away.

-- Does the caller reach every location of the org, including future ones? No API role may execute
-- it: only the definer functions below call it.
create function private.reaches_all_locations(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_members m
    join public.organizations o on o.id = m.org_id
    join public.roles r on r.org_id = m.org_id and r.id = m.role_id
    where m.org_id = p_org_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and o.status = 'active'
      and (r.system_key in ('owner', 'manager') or m.all_locations)
  );
$$;

revoke all on function private.reaches_all_locations(uuid) from public, anon, authenticated, service_role;

create or replace function private.has_location_access(p_org_id uuid, p_location_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    exists (
      select 1
      from public.organization_members m
      join public.organizations o on o.id = m.org_id
      join public.roles r on r.org_id = m.org_id and r.id = m.role_id
      join public.locations l on l.org_id = m.org_id and l.id = p_location_id
      where m.org_id = p_org_id
        and m.user_id = (select auth.uid())
        and m.status = 'active'
        and o.status = 'active'
        and (
          r.system_key in ('owner', 'manager')
          or (m.all_locations and l.is_active)
          or exists (
            select 1 from public.location_staff s
            where s.member_id = m.id and s.location_id = l.id and s.org_id = m.org_id
          )
        )
    ),
    false
  );
$$;

-- As M0-BE-12, and the member takes the invitation's flag (also on reactivation).
create or replace function public.accept_invitation(p_token text)
returns table (joined_org_id uuid, joined_org_slug text, joined_member_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text;
  v_confirmed boolean;
  v_inv public.staff_invitations;
  v_org public.organizations;
  v_member public.organization_members;
  v_member_id uuid;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;

  select lower(btrim(u.email)), u.email_confirmed_at is not null
    into v_email, v_confirmed
  from auth.users u where u.id = v_uid;

  -- One generic code for unknown, used, revoked and expired tokens, and for unconfirmed callers.
  select i.* into v_inv
  from public.staff_invitations i
  where i.token_hash = sha256(convert_to(coalesce(p_token, ''), 'UTF8'))
    and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
  for update;
  if not found or not coalesce(v_confirmed, false) then
    raise exception 'INVITATION_INVALID' using errcode = 'P0001';
  end if;

  select * into v_org from public.organizations where id = v_inv.org_id;
  if v_org.status <> 'active' then
    raise exception 'INVITATION_INVALID' using errcode = 'P0001';
  end if;

  if v_email is null or v_email <> v_inv.email then
    raise exception 'INVITATION_EMAIL_MISMATCH' using errcode = 'P0001';
  end if;

  select * into v_member from public.organization_members m
  where m.org_id = v_inv.org_id and m.user_id = v_uid for update;
  if found and v_member.status = 'active' then
    raise exception 'ALREADY_MEMBER' using errcode = 'P0001';
  end if;

  -- Close the invitation first: the member guards recognize this call by it (see
  -- private.is_accepting_invitation).
  update public.staff_invitations
  set accepted_at = now(), accepted_by = v_uid
  where id = v_inv.id;
  perform set_config('restomate.accepting_invitation', v_inv.id::text, true);

  if v_member.id is not null then
    update public.organization_members
    set role_id = v_inv.role_id, status = 'active', deactivated_at = null,
        all_locations = v_inv.all_locations
    where id = v_member.id;
    v_member_id := v_member.id;
    delete from public.location_staff where member_id = v_member_id;
  else
    insert into public.organization_members (org_id, user_id, role_id, all_locations)
    values (v_inv.org_id, v_uid, v_inv.role_id, v_inv.all_locations)
    returning id into v_member_id;
  end if;

  if v_inv.all_locations then
    insert into public.location_staff (member_id, location_id, org_id)
    select v_member_id, l.id, l.org_id from public.locations l where l.org_id = v_inv.org_id;
  else
    insert into public.location_staff (member_id, location_id, org_id)
    select v_member_id, il.location_id, il.org_id
    from public.staff_invitation_locations il where il.invitation_id = v_inv.id;
  end if;

  perform set_config('restomate.accepting_invitation', '', true);

  perform private.write_audit(v_inv.org_id, 'staff_invitation.accepted', 'staff_invitation', v_inv.id::text,
    jsonb_build_object('member_id', v_member_id, 'role_id', v_inv.role_id));

  return query select v_org.id, v_org.slug, v_member_id;
end;
$$;

-- As M0-BE-30, with the stricter rule for all_locations.
create or replace function private.staff_invitation_location_ids(p_org_id uuid, p_all_locations boolean, p_location_ids uuid[])
returns uuid[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_owner boolean := private.is_org_owner(p_org_id);
  v_ids uuid[];
begin
  if p_all_locations then
    if coalesce(cardinality(array_remove(p_location_ids, null)), 0) > 0 then
      raise exception 'LOCATION_INVALID' using errcode = 'P0001';
    end if;
    if not private.reaches_all_locations(p_org_id) then
      raise exception 'LOCATION_INVALID' using errcode = 'P0001';
    end if;
    return array[]::uuid[];
  end if;

  if p_location_ids is null then
    raise exception 'LOCATION_INVALID' using errcode = 'P0001';
  end if;

  select coalesce(array_agg(distinct x), array[]::uuid[]) into v_ids
  from unnest(p_location_ids) x where x is not null;

  -- An invitation that grants no location is refused: at least one, unless all_locations.
  if cardinality(v_ids) = 0 then
    raise exception 'LOCATION_INVALID' using errcode = 'P0001';
  end if;
  if (select count(*) from public.locations l where l.org_id = p_org_id and l.id = any (v_ids))
     <> cardinality(v_ids) then
    raise exception 'LOCATION_INVALID' using errcode = 'P0001';
  end if;
  if not v_owner and exists (select 1 from unnest(v_ids) x where not private.has_location_access(p_org_id, x)) then
    raise exception 'LOCATION_INVALID' using errcode = 'P0001';
  end if;
  return v_ids;
end;
$$;

-- As M0-BE-12, and the member no longer has "all locations" afterwards.
create or replace function public.set_member_locations(p_member_id uuid, p_location_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_org uuid;
  v_target public.organization_members;
  v_ids uuid[];
  v_caller_owner boolean;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  if p_location_ids is null then
    raise exception 'LOCATION_INVALID' using errcode = 'P0001';
  end if;

  select m.org_id into v_org from public.organization_members m where m.id = p_member_id;
  if v_org is null or not private.has_permission(v_org, 'staff.manage') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  -- Serialize edits of the same member.
  select * into v_target from public.organization_members m where m.id = p_member_id for update;

  v_caller_owner := exists (
    select 1 from public.organization_members m
    join public.roles r on r.org_id = m.org_id and r.id = m.role_id
    where m.org_id = v_org and m.user_id = v_uid and m.status = 'active' and r.system_key = 'owner'
  );

  if not v_caller_owner then
    -- No widening your own reach, and the same rule as the member guards: nobody edits a member
    -- whose role holds permissions they lack (an Owner member only by an Owner).
    if v_target.user_id = v_uid then
      raise exception 'FORBIDDEN' using errcode = '42501';
    end if;
    begin
      perform private.assert_can_assign_role(v_org, v_target.role_id);
    exception when insufficient_privilege then
      raise exception 'FORBIDDEN' using errcode = '42501';
    end;
  end if;

  -- A list replaces "all locations", which also covers future ones: only someone who reaches
  -- those may take it away.
  if v_target.all_locations and not private.reaches_all_locations(v_org) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  select coalesce(array_agg(distinct x), array[]::uuid[]) into v_ids
  from unnest(p_location_ids) x where x is not null;

  if (select count(*) from public.locations l where l.org_id = v_org and l.id = any (v_ids))
     <> coalesce(array_length(v_ids, 1), 0) then
    raise exception 'LOCATION_INVALID' using errcode = 'P0001';
  end if;

  if not v_caller_owner and exists (
    select 1 from unnest(v_ids) x where not private.has_location_access(v_org, x)
  ) then
    -- A caller can only hand out locations they reach themself.
    raise exception 'LOCATION_INVALID' using errcode = 'P0001';
  end if;

  update public.organization_members set all_locations = false
  where id = p_member_id and all_locations;
  if found then
    perform private.write_audit(v_org, 'staff_member.all_locations_revoked', 'member', p_member_id::text,
      jsonb_build_object('member_id', p_member_id));
  end if;

  -- Atomic replace. A caller who isn't an Owner replaces only the part of the list they can reach:
  -- rows for locations outside their reach are left alone.
  delete from public.location_staff s
  where s.member_id = p_member_id and s.location_id <> all (v_ids)
    and (v_caller_owner or private.has_location_access(v_org, s.location_id));
  insert into public.location_staff (member_id, location_id, org_id)
  select p_member_id, l.id, v_org from public.locations l
  where l.org_id = v_org and l.id = any (v_ids)
  on conflict do nothing;
end;
$$;

-- Gives a member all locations, current and future. Same caller rules as set_member_locations:
-- staff.manage in the member's org; unless an Owner, not on yourself, not on a role you couldn't
-- assign, and only if you reach all locations yourself. Errors: UNAUTHENTICATED (28000),
-- FORBIDDEN (42501; also an unknown member or another org's). Idempotent.
create function public.set_member_all_locations(p_member_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_org uuid;
  v_target public.organization_members;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;

  select m.org_id into v_org from public.organization_members m where m.id = p_member_id;
  if v_org is null or not private.has_permission(v_org, 'staff.manage') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  select * into v_target from public.organization_members m where m.id = p_member_id for update;

  if not private.is_org_owner(v_org) then
    if v_target.user_id = v_uid or not private.reaches_all_locations(v_org) then
      raise exception 'FORBIDDEN' using errcode = '42501';
    end if;
    begin
      perform private.assert_can_assign_role(v_org, v_target.role_id);
    exception when insufficient_privilege then
      raise exception 'FORBIDDEN' using errcode = '42501';
    end;
  end if;

  update public.organization_members set all_locations = true
  where id = p_member_id and not all_locations;
  if found then
    perform private.write_audit(v_org, 'staff_member.all_locations_granted', 'member', p_member_id::text,
      jsonb_build_object('member_id', p_member_id));
  end if;

  insert into public.location_staff (member_id, location_id, org_id)
  select p_member_id, l.id, l.org_id from public.locations l where l.org_id = v_org
  on conflict do nothing;
end;
$$;

revoke all on function public.set_member_all_locations(uuid) from public, anon, service_role;
grant execute on function public.set_member_all_locations(uuid) to authenticated;
