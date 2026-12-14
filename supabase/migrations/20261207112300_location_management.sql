-- M2-BE-01: edit and deactivate locations. Shape for callers: docs/contracts/locations.md.
--
-- Locations are never deleted (no role has delete). A deactivated one keeps its member and
-- invitation links, leaves the storefront and all-locations access, and frees a plan slot.

-- Active names are unique per organization, ignoring case. Any duplicate that exists already gets
-- a short id suffix, so the index can be built; the oldest keeps its name.
update public.locations l
set name = left(l.name, 111) || ' ' || left(l.id::text, 8)
from (
  select id, row_number() over (partition by org_id, lower(name) order by created_at, id) as n
  from public.locations where is_active
) d
where d.id = l.id and d.n > 1;

create unique index locations_active_name_key on public.locations (org_id, lower(name)) where is_active;

-- The plan counts active locations only.
create or replace function private.org_usage(p_org_id uuid, p_key text, p_count_invitations boolean default false)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if p_key = 'locations' then
    select count(*) into v_count from public.locations where org_id = p_org_id and is_active;
  elsif p_key = 'staff' then
    select count(*) into v_count from public.organization_members where org_id = p_org_id and status = 'active';
    if p_count_invitations then
      v_count := v_count + (
        select count(*) from public.staff_invitations i
        where i.org_id = p_org_id and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
      );
    end if;
  else
    raise exception 'usage for % is not available yet', p_key using errcode = '0A000';
  end if;
  return v_count;
end;
$$;

-- Reactivating takes a slot again, and an organization keeps at least one active location.
create function private.guard_location_active()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- The lock the plan check takes: two calls can't both pass either rule.
  perform 1 from public.organizations where id = new.org_id for no key update;
  if new.is_active then
    perform private.check_plan_limit(new.org_id, 'locations');
  elsif not exists (
    select 1 from public.locations l where l.org_id = new.org_id and l.id <> new.id and l.is_active
  ) then
    raise exception 'LAST_LOCATION' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger locations_guard_active
  before update of is_active on public.locations
  for each row when (old.is_active is distinct from new.is_active)
  execute function private.guard_location_active();

-- A new currency must be one the platform offers (platform_settings.default_currencies). A value
-- that isn't a currency code at all is left to the column check.
create function private.guard_location_currency()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (tg_op = 'INSERT' or new.currency is distinct from old.currency)
     and new.currency ~ '^[A-Z]{3}$'
     and not coalesce(
       (select s.value from public.platform_settings s where s.key = 'default_currencies'),
       '["IDR"]'::jsonb
     ) ? new.currency
  then
    raise exception 'CURRENCY_UNSUPPORTED' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger locations_guard_currency
  before insert or update of currency on public.locations
  for each row execute function private.guard_location_currency();

revoke all on function private.guard_location_active() from public, anon, authenticated, service_role;
revoke all on function private.guard_location_currency() from public, anon, authenticated, service_role;

-- A member with all locations reaches active ones only.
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
          or case
            -- The flag decides alone: rows kept from before don't reopen an inactive location.
            when m.all_locations then l.is_active
            else exists (
              select 1 from public.location_staff s
              where s.member_id = m.id and s.location_id = l.id and s.org_id = m.org_id
            )
          end
        )
    ),
    false
  );
$$;

-- The public site lists active locations only.
create or replace function public.get_storefront(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when o.status <> 'active' then jsonb_build_object('slug', o.slug, 'suspended', true)
    else jsonb_build_object(
      'slug', o.slug,
      'suspended', false,
      'name', o.name,
      'logo_url', b.logo_url,
      'locations', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', l.id, 'name', l.name, 'address', l.address, 'timezone', l.timezone,
          'currency', l.currency, 'tax_bps', l.tax_bps, 'service_charge_bps', l.service_charge_bps,
          'tax_on_service', l.tax_on_service) order by l.created_at, l.id)
        from public.locations l where l.org_id = o.id and l.is_active
      ), '[]'::jsonb)
    )
  end
  from public.organizations o
  left join public.org_branding b on b.org_id = o.id
  where o.slug = lower(btrim(coalesce(p_slug, '')));
$$;

-- Replaces every field with what is sent; a null timezone or currency keeps the stored value.
-- A location that is unknown or in another organization is FORBIDDEN, like a missing permission.
create function public.update_location(
  p_org_id uuid,
  p_location_id uuid,
  p_name text,
  p_address text default null,
  p_timezone text default null,
  p_currency text default null,
  p_tax_bps integer default 0,
  p_service_charge_bps integer default 0,
  p_tax_on_service boolean default false,
  p_tax_inclusive boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_address text := nullif(btrim(coalesce(p_address, '')), '');
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  if not private.has_permission(p_org_id, 'locations.manage') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  perform 1 from public.locations l where l.id = p_location_id and l.org_id = p_org_id for update;
  if not found then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if char_length(v_name) not between 1 and 120 then
    raise exception 'NAME_INVALID' using errcode = 'P0001';
  end if;

  update public.locations l
  set name = v_name,
      address = v_address,
      timezone = coalesce(p_timezone, l.timezone),
      currency = coalesce(p_currency, l.currency),
      tax_bps = coalesce(p_tax_bps, 0),
      service_charge_bps = coalesce(p_service_charge_bps, 0),
      tax_on_service = coalesce(p_tax_on_service, false),
      tax_inclusive = coalesce(p_tax_inclusive, false)
  where l.id = p_location_id
    and (l.name, l.address, l.timezone, l.currency, l.tax_bps, l.service_charge_bps,
         l.tax_on_service, l.tax_inclusive)
      is distinct from
        (v_name, v_address, coalesce(p_timezone, l.timezone), coalesce(p_currency, l.currency),
         coalesce(p_tax_bps, 0), coalesce(p_service_charge_bps, 0),
         coalesce(p_tax_on_service, false), coalesce(p_tax_inclusive, false));

  if found then
    perform private.write_audit(p_org_id, 'location.updated', 'location', p_location_id::text, '{}'::jsonb);
  end if;
end;
$$;

-- Deactivate (with a reason of 3 to 500 characters, kept in the audit row) or reactivate. Asking
-- for the state it already has changes nothing.
create function public.set_location_active(
  p_org_id uuid,
  p_location_id uuid,
  p_active boolean,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := regexp_replace(coalesce(p_reason, ''), '^\s+|\s+$', '', 'g');
  v_active boolean;
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  if not private.has_permission(p_org_id, 'locations.manage') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_active is null then
    raise exception 'STATUS_INVALID' using errcode = 'P0001';
  end if;

  -- Organization first, then the location: the same order as the trigger and the plan check.
  perform 1 from public.organizations o where o.id = p_org_id for no key update;
  select l.is_active into v_active
  from public.locations l where l.id = p_location_id and l.org_id = p_org_id for update;
  if not found then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if v_active = p_active then
    return;
  end if;
  if not p_active and char_length(v_reason) not between 3 and 500 then
    raise exception 'REASON_INVALID' using errcode = 'P0001';
  end if;

  update public.locations set is_active = p_active where id = p_location_id;

  perform private.write_audit(
    p_org_id,
    case when p_active then 'location.reactivated' else 'location.deactivated' end,
    'location',
    p_location_id::text,
    case when p_active then '{}'::jsonb else jsonb_build_object('reason', v_reason) end
  );
end;
$$;

revoke all on function public.update_location(uuid, uuid, text, text, text, text, integer, integer, boolean, boolean)
  from public, anon, service_role;
grant execute on function public.update_location(uuid, uuid, text, text, text, text, integer, integer, boolean, boolean)
  to authenticated;
revoke all on function public.set_location_active(uuid, uuid, boolean, text) from public, anon, service_role;
grant execute on function public.set_location_active(uuid, uuid, boolean, text) to authenticated;
