-- M2-BE-06: the menu. One menu per organization, shared by all its locations.
--
-- menu_categories, menu_items, item_variants, modifier_groups, item_modifier_groups, modifiers.
-- Rules are M2-LD-02 (PLAN section 14, 2026-12-07). Money is an integer in the smallest unit (IDR has
-- no decimals): 0 to 100,000,000. A variant's price is absolute (it replaces the item's price); a
-- modifier's price_delta is added and is never negative. Names are 1 to 120 characters.
--
-- Every child carries org_id and references its parent together with it ((org_id, id)), so a row
-- can never point at another organization's parent. Items are archived (archived_at), never
-- deleted, so their rows stay for history; categories, variants, groups and modifiers can be
-- deleted by a manager only while nothing else needs them.
--
-- RLS: members of the organization read; menu.manage writes. Whether a customer's selection fits
-- a group's min_select and max_select is checked in code (apps/web/lib/actions/menu/selection.ts);
-- the stored bounds are enforced here.

-- ---------------------------------------------------------------------------------------------
-- menu_categories
-- ---------------------------------------------------------------------------------------------
create table public.menu_categories (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text check (description is null or char_length(description) <= 1000),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint menu_categories_org_id_id_key unique (org_id, id)
);

create index menu_categories_org_sort_idx on public.menu_categories (org_id, sort_order);

-- ---------------------------------------------------------------------------------------------
-- menu_items
-- ---------------------------------------------------------------------------------------------
create table public.menu_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  category_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text check (description is null or char_length(description) <= 1000),
  -- Object path in the menu image bucket: <org_id>/<item_id>/... (M2-BE-09).
  image_path text check (image_path is null or char_length(image_path) between 1 and 300),
  price integer not null check (price between 0 and 100000000),
  -- Basis points, 0 to 10000. Null means the location's rate.
  tax_bps integer check (tax_bps is null or tax_bps between 0 and 10000),
  -- A fixed set (M2-LD-02), kept in step with DIETARY_TAGS in lib/actions/menu/schemas.ts.
  dietary_tags text[] not null default '{}'
    check (
      dietary_tags <@ array[
        'halal', 'vegetarian', 'vegan', 'spicy', 'contains_pork', 'contains_alcohol',
        'contains_nuts', 'contains_seafood', 'gluten_free', 'dairy_free'
      ]::text[]
      and cardinality(dietary_tags) <= 10
    ),
  is_published boolean not null default false,
  sort_order integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint menu_items_org_id_id_key unique (org_id, id),
  constraint menu_items_category_fkey
    foreign key (org_id, category_id) references public.menu_categories (org_id, id) on delete restrict
);

create index menu_items_category_idx on public.menu_items (org_id, category_id, sort_order);

-- ---------------------------------------------------------------------------------------------
-- item_variants: zero variants is allowed; at most one is the default.
-- ---------------------------------------------------------------------------------------------
create table public.item_variants (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  item_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  -- Absolute: it replaces the item's price.
  price integer not null check (price between 0 and 100000000),
  sort_order integer not null default 0,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint item_variants_org_id_id_key unique (org_id, id),
  constraint item_variants_item_fkey
    foreign key (org_id, item_id) references public.menu_items (org_id, id) on delete restrict
);

create index item_variants_item_idx on public.item_variants (org_id, item_id, sort_order);
create unique index item_variants_one_default_idx on public.item_variants (item_id) where is_default;

-- ---------------------------------------------------------------------------------------------
-- modifier_groups, the items they attach to, and their modifiers
-- ---------------------------------------------------------------------------------------------
create table public.modifier_groups (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  -- How many modifiers a customer must / may pick. 0 means optional. max_select 1 is a single choice.
  min_select integer not null default 0,
  max_select integer not null default 1,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint modifier_groups_org_id_id_key unique (org_id, id),
  constraint modifier_groups_min_select_check check (min_select >= 0),
  constraint modifier_groups_max_select_check check (max_select >= 1 and max_select >= min_select)
);

create index modifier_groups_org_sort_idx on public.modifier_groups (org_id, sort_order);

-- A group can be reused by many items ("Spice level").
create table public.item_modifier_groups (
  org_id uuid not null references public.organizations (id) on delete cascade,
  item_id uuid not null,
  group_id uuid not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (item_id, group_id),
  constraint item_modifier_groups_item_fkey
    foreign key (org_id, item_id) references public.menu_items (org_id, id) on delete restrict,
  constraint item_modifier_groups_group_fkey
    foreign key (org_id, group_id) references public.modifier_groups (org_id, id) on delete restrict
);

create index item_modifier_groups_group_idx on public.item_modifier_groups (org_id, group_id);

create table public.modifiers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  group_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  -- Added to the price; 0 or more.
  price_delta integer not null default 0 check (price_delta between 0 and 100000000),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint modifiers_org_id_id_key unique (org_id, id),
  constraint modifiers_group_fkey
    foreign key (org_id, group_id) references public.modifier_groups (org_id, id) on delete restrict
);

create index modifiers_group_idx on public.modifiers (org_id, group_id, sort_order);

-- ---------------------------------------------------------------------------------------------
-- updated_at
-- ---------------------------------------------------------------------------------------------
create trigger menu_categories_set_updated_at before update on public.menu_categories
  for each row execute function private.set_updated_at();
create trigger menu_items_set_updated_at before update on public.menu_items
  for each row execute function private.set_updated_at();
create trigger item_variants_set_updated_at before update on public.item_variants
  for each row execute function private.set_updated_at();
create trigger modifier_groups_set_updated_at before update on public.modifier_groups
  for each row execute function private.set_updated_at();
create trigger modifiers_set_updated_at before update on public.modifiers
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------------------------
-- RLS and grants. Read: any active member. Write: menu.manage. The organization is checked on
-- every row, so another tenant's user can neither read nor write. Menu items have no delete
-- grant: they are archived. Join rows are changed by delete and insert, never updated.
-- ---------------------------------------------------------------------------------------------
alter table public.menu_categories enable row level security;
alter table public.menu_items enable row level security;
alter table public.item_variants enable row level security;
alter table public.modifier_groups enable row level security;
alter table public.item_modifier_groups enable row level security;
alter table public.modifiers enable row level security;

do $$
declare
  t text;
begin
  foreach t in array array[
    'menu_categories', 'menu_items', 'item_variants', 'modifier_groups', 'item_modifier_groups', 'modifiers'
  ] loop
    execute format(
      'create policy %I on public.%I for select to authenticated using ((select private.is_org_member(org_id)))',
      t || '_select_member', t
    );
    execute format(
      'create policy %I on public.%I for insert to authenticated with check ((select private.has_permission(org_id, %L)))',
      t || '_insert_manage', t, 'menu.manage'
    );
    -- Items are archived, not deleted: no delete grant, so no delete policy.
    if t <> 'menu_items' then
      execute format(
        'create policy %I on public.%I for delete to authenticated using ((select private.has_permission(org_id, %L)))',
        t || '_delete_manage', t, 'menu.manage'
      );
    end if;
  end loop;

  -- Update: every table but the join table. Both the old and the new row must be the caller's.
  foreach t in array array['menu_categories', 'menu_items', 'item_variants', 'modifier_groups', 'modifiers'] loop
    execute format(
      'create policy %I on public.%I for update to authenticated using ((select private.has_permission(org_id, %L))) with check ((select private.has_permission(org_id, %L)))',
      t || '_update_manage', t, 'menu.manage', 'menu.manage'
    );
  end loop;
end;
$$;

grant select, insert, update, delete on table
  public.menu_categories, public.item_variants, public.modifier_groups, public.modifiers
  to authenticated, service_role;
grant select, insert, update on table public.menu_items to authenticated, service_role;
grant select, insert, delete on table public.item_modifier_groups to authenticated, service_role;
