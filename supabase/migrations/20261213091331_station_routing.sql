-- M2-BE-05: which station of a location prepares a menu category.
--
-- One route per location and category; without one, or while its station is inactive, the
-- category goes to the location's default station. A location with no station leaves every
-- category unassigned. Both keys carry the organization, so a route can't cross tenants.
-- menu_categories is only referenced. Writes go through set_category_station.

create table public.station_category_routes (
  org_id uuid not null,
  location_id uuid not null,
  category_id uuid not null,
  station_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (location_id, category_id),
  constraint station_category_routes_station_fkey
    foreign key (org_id, location_id, station_id)
    references public.kitchen_stations (org_id, location_id, id) on delete cascade,
  constraint station_category_routes_category_fkey
    foreign key (org_id, category_id)
    references public.menu_categories (org_id, id) on delete cascade
);

alter table public.station_category_routes enable row level security;

create index station_category_routes_station_idx
  on public.station_category_routes (org_id, location_id, station_id);
create index station_category_routes_category_idx
  on public.station_category_routes (org_id, category_id);

create trigger station_category_routes_set_updated_at
  before update on public.station_category_routes
  for each row execute function private.set_updated_at();

grant select on table public.station_category_routes to authenticated, service_role;

create policy station_category_routes_select on public.station_category_routes
  for select to authenticated
  using (
    (
      (select private.has_permission(org_id, 'kitchen.view'))
      or (select private.has_permission(org_id, 'menu.manage'))
      or (select private.has_permission(org_id, 'settings.manage'))
    )
    and (select private.has_location_access(org_id, location_id))
  );

-- The one rule. No checks of the caller: for functions that have made their own (M3 orders).
-- Null when the location has no station, or the category isn't the location's organization's.
create function private.station_for_category(p_location_id uuid, p_category_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select s.id
     from public.station_category_routes r
     join public.kitchen_stations s on s.id = r.station_id and s.is_active
     where r.location_id = p_location_id and r.category_id = p_category_id),
    (select s.id
     from public.kitchen_stations s
     join public.menu_categories c on c.org_id = s.org_id and c.id = p_category_id
     where s.location_id = p_location_id and s.is_default)
  );
$$;

revoke all on function private.station_for_category(uuid, uuid)
  from public, anon, authenticated, service_role;

-- The location's org, once the caller may see its kitchen setup.
create function private.assert_kitchen_reader(p_location_id uuid)
returns uuid
language plpgsql
stable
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
     or not (private.has_permission(v_org, 'kitchen.view')
             or private.has_permission(v_org, 'menu.manage')
             or private.has_permission(v_org, 'settings.manage'))
     or not private.has_location_access(v_org, p_location_id) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  return v_org;
end;
$$;

revoke all on function private.assert_kitchen_reader(uuid)
  from public, anon, authenticated, service_role;

create function public.station_for_category(p_location_id uuid, p_category_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.assert_kitchen_reader(p_location_id);
  return private.station_for_category(p_location_id, p_category_id);
end;
$$;

-- Every category of the organization for one location: the station it goes to (null:
-- unassigned) and the route that was set, if any.
create function public.category_stations(p_location_id uuid)
returns table (category_id uuid, station_id uuid, routed_station_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.assert_kitchen_reader(p_location_id);
begin
  return query
    select c.id, private.station_for_category(p_location_id, c.id), r.station_id
    from public.menu_categories c
    left join public.station_category_routes r
      on r.category_id = c.id and r.location_id = p_location_id
    where c.org_id = v_org
    order by c.sort_order, c.id;
end;
$$;

-- A null station clears the route, so the category follows the default.
create function public.set_category_station(p_location_id uuid, p_category_id uuid, p_station_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.lock_kitchen(p_location_id);
  v_active boolean;
begin
  perform 1 from public.menu_categories c where c.id = p_category_id and c.org_id = v_org;
  if not found then
    raise exception 'CATEGORY_INVALID' using errcode = 'P0001';
  end if;

  if p_station_id is null then
    delete from public.station_category_routes r
    where r.location_id = p_location_id and r.category_id = p_category_id;
  else
    select s.is_active into v_active from public.kitchen_stations s
    where s.id = p_station_id and s.location_id = p_location_id;
    if not found then
      raise exception 'STATION_INVALID' using errcode = 'P0001';
    end if;
    if not v_active then
      raise exception 'STATION_INACTIVE' using errcode = 'P0001';
    end if;
    insert into public.station_category_routes as r (org_id, location_id, category_id, station_id)
    values (v_org, p_location_id, p_category_id, p_station_id)
    on conflict (location_id, category_id) do update set station_id = excluded.station_id
    where r.station_id <> excluded.station_id;
  end if;

  if found then
    perform private.write_audit(v_org, 'station.category_routed', 'location', p_location_id::text,
      jsonb_build_object('category_id', p_category_id));
  end if;
end;
$$;

revoke all on function public.station_for_category(uuid, uuid) from public, anon, service_role;
revoke all on function public.category_stations(uuid) from public, anon, service_role;
revoke all on function public.set_category_station(uuid, uuid, uuid) from public, anon, service_role;
grant execute on function public.station_for_category(uuid, uuid) to authenticated;
grant execute on function public.category_stations(uuid) to authenticated;
grant execute on function public.set_category_station(uuid, uuid, uuid) to authenticated;
