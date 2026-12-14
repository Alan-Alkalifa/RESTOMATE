-- M2-BE-11: the optional sample-data quick start in onboarding. One call, once per organization,
-- all or nothing: a menu (two categories, five items with variants, two modifier groups) and one
-- area with up to six tables, with names in the owner's language ('en' or 'id'). Prices are
-- placeholder IDR. Everything it makes is ordinary data the owner can edit or archive.
--
-- The menu goes through save_modifier_group and save_menu_item, and the area and tables through
-- the venue functions create_area and create_table (ADIT, M2-BE-02/03), so every rule and limit
-- they check holds here too; their tables are never written directly. Tables follow the plan: if
-- max_tables leaves room for fewer than 6, it creates what fits and reports how many.
--
-- The run is recorded in its own table, not in organizations: a second call changes nothing.

create table public.sample_data_runs (
  org_id uuid primary key references public.organizations (id) on delete cascade,
  location_id uuid not null,
  language text not null check (language in ('en', 'id')),
  tables_created integer not null default 0 check (tables_created between 0 and 6),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint sample_data_runs_location_fkey
    foreign key (org_id, location_id) references public.locations (org_id, id) on delete cascade
);

create index sample_data_runs_location_idx on public.sample_data_runs (org_id, location_id);
create index sample_data_runs_created_by_idx on public.sample_data_runs (created_by) where created_by is not null;

alter table public.sample_data_runs enable row level security;

-- Members who manage the menu can see that it was done (to hide the offer). Writes only through
-- create_sample_data.
create policy sample_data_runs_select on public.sample_data_runs
  for select to authenticated
  using ((select private.has_permission(org_id, 'menu.manage')));

grant select on table public.sample_data_runs to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- create_sample_data(org, location, language)
-- Needs menu.manage and tables.manage, and access to the location (the venue functions check the
-- last two). Returns:
--   already_done      true when the organization had its run before: nothing was changed
--   items_created     menu items made (5, or 0 when already done)
--   tables_requested  6
--   tables_created    tables made: fewer than 6 when the plan's max_tables leaves less room
-- Errors: UNAUTHENTICATED 28000, FORBIDDEN 42501, LANGUAGE_INVALID P0001, LOCATION_NOT_FOUND P0002.
-- ---------------------------------------------------------------------------------------------
create function public.create_sample_data(p_org_id uuid, p_location_id uuid, p_language text)
returns table (already_done boolean, items_created integer, tables_requested integer, tables_created integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id boolean := p_language = 'id';
  v_inserted integer;
  v_food uuid;
  v_drinks uuid;
  v_spice uuid;
  v_extra uuid;
  v_area uuid;
  v_limit integer;
  v_room integer;
  v_tables integer;
  v_i integer;
  v_item uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  if not private.has_permission(p_org_id, 'menu.manage')
     or not private.has_permission(p_org_id, 'tables.manage') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_language is null or p_language not in ('en', 'id') then
    raise exception 'LANGUAGE_INVALID' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.locations l where l.id = p_location_id and l.org_id = p_org_id and l.is_active
  ) then
    raise exception 'LOCATION_NOT_FOUND' using errcode = 'P0002';
  end if;

  -- The same lock the plan checks use, so two calls (or a call and a plan change) line up.
  perform 1 from public.organizations o where o.id = p_org_id for no key update;

  insert into public.sample_data_runs (org_id, location_id, language, created_by)
  values (p_org_id, p_location_id, p_language, (select auth.uid()))
  on conflict (org_id) do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    return query select true, 0, 6, 0;
    return;
  end if;

  -- Categories (the menu is ordered by sort_order).
  insert into public.menu_categories (org_id, name, sort_order)
  values (p_org_id, case when v_id then 'Makanan' else 'Food' end, 0) returning id into v_food;
  insert into public.menu_categories (org_id, name, sort_order)
  values (p_org_id, case when v_id then 'Minuman' else 'Drinks' end, 1) returning id into v_drinks;

  -- Modifier groups: a required choice of exactly one, and an optional extra.
  v_spice := public.save_modifier_group(p_org_id, null,
    case when v_id then 'Tingkat pedas' else 'Spice level' end, 1, 1,
    jsonb_build_array(
      jsonb_build_object('name', case when v_id then 'Tidak pedas' else 'Mild' end, 'priceDelta', 0),
      jsonb_build_object('name', case when v_id then 'Sedang' else 'Medium' end, 'priceDelta', 0),
      jsonb_build_object('name', case when v_id then 'Pedas' else 'Hot' end, 'priceDelta', 0)));
  v_extra := public.save_modifier_group(p_org_id, null,
    case when v_id then 'Tambahan' else 'Extra' end, 0, 1,
    jsonb_build_array(
      jsonb_build_object('name', case when v_id then 'Telur' else 'Egg' end, 'priceDelta', 5000)));

  -- Items, published, with variants (prices replace the base) and the groups where they fit.
  v_item := public.save_menu_item(p_org_id, null, v_food,
    case when v_id then 'Nasi Goreng' else 'Fried rice (Nasi Goreng)' end,
    case when v_id then 'Nasi goreng dengan telur dan acar.' else 'Fried rice with egg and pickles.' end,
    25000, null, array['halal', 'spicy'], true,
    jsonb_build_array(
      jsonb_build_object('name', case when v_id then 'Reguler' else 'Regular' end, 'price', 25000, 'isDefault', true),
      jsonb_build_object('name', 'Jumbo', 'price', 33000, 'isDefault', false)),
    array[v_spice, v_extra]);
  update public.menu_items set sort_order = 0 where id = v_item;
  v_item := public.save_menu_item(p_org_id, null, v_food,
    case when v_id then 'Mie Goreng' else 'Fried noodles (Mie Goreng)' end,
    case when v_id then 'Mie goreng dengan sayuran.' else 'Stir-fried noodles with vegetables.' end,
    23000, null, array['halal', 'spicy'], true, '[]'::jsonb, array[]::uuid[]);
  update public.menu_items set sort_order = 1 where id = v_item;
  v_item := public.save_menu_item(p_org_id, null, v_food,
    case when v_id then 'Sate Ayam' else 'Chicken satay' end,
    case when v_id then 'Sate ayam dengan bumbu kacang.' else 'Grilled chicken skewers with peanut sauce.' end,
    30000, null, array['halal'], true,
    jsonb_build_array(
      jsonb_build_object('name', case when v_id then '10 tusuk' else '10 sticks' end, 'price', 30000, 'isDefault', true),
      jsonb_build_object('name', case when v_id then '20 tusuk' else '20 sticks' end, 'price', 55000, 'isDefault', false)),
    array[]::uuid[]);
  update public.menu_items set sort_order = 2 where id = v_item;
  v_item := public.save_menu_item(p_org_id, null, v_drinks,
    case when v_id then 'Es Teh Manis' else 'Sweet iced tea' end,
    null, 8000, null, array['vegan'], true,
    jsonb_build_array(
      jsonb_build_object('name', case when v_id then 'Reguler' else 'Regular' end, 'price', 8000, 'isDefault', true),
      jsonb_build_object('name', case when v_id then 'Besar' else 'Large' end, 'price', 11000, 'isDefault', false)),
    array[]::uuid[]);
  update public.menu_items set sort_order = 0 where id = v_item;
  v_item := public.save_menu_item(p_org_id, null, v_drinks,
    case when v_id then 'Kopi Susu' else 'Milk coffee' end,
    null, 18000, null, array[]::text[], true,
    jsonb_build_array(
      jsonb_build_object('name', case when v_id then 'Panas' else 'Hot' end, 'price', 18000, 'isDefault', true),
      jsonb_build_object('name', case when v_id then 'Dingin' else 'Iced' end, 'price', 18000, 'isDefault', false)),
    array[]::uuid[]);
  update public.menu_items set sort_order = 1 where id = v_item;

  -- One area and up to six tables, through the venue functions, in a grid of three by two.
  v_area := public.create_area(p_location_id, case when v_id then 'Dalam ruangan' else 'Indoor' end);
  v_limit := private.org_limit(p_org_id, 'tables');
  v_room := case when v_limit is null then 6 else greatest(0, v_limit - private.org_usage(p_org_id, 'tables')) end;
  v_tables := least(6, v_room);
  for v_i in 1..v_tables loop
    perform public.create_table(p_location_id, v_area, 'T' || v_i, 4,
      120 + ((v_i - 1) % 3) * 220, 120 + ((v_i - 1) / 3) * 220, 'square', 0);
  end loop;

  update public.sample_data_runs set tables_created = v_tables where org_id = p_org_id;
  perform private.write_audit(p_org_id, 'sample_data.created', 'organization', p_org_id::text,
    jsonb_build_object('location_id', p_location_id, 'tables', v_tables));

  return query select false, 5, 6, v_tables;
end;
$$;

revoke all on function public.create_sample_data(uuid, uuid, text) from public, anon;
grant execute on function public.create_sample_data(uuid, uuid, text) to authenticated;
