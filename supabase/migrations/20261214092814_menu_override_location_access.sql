-- BUG-016: overrides and sold out are location data, so every caller of set_menu_override and
-- set_menu_sold_out needs access to that location, menu.manage included (owners and managers reach
-- every location). The shared menu stays organization-wide under menu.manage. Signatures and grants
-- are unchanged: `create or replace` keeps them.

-- Price and availability at one location. Needs menu.manage and access to the location.
create or replace function public.set_menu_override(
  p_location_id uuid,
  p_item_id uuid,
  p_variant_id uuid default null,
  p_price_override integer default null,
  p_is_available boolean default true
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_id uuid;
  v_available boolean := coalesce(p_is_available, true);
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  v_org := private.item_org(p_item_id);
  -- Also the answer for an unknown item: nothing says whether it exists.
  if v_org is null or not private.has_permission(v_org, 'menu.manage') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if not exists (select 1 from public.locations l where l.id = p_location_id and l.org_id = v_org) then
    raise exception 'LOCATION_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not private.has_location_access(v_org, p_location_id) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_variant_id is not null and not exists (
    select 1 from public.item_variants v where v.id = p_variant_id and v.item_id = p_item_id
  ) then
    raise exception 'VARIANT_NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_price_override is not null and p_price_override not between 0 and 100000000 then
    raise exception 'PRICE_INVALID' using errcode = 'P0001';
  end if;

  select o.id into v_id
  from public.location_menu_overrides o
  where o.location_id = p_location_id and o.item_id = p_item_id
    and o.variant_id is not distinct from p_variant_id
  for update;

  if v_id is null then
    if p_price_override is null and v_available then
      return; -- nothing to override, nothing stored
    end if;
    insert into public.location_menu_overrides (org_id, location_id, item_id, variant_id, price_override, is_available)
    values (v_org, p_location_id, p_item_id, p_variant_id, p_price_override, v_available);
  else
    update public.location_menu_overrides
    set price_override = p_price_override, is_available = v_available
    where id = v_id
      and (price_override, is_available) is distinct from (p_price_override, v_available);
    delete from public.location_menu_overrides
    where id = v_id and price_override is null and is_available and sold_out_on is null;
  end if;

  perform private.write_audit(
    v_org, 'menu.override_changed', 'menu_item', p_item_id::text,
    jsonb_build_object('location_id', p_location_id, 'variant_id', p_variant_id)
  );
end;
$$;

-- Sold out, or back on sale, at one location. Needs menu.manage or pos.use, and access to the
-- location.
create or replace function public.set_menu_sold_out(
  p_location_id uuid,
  p_item_id uuid,
  p_variant_id uuid default null,
  p_sold_out boolean default true
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_tz text;
  v_today date;
  v_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  v_org := private.item_org(p_item_id);
  if v_org is null or not (
    private.has_permission(v_org, 'menu.manage') or private.has_permission(v_org, 'pos.use')
  ) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  select l.timezone into v_tz from public.locations l where l.id = p_location_id and l.org_id = v_org;
  -- Only menu.manage is told that a location is not the organization's.
  if v_tz is null and private.has_permission(v_org, 'menu.manage') then
    raise exception 'LOCATION_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not private.has_location_access(v_org, p_location_id) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_variant_id is not null and not exists (
    select 1 from public.item_variants v where v.id = p_variant_id and v.item_id = p_item_id
  ) then
    raise exception 'VARIANT_NOT_FOUND' using errcode = 'P0001';
  end if;
  v_today := (now() at time zone v_tz)::date;

  select o.id into v_id
  from public.location_menu_overrides o
  where o.location_id = p_location_id and o.item_id = p_item_id
    and o.variant_id is not distinct from p_variant_id
  for update;

  if coalesce(p_sold_out, true) then
    if v_id is null then
      insert into public.location_menu_overrides (org_id, location_id, item_id, variant_id, sold_out_on)
      values (v_org, p_location_id, p_item_id, p_variant_id, v_today);
    else
      update public.location_menu_overrides set sold_out_on = v_today where id = v_id;
    end if;
  elsif v_id is not null then
    update public.location_menu_overrides set sold_out_on = null where id = v_id;
    delete from public.location_menu_overrides
    where id = v_id and price_override is null and is_available and sold_out_on is null;
  end if;
end;
$$;
