-- M1-BE-13: the first-location step of onboarding. Shape for callers: docs/contracts/locations.md.
--
-- public.locations is from M0-BE-06, with RLS (locations_select_access), the org_id index and the
-- plan-limit trigger (M0-BE-11). This adds two columns and two client functions: create_location
-- and save_first_location.

-- tax_inclusive: menu prices already include tax. The previous app version names neither column.
alter table public.locations
  add column tax_inclusive boolean not null default false,
  add column is_active boolean not null default true;

-- Create a location as the caller. Needs locations.manage in an active organization. The package's
-- max_locations is enforced by the locations_guard_insert trigger (PLAN_LIMIT:locations), which
-- locks the organization row, so two concurrent calls can't both take the last slot. A null
-- timezone or currency takes the organization's. Rates are integer basis points.
create function public.create_location(
  p_org_id uuid,
  p_name text,
  p_address text default null,
  p_timezone text default null,
  p_currency text default null,
  p_tax_bps integer default 0,
  p_service_charge_bps integer default 0,
  p_tax_on_service boolean default false,
  p_tax_inclusive boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  -- Also the answer for a non-member, a deactivated member, a suspended or an unknown org.
  if not private.has_permission(p_org_id, 'locations.manage') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if char_length(v_name) not between 1 and 120 then
    raise exception 'NAME_INVALID' using errcode = 'P0001';
  end if;

  insert into public.locations (
    org_id, name, address, timezone, currency,
    tax_bps, service_charge_bps, tax_on_service, tax_inclusive
  )
  select
    o.id,
    v_name,
    nullif(btrim(coalesce(p_address, '')), ''),
    coalesce(p_timezone, o.timezone),
    coalesce(p_currency, o.currency),
    coalesce(p_tax_bps, 0),
    coalesce(p_service_charge_bps, 0),
    coalesce(p_tax_on_service, false),
    coalesce(p_tax_inclusive, false)
  from public.organizations o
  where o.id = p_org_id
  returning id into v_id;

  perform private.write_audit(p_org_id, 'location.created', 'location', v_id::text, '{}'::jsonb);

  return v_id;
end;
$$;

revoke all on function public.create_location(uuid, text, text, text, text, integer, integer, boolean, boolean)
  from public, anon;
grant execute on function public.create_location(uuid, text, text, text, text, integer, integer, boolean, boolean)
  to authenticated;

-- Onboarding step 3: save the organization's first (oldest) location, which create_organization
-- already made. Creates it only when the organization has none, so it never adds a second one and
-- never meets max_locations once there is one. Every field is replaced by what is sent, except that
-- a null timezone or currency keeps the stored value. Running it again with the same values changes
-- nothing and writes no audit row. Needs locations.manage.
create function public.save_first_location(
  p_org_id uuid,
  p_name text,
  p_address text default null,
  p_timezone text default null,
  p_currency text default null,
  p_tax_bps integer default 0,
  p_service_charge_bps integer default 0,
  p_tax_on_service boolean default false,
  p_tax_inclusive boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_address text := nullif(btrim(coalesce(p_address, '')), '');
  v_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  if not private.has_permission(p_org_id, 'locations.manage') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if char_length(v_name) not between 1 and 120 then
    raise exception 'NAME_INVALID' using errcode = 'P0001';
  end if;

  -- The same lock as the limit check: two calls on an empty organization make one location.
  perform 1 from public.organizations o where o.id = p_org_id for no key update;

  select l.id into v_id
  from public.locations l
  where l.org_id = p_org_id
  order by l.created_at, l.id
  limit 1;

  if v_id is null then
    return public.create_location(
      p_org_id, v_name, v_address, p_timezone, p_currency,
      p_tax_bps, p_service_charge_bps, p_tax_on_service, p_tax_inclusive
    );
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
  where l.id = v_id
    and (l.name, l.address, l.timezone, l.currency, l.tax_bps, l.service_charge_bps,
         l.tax_on_service, l.tax_inclusive)
      is distinct from
        (v_name, v_address, coalesce(p_timezone, l.timezone), coalesce(p_currency, l.currency),
         coalesce(p_tax_bps, 0), coalesce(p_service_charge_bps, 0),
         coalesce(p_tax_on_service, false), coalesce(p_tax_inclusive, false));

  if found then
    perform private.write_audit(p_org_id, 'location.updated', 'location', v_id::text, '{}'::jsonb);
  end if;

  return v_id;
end;
$$;

revoke all on function public.save_first_location(uuid, text, text, text, text, integer, integer, boolean, boolean)
  from public, anon;
grant execute on function public.save_first_location(uuid, text, text, text, text, integer, integer, boolean, boolean)
  to authenticated;
