-- M2-BE-07: per-location menu overrides.
--
-- location_menu_overrides holds, for one location and one item (and optionally one of its variants):
--   price_override  an absolute price in IDR; null inherits the item's or variant's price;
--   is_available    false hides the item (or variant) at this location;
--   sold_out_on     a date in the LOCATION's timezone. It is sold out while that date is today there,
--                   so it resets at the location's local midnight with no job.
-- Reading resolves the effective values: override, else base (views below). Clients don't write the
-- table: two functions do, so the permissions can differ (menu.manage for everything; pos.use, with
-- access to the location, for the sold-out toggle only).

-- A variant must belong to the item the override names.
create unique index item_variants_item_id_id_key on public.item_variants (item_id, id);

create table public.location_menu_overrides (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null,
  item_id uuid not null,
  variant_id uuid,
  price_override integer check (price_override is null or price_override between 0 and 100000000),
  is_available boolean not null default true,
  sold_out_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- The location and the item are both in the row's organization, or the row is refused.
  constraint location_menu_overrides_location_fkey
    foreign key (org_id, location_id) references public.locations (org_id, id) on delete cascade,
  constraint location_menu_overrides_item_fkey
    foreign key (org_id, item_id) references public.menu_items (org_id, id) on delete restrict,
  -- MATCH SIMPLE: skipped while variant_id is null.
  constraint location_menu_overrides_variant_fkey
    foreign key (item_id, variant_id) references public.item_variants (item_id, id) on delete cascade
);

-- One row per location and item, and one per location and variant.
create unique index location_menu_overrides_item_key
  on public.location_menu_overrides (location_id, item_id) where variant_id is null;
create unique index location_menu_overrides_variant_key
  on public.location_menu_overrides (location_id, item_id, variant_id) where variant_id is not null;
create index location_menu_overrides_item_idx on public.location_menu_overrides (org_id, item_id);
create index location_menu_overrides_variant_idx on public.location_menu_overrides (variant_id)
  where variant_id is not null;

create trigger location_menu_overrides_set_updated_at before update on public.location_menu_overrides
  for each row execute function private.set_updated_at();

alter table public.location_menu_overrides enable row level security;

-- Read: members who work at the location (owners and managers: every location).
create policy location_menu_overrides_select_access on public.location_menu_overrides
  for select to authenticated
  using ((select private.has_location_access(org_id, location_id)));

grant select on table public.location_menu_overrides to authenticated;
grant select, insert, update, delete on table public.location_menu_overrides to service_role;

-- ---------------------------------------------------------------------------------------------
-- The one place that says whether a date means "sold out": the date is today in the location's
-- timezone. p_at is for tests; callers leave it out.
-- ---------------------------------------------------------------------------------------------
create function private.is_sold_out(p_sold_out_on date, p_timezone text, p_at timestamptz default now())
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_sold_out_on is not null and p_sold_out_on = (p_at at time zone p_timezone)::date;
$$;

revoke all on function private.is_sold_out(date, text, timestamptz) from public, anon;
grant execute on function private.is_sold_out(date, text, timestamptz) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Effective menu per location. security_invoker: the caller's RLS applies, so a user sees only
-- their organization's menu and only the locations they have access to.
-- ---------------------------------------------------------------------------------------------
-- Items. is_available: published, not archived, its category active, and not hidden here.
create view public.location_menu_items with (security_invoker = true) as
select
  l.org_id,
  l.id as location_id,
  i.id as item_id,
  i.category_id,
  coalesce(o.price_override, i.price) as price,
  (o.price_override is not null) as price_overridden,
  (i.is_published and i.archived_at is null and c.is_active and coalesce(o.is_available, true)) as is_available,
  private.is_sold_out(o.sold_out_on, l.timezone) as is_sold_out
from public.locations l
join public.menu_items i on i.org_id = l.org_id
join public.menu_categories c on c.org_id = i.org_id and c.id = i.category_id
left join public.location_menu_overrides o
  on o.location_id = l.id and o.item_id = i.id and o.variant_id is null;

-- Variants. A variant is sold out when it or its item is.
create view public.location_menu_variants with (security_invoker = true) as
select
  l.org_id,
  l.id as location_id,
  v.item_id,
  v.id as variant_id,
  coalesce(o.price_override, v.price) as price,
  (o.price_override is not null) as price_overridden,
  coalesce(o.is_available, true) as is_available,
  (private.is_sold_out(o.sold_out_on, l.timezone) or private.is_sold_out(oi.sold_out_on, l.timezone)) as is_sold_out
from public.locations l
join public.item_variants v on v.org_id = l.org_id
left join public.location_menu_overrides o
  on o.location_id = l.id and o.item_id = v.item_id and o.variant_id = v.id
left join public.location_menu_overrides oi
  on oi.location_id = l.id and oi.item_id = v.item_id and oi.variant_id is null;

grant select on public.location_menu_items, public.location_menu_variants to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Writes
-- ---------------------------------------------------------------------------------------------
-- The organization an item belongs to. Null for an unknown item, which callers treat like a refusal.
create function private.item_org(p_item_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select i.org_id from public.menu_items i where i.id = p_item_id;
$$;

revoke all on function private.item_org(uuid) from public, anon, authenticated, service_role;

-- Price and availability at one location. Needs menu.manage. p_price_override null inherits the
-- base price again. A row that no longer overrides anything is removed. sold_out_on is not touched.
create function public.set_menu_override(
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

-- Sold out, or back on sale, at one location. Needs menu.manage, or pos.use together with access to
-- that location. Sold out means "until the end of today there"; nothing needs to switch it back.
create function public.set_menu_sold_out(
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
    private.has_permission(v_org, 'menu.manage')
    or (private.has_permission(v_org, 'pos.use') and private.has_location_access(v_org, p_location_id))
  ) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  select l.timezone into v_tz from public.locations l where l.id = p_location_id and l.org_id = v_org;
  if v_tz is null then
    raise exception 'LOCATION_NOT_FOUND' using errcode = 'P0001';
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

revoke all on function public.set_menu_override(uuid, uuid, uuid, integer, boolean) from public, anon;
revoke all on function public.set_menu_sold_out(uuid, uuid, uuid, boolean) from public, anon;
grant execute on function public.set_menu_override(uuid, uuid, uuid, integer, boolean) to authenticated;
grant execute on function public.set_menu_sold_out(uuid, uuid, uuid, boolean) to authenticated;
