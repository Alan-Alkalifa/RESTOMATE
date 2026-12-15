-- M2-BE-03: tables of a floor plan.
--
-- A table sits in exactly one area; the composite key keeps its org and location equal to that
-- area's. Reading needs tables.view and the location (RLS), writing goes through the functions
-- below (tables.manage and the location). Tables are deactivated, never deleted. The package's
-- max_tables counts the organization's active tables.

create table public.tables (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  location_id uuid not null,
  area_id uuid not null,
  label text not null check (char_length(btrim(label)) between 1 and 20),
  capacity integer not null check (capacity between 1 and 50),
  pos_x integer not null default 0 check (pos_x between 0 and 1000),
  pos_y integer not null default 0 check (pos_y between 0 and 1000),
  shape text not null default 'square' check (shape in ('square', 'round', 'rect')),
  rotation integer not null default 0 check (rotation in (0, 90)),
  -- Filled by M2-BE-04. No client role can read it.
  qr_token text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tables_area_fkey
    foreign key (org_id, location_id, area_id)
    references public.areas (org_id, location_id, id) on delete cascade,
  constraint tables_qr_token_key unique (qr_token)
);

alter table public.tables enable row level security;

create index tables_area_idx on public.tables (org_id, location_id, area_id);
create unique index tables_location_label_key on public.tables (location_id, lower(label));

create trigger tables_set_updated_at
  before update on public.tables
  for each row execute function private.set_updated_at();

grant select (id, org_id, location_id, area_id, label, capacity, pos_x, pos_y, shape, rotation,
              is_active, created_at, updated_at)
  on table public.tables to authenticated;
grant select on table public.tables to service_role;

create policy tables_select on public.tables
  for select to authenticated
  using (
    (select private.has_permission(org_id, 'tables.view'))
    and (select private.has_location_access(org_id, location_id))
  );

-- ---------------------------------------------------------------------------------------------
-- Plan limit
-- ---------------------------------------------------------------------------------------------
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
  elsif p_key = 'tables' then
    select count(*) into v_count from public.tables where org_id = p_org_id and is_active;
  else
    raise exception 'usage for % is not available yet', p_key using errcode = '0A000';
  end if;
  return v_count;
end;
$$;

-- check_plan_limit locks the organization row, so two inserts can't both take the last slot.
create function private.guard_table_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.check_plan_limit(new.org_id, 'tables');
  return new;
end;
$$;

revoke all on function private.guard_table_limit() from public, anon, authenticated, service_role;

create trigger tables_guard_insert
  before insert on public.tables
  for each row when (new.is_active)
  execute function private.guard_table_limit();

create trigger tables_guard_reactivate
  before update of is_active on public.tables
  for each row when (new.is_active and not old.is_active)
  execute function private.guard_table_limit();

-- Same checks as M2-BE-02, but now locking the organization before the location: the order
-- set_location_active and the plan check use, so they can't deadlock.
create or replace function private.lock_venue(p_location_id uuid)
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
  perform 1 from public.organizations o where o.id = v_org for no key update;
  perform 1 from public.locations l where l.id = p_location_id for no key update;
  return v_org;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Writes. p_location_id is the location the caller is working in: an area or table outside it is
-- refused.
-- ---------------------------------------------------------------------------------------------
create function private.assert_table_fields(p_location_id uuid, p_area_id uuid, p_label text, p_capacity integer)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.areas a where a.id = p_area_id and a.location_id = p_location_id) then
    raise exception 'AREA_INVALID' using errcode = 'P0001';
  end if;
  if char_length(p_label) not between 1 and 20 then
    raise exception 'LABEL_INVALID' using errcode = 'P0001';
  end if;
  if p_capacity is null or p_capacity not between 1 and 50 then
    raise exception 'CAPACITY_INVALID' using errcode = 'P0001';
  end if;
end;
$$;

revoke all on function private.assert_table_fields(uuid, uuid, text, integer)
  from public, anon, authenticated, service_role;

create function public.create_table(
  p_location_id uuid,
  p_area_id uuid,
  p_label text,
  p_capacity integer,
  p_x integer default 0,
  p_y integer default 0,
  p_shape text default 'square',
  p_rotation integer default 0
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.lock_venue(p_location_id);
  v_label text := btrim(coalesce(p_label, ''));
  v_id uuid;
begin
  perform private.assert_table_fields(p_location_id, p_area_id, v_label, p_capacity);

  insert into public.tables (org_id, location_id, area_id, label, capacity, pos_x, pos_y, shape, rotation)
  values (v_org, p_location_id, p_area_id, v_label, p_capacity,
          coalesce(p_x, 0), coalesce(p_y, 0), coalesce(p_shape, 'square'), coalesce(p_rotation, 0))
  returning id into v_id;

  perform private.write_audit(v_org, 'table.created', 'table', v_id::text,
    jsonb_build_object('location_id', p_location_id));
  return v_id;
end;
$$;

create function public.update_table(
  p_location_id uuid,
  p_table_id uuid,
  p_area_id uuid,
  p_label text,
  p_capacity integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.lock_venue(p_location_id);
  v_label text := btrim(coalesce(p_label, ''));
begin
  perform 1 from public.tables t where t.id = p_table_id and t.location_id = p_location_id;
  if not found then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  perform private.assert_table_fields(p_location_id, p_area_id, v_label, p_capacity);

  update public.tables t
  set area_id = p_area_id, label = v_label, capacity = p_capacity
  where t.id = p_table_id
    and (t.area_id, t.label, t.capacity) is distinct from (p_area_id, v_label, p_capacity);
  if found then
    perform private.write_audit(v_org, 'table.updated', 'table', p_table_id::text,
      jsonb_build_object('location_id', p_location_id));
  end if;
end;
$$;

-- All or nothing: [{"id", "x", "y", "shape", "rotation"}, ...], each a table of the area, once.
create function public.save_table_positions(p_location_id uuid, p_area_id uuid, p_positions jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.lock_venue(p_location_id);
  v_total integer;
begin
  if not exists (select 1 from public.areas a where a.id = p_area_id and a.location_id = p_location_id) then
    raise exception 'AREA_INVALID' using errcode = 'P0001';
  end if;
  if p_positions is null or jsonb_typeof(p_positions) <> 'array' then
    raise exception 'POSITION_INVALID' using errcode = 'P0001';
  end if;
  v_total := jsonb_array_length(p_positions);
  if v_total not between 1 and 500 or exists (
    select 1 from jsonb_to_recordset(p_positions) as p(id uuid, x integer, y integer, shape text, rotation integer)
    where p.id is null
       or p.x is null or p.x not between 0 and 1000
       or p.y is null or p.y not between 0 and 1000
       or p.shape is null or p.shape not in ('square', 'round', 'rect')
       or p.rotation is null or p.rotation not in (0, 90)
  ) then
    raise exception 'POSITION_INVALID' using errcode = 'P0001';
  end if;
  -- Fewer matches than entries: an unknown or repeated table, or one of another area.
  if (select count(*) from public.tables t
      where t.location_id = p_location_id and t.area_id = p_area_id
        and t.id in (select p.id from jsonb_to_recordset(p_positions) as p(id uuid))) <> v_total then
    raise exception 'TABLE_INVALID' using errcode = 'P0001';
  end if;

  update public.tables t
  set pos_x = p.x, pos_y = p.y, shape = p.shape, rotation = p.rotation
  from jsonb_to_recordset(p_positions) as p(id uuid, x integer, y integer, shape text, rotation integer)
  where t.id = p.id
    and (t.pos_x, t.pos_y, t.shape, t.rotation) is distinct from (p.x, p.y, p.shape, p.rotation);
  if found then
    perform private.write_audit(v_org, 'table.positions_saved', 'area', p_area_id::text,
      jsonb_build_object('location_id', p_location_id));
  end if;
end;
$$;

create function public.set_table_active(p_location_id uuid, p_table_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.lock_venue(p_location_id);
begin
  perform 1 from public.tables t where t.id = p_table_id and t.location_id = p_location_id;
  if not found then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_active is null then
    raise exception 'STATUS_INVALID' using errcode = 'P0001';
  end if;

  update public.tables set is_active = p_active where id = p_table_id and is_active <> p_active;
  if found then
    perform private.write_audit(v_org,
      case when p_active then 'table.reactivated' else 'table.deactivated' end,
      'table', p_table_id::text, jsonb_build_object('location_id', p_location_id));
  end if;
end;
$$;

revoke all on function public.create_table(uuid, uuid, text, integer, integer, integer, text, integer)
  from public, anon, service_role;
revoke all on function public.update_table(uuid, uuid, uuid, text, integer) from public, anon, service_role;
revoke all on function public.save_table_positions(uuid, uuid, jsonb) from public, anon, service_role;
revoke all on function public.set_table_active(uuid, uuid, boolean) from public, anon, service_role;
grant execute on function public.create_table(uuid, uuid, text, integer, integer, integer, text, integer)
  to authenticated;
grant execute on function public.update_table(uuid, uuid, uuid, text, integer) to authenticated;
grant execute on function public.save_table_positions(uuid, uuid, jsonb) to authenticated;
grant execute on function public.set_table_active(uuid, uuid, boolean) to authenticated;
