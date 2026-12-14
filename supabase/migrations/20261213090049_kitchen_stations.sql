-- M2-BE-05: kitchen stations of a location (grill, bar, ...).
--
-- A location's first station is its default, and it has exactly one from then on: the default is
-- always active, so deactivating it needs another default first. Stations are deactivated, never
-- deleted. Any member with the location who may see the kitchen or set it up can read them (RLS);
-- writes go through the functions below (menu.manage or settings.manage, and the location).

create table public.kitchen_stations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  location_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  sort_order integer not null check (sort_order >= 0),
  is_default boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint kitchen_stations_location_fkey
    foreign key (org_id, location_id) references public.locations (org_id, id) on delete cascade,
  -- Lets a category route reference a station together with its location.
  constraint kitchen_stations_org_location_id_key unique (org_id, location_id, id),
  -- Deferred, so one statement can swap positions.
  constraint kitchen_stations_location_order_key
    unique (location_id, sort_order) deferrable initially deferred,
  constraint kitchen_stations_default_active check (is_active or not is_default)
);

alter table public.kitchen_stations enable row level security;

create unique index kitchen_stations_location_name_key
  on public.kitchen_stations (location_id, lower(name));
create unique index kitchen_stations_location_default_key
  on public.kitchen_stations (location_id) where is_default;

create trigger kitchen_stations_set_updated_at
  before update on public.kitchen_stations
  for each row execute function private.set_updated_at();

grant select on table public.kitchen_stations to authenticated, service_role;

create policy kitchen_stations_select on public.kitchen_stations
  for select to authenticated
  using (
    (
      (select private.has_permission(org_id, 'kitchen.view'))
      or (select private.has_permission(org_id, 'menu.manage'))
      or (select private.has_permission(org_id, 'settings.manage'))
    )
    and (select private.has_location_access(org_id, location_id))
  );

-- The location's org, once the caller may set up its kitchen. It locks the location row, so writes
-- to one location's stations run one at a time. An unknown location is FORBIDDEN like any other.
create function private.lock_kitchen(p_location_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  select l.org_id into v_org from public.locations l where l.id = p_location_id;
  if v_org is null
     or not (private.has_permission(v_org, 'menu.manage')
             or private.has_permission(v_org, 'settings.manage'))
     or not private.has_location_access(v_org, p_location_id) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  perform 1 from public.locations l where l.id = p_location_id for no key update;
  return v_org;
end;
$$;

revoke all on function private.lock_kitchen(uuid) from public, anon, authenticated, service_role;

create function public.create_station(p_location_id uuid, p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.lock_kitchen(p_location_id);
  v_name text := btrim(coalesce(p_name, ''));
  v_count integer;
  v_next integer;
  v_id uuid;
begin
  if char_length(v_name) not between 1 and 40 then
    raise exception 'STATION_NAME_INVALID' using errcode = 'P0001';
  end if;
  select count(*), coalesce(max(s.sort_order) + 1, 0) into v_count, v_next
  from public.kitchen_stations s where s.location_id = p_location_id;
  if v_count >= 20 then
    raise exception 'STATION_LIMIT' using errcode = 'P0001';
  end if;

  insert into public.kitchen_stations (org_id, location_id, name, sort_order, is_default)
  values (v_org, p_location_id, v_name, v_next, v_count = 0)
  returning id into v_id;

  perform private.write_audit(v_org, 'station.created', 'station', v_id::text,
    jsonb_build_object('location_id', p_location_id));
  return v_id;
end;
$$;

create function public.rename_station(p_location_id uuid, p_station_id uuid, p_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.lock_kitchen(p_location_id);
  v_name text := btrim(coalesce(p_name, ''));
begin
  perform 1 from public.kitchen_stations s where s.id = p_station_id and s.location_id = p_location_id;
  if not found then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if char_length(v_name) not between 1 and 40 then
    raise exception 'STATION_NAME_INVALID' using errcode = 'P0001';
  end if;

  update public.kitchen_stations set name = v_name where id = p_station_id and name <> v_name;
  if found then
    perform private.write_audit(v_org, 'station.updated', 'station', p_station_id::text,
      jsonb_build_object('location_id', p_location_id));
  end if;
end;
$$;

-- The whole order in one call: every station of the location (inactive ones too), each once.
create function public.reorder_stations(p_location_id uuid, p_station_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.lock_kitchen(p_location_id);
  v_total integer;
begin
  select count(*) into v_total from public.kitchen_stations s where s.location_id = p_location_id;
  if p_station_ids is null
     or cardinality(p_station_ids) <> v_total
     or (select count(distinct s.id) from public.kitchen_stations s
         where s.location_id = p_location_id and s.id = any (p_station_ids)) <> v_total then
    raise exception 'STATION_ORDER_INVALID' using errcode = 'P0001';
  end if;

  update public.kitchen_stations s
  set sort_order = o.position - 1
  from unnest(p_station_ids) with ordinality as o(id, position)
  where s.id = o.id and s.sort_order <> o.position - 1;

  if found then
    perform private.write_audit(v_org, 'station.reordered', 'location', p_location_id::text, '{}'::jsonb);
  end if;
end;
$$;

create function public.set_default_station(p_location_id uuid, p_station_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.lock_kitchen(p_location_id);
  v_station public.kitchen_stations;
begin
  select * into v_station from public.kitchen_stations s
  where s.id = p_station_id and s.location_id = p_location_id;
  if not found then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if not v_station.is_active then
    raise exception 'STATION_INACTIVE' using errcode = 'P0001';
  end if;
  if v_station.is_default then
    return;
  end if;

  update public.kitchen_stations set is_default = false where location_id = p_location_id and is_default;
  update public.kitchen_stations set is_default = true where id = p_station_id;
  perform private.write_audit(v_org, 'station.default_changed', 'station', p_station_id::text,
    jsonb_build_object('location_id', p_location_id));
end;
$$;

create function public.set_station_active(p_location_id uuid, p_station_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.lock_kitchen(p_location_id);
  v_station public.kitchen_stations;
begin
  select * into v_station from public.kitchen_stations s
  where s.id = p_station_id and s.location_id = p_location_id;
  if not found then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_active is null then
    raise exception 'STATUS_INVALID' using errcode = 'P0001';
  end if;
  if v_station.is_default and not p_active then
    raise exception 'STATION_DEFAULT' using errcode = 'P0001';
  end if;

  update public.kitchen_stations set is_active = p_active
  where id = p_station_id and is_active <> p_active;
  if found then
    perform private.write_audit(v_org,
      case when p_active then 'station.reactivated' else 'station.deactivated' end,
      'station', p_station_id::text, jsonb_build_object('location_id', p_location_id));
  end if;
end;
$$;

revoke all on function public.create_station(uuid, text) from public, anon, service_role;
revoke all on function public.rename_station(uuid, uuid, text) from public, anon, service_role;
revoke all on function public.reorder_stations(uuid, uuid[]) from public, anon, service_role;
revoke all on function public.set_default_station(uuid, uuid) from public, anon, service_role;
revoke all on function public.set_station_active(uuid, uuid, boolean) from public, anon, service_role;
grant execute on function public.create_station(uuid, text) to authenticated;
grant execute on function public.rename_station(uuid, uuid, text) to authenticated;
grant execute on function public.reorder_stations(uuid, uuid[]) to authenticated;
grant execute on function public.set_default_station(uuid, uuid) to authenticated;
grant execute on function public.set_station_active(uuid, uuid, boolean) to authenticated;
