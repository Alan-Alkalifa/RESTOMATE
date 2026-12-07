-- M2-BE-02: areas of a location (floor, terrace, ...).
--
-- Reading needs tables.view and access to the location (RLS). Writes go only through the functions
-- below, which need tables.manage and access to the location. Areas are deactivated, never deleted;
-- a deactivated area keeps its tables.

create table public.areas (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  location_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  sort_order integer not null check (sort_order >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint areas_location_fkey
    foreign key (org_id, location_id) references public.locations (org_id, id) on delete cascade,
  -- Lets a table reference an area together with its location.
  constraint areas_org_location_id_key unique (org_id, location_id, id),
  -- Deferred, so one statement can swap positions.
  constraint areas_location_order_key unique (location_id, sort_order) deferrable initially deferred
);

alter table public.areas enable row level security;

create unique index areas_location_name_key on public.areas (location_id, lower(name));

create trigger areas_set_updated_at
  before update on public.areas
  for each row execute function private.set_updated_at();

grant select on table public.areas to authenticated, service_role;

create policy areas_select on public.areas
  for select to authenticated
  using (
    (select private.has_permission(org_id, 'tables.view'))
    and (select private.has_location_access(org_id, location_id))
  );

-- The location's org, once the caller may manage its floor plan. It locks the location row, so
-- writes to one floor plan run one at a time. An unknown location is FORBIDDEN like any other.
create function private.lock_venue(p_location_id uuid)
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
     or not private.has_permission(v_org, 'tables.manage')
     or not private.has_location_access(v_org, p_location_id) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  perform 1 from public.locations l where l.id = p_location_id for no key update;
  return v_org;
end;
$$;

revoke all on function private.lock_venue(uuid) from public, anon, authenticated, service_role;

-- A new area goes last.
create function public.create_area(p_location_id uuid, p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.lock_venue(p_location_id);
  v_name text := btrim(coalesce(p_name, ''));
  v_count integer;
  v_next integer;
  v_id uuid;
begin
  if char_length(v_name) not between 1 and 60 then
    raise exception 'NAME_INVALID' using errcode = 'P0001';
  end if;
  select count(*), coalesce(max(a.sort_order) + 1, 0) into v_count, v_next
  from public.areas a where a.location_id = p_location_id;
  if v_count >= 50 then
    raise exception 'AREA_LIMIT' using errcode = 'P0001';
  end if;

  insert into public.areas (org_id, location_id, name, sort_order)
  values (v_org, p_location_id, v_name, v_next)
  returning id into v_id;

  perform private.write_audit(v_org, 'area.created', 'area', v_id::text,
    jsonb_build_object('location_id', p_location_id));
  return v_id;
end;
$$;

create function public.rename_area(p_location_id uuid, p_area_id uuid, p_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.lock_venue(p_location_id);
  v_name text := btrim(coalesce(p_name, ''));
begin
  perform 1 from public.areas a where a.id = p_area_id and a.location_id = p_location_id;
  if not found then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if char_length(v_name) not between 1 and 60 then
    raise exception 'NAME_INVALID' using errcode = 'P0001';
  end if;

  update public.areas set name = v_name where id = p_area_id and name <> v_name;
  if found then
    perform private.write_audit(v_org, 'area.updated', 'area', p_area_id::text,
      jsonb_build_object('location_id', p_location_id));
  end if;
end;
$$;

-- The whole order in one call: every area of the location (inactive ones too), each once.
create function public.reorder_areas(p_location_id uuid, p_area_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.lock_venue(p_location_id);
  v_total integer;
begin
  select count(*) into v_total from public.areas a where a.location_id = p_location_id;
  if p_area_ids is null
     or cardinality(p_area_ids) <> v_total
     or (select count(distinct a.id) from public.areas a
         where a.location_id = p_location_id and a.id = any (p_area_ids)) <> v_total then
    raise exception 'ORDER_INVALID' using errcode = 'P0001';
  end if;

  update public.areas a
  set sort_order = o.position - 1
  from unnest(p_area_ids) with ordinality as o(id, position)
  where a.id = o.id and a.sort_order <> o.position - 1;

  if found then
    perform private.write_audit(v_org, 'area.reordered', 'location', p_location_id::text, '{}'::jsonb);
  end if;
end;
$$;

create function public.set_area_active(p_location_id uuid, p_area_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.lock_venue(p_location_id);
begin
  perform 1 from public.areas a where a.id = p_area_id and a.location_id = p_location_id;
  if not found then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_active is null then
    raise exception 'STATUS_INVALID' using errcode = 'P0001';
  end if;

  update public.areas set is_active = p_active where id = p_area_id and is_active <> p_active;
  if found then
    perform private.write_audit(v_org,
      case when p_active then 'area.reactivated' else 'area.deactivated' end,
      'area', p_area_id::text, jsonb_build_object('location_id', p_location_id));
  end if;
end;
$$;

revoke all on function public.create_area(uuid, text) from public, anon, service_role;
revoke all on function public.rename_area(uuid, uuid, text) from public, anon, service_role;
revoke all on function public.reorder_areas(uuid, uuid[]) from public, anon, service_role;
revoke all on function public.set_area_active(uuid, uuid, boolean) from public, anon, service_role;
grant execute on function public.create_area(uuid, text) to authenticated;
grant execute on function public.rename_area(uuid, uuid, text) to authenticated;
grant execute on function public.reorder_areas(uuid, uuid[]) to authenticated;
grant execute on function public.set_area_active(uuid, uuid, boolean) to authenticated;
