-- M2-BE-08: the menu's multi-row writes, each one transaction (all or nothing).
--
--   save_menu_item     an item with its variants and its modifier-group links
--   save_modifier_group a group with its modifiers
--   reorder_menu       one call saves the whole order of one list
--
-- Single-row edits (a category, publishing, archiving) go straight to the tables under RLS. These
-- run as the caller's permission (menu.manage, checked here) with the table owner's rights, so the
-- caller needs no direct grant for the child rows. Message codes are RAISE messages the server maps
-- to message keys.

-- ---------------------------------------------------------------------------------------------
-- save_menu_item
-- p_item_id null creates the item. p_variants is an array of
--   {"id": uuid|null, "name": text, "price": int, "isDefault": bool}
-- in display order; a variant of the item that is not in the list is deleted, one with an id is
-- updated, one without is added. At most one is the default. p_group_ids are the modifier groups
-- attached to the item, in display order; a group not in the list is detached. image_path is not
-- touched here (images are M2-BE-09).
-- ---------------------------------------------------------------------------------------------
create function public.save_menu_item(
  p_org_id uuid,
  p_item_id uuid,
  p_category_id uuid,
  p_name text,
  p_description text,
  p_price integer,
  p_tax_bps integer,
  p_dietary_tags text[],
  p_is_published boolean,
  p_variants jsonb default '[]'::jsonb,
  p_group_ids uuid[] default '{}'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_item uuid := p_item_id;
  v_variants jsonb := coalesce(p_variants, '[]'::jsonb);
  v_groups uuid[] := coalesce(p_group_ids, '{}');
  v_variant jsonb;
  v_ord integer;
  v_vid uuid;
  v_defaults integer;
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  if not private.has_permission(p_org_id, 'menu.manage') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if char_length(v_name) not between 1 and 120 then
    raise exception 'NAME_INVALID' using errcode = 'P0001';
  end if;
  if jsonb_typeof(v_variants) <> 'array' or jsonb_array_length(v_variants) > 50 then
    raise exception 'VARIANTS_INVALID' using errcode = 'P0001';
  end if;
  if cardinality(v_groups) > 20 or cardinality(v_groups) <> (select count(distinct g) from unnest(v_groups) g) then
    raise exception 'GROUPS_INVALID' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.menu_categories c where c.id = p_category_id and c.org_id = p_org_id) then
    raise exception 'CATEGORY_NOT_FOUND' using errcode = 'P0001';
  end if;
  if (select count(*) from public.modifier_groups g where g.org_id = p_org_id and g.id = any (v_groups))
     <> cardinality(v_groups) then
    raise exception 'GROUP_NOT_FOUND' using errcode = 'P0001';
  end if;
  select count(*) into v_defaults
  from jsonb_array_elements(v_variants) e where (e ->> 'isDefault')::boolean is true;
  if v_defaults > 1 then
    raise exception 'VARIANTS_INVALID' using errcode = 'P0001';
  end if;

  if v_item is null then
    insert into public.menu_items (
      org_id, category_id, name, description, price, tax_bps, dietary_tags, is_published
    ) values (
      p_org_id, p_category_id, v_name, nullif(btrim(coalesce(p_description, '')), ''),
      p_price, p_tax_bps, coalesce(p_dietary_tags, '{}'), coalesce(p_is_published, false)
    ) returning id into v_item;
  else
    -- Lock the item so two saves of it don't interleave.
    perform 1 from public.menu_items i where i.id = v_item and i.org_id = p_org_id for update;
    if not found then
      raise exception 'ITEM_NOT_FOUND' using errcode = 'P0001';
    end if;
    update public.menu_items
    set category_id = p_category_id,
        name = v_name,
        description = nullif(btrim(coalesce(p_description, '')), ''),
        price = p_price,
        tax_bps = p_tax_bps,
        dietary_tags = coalesce(p_dietary_tags, '{}'),
        is_published = coalesce(p_is_published, false)
    where id = v_item;
  end if;

  -- Variants. Drop the ones not listed, clear every default (the unique index allows one), then
  -- write the list in order.
  delete from public.item_variants v
  where v.item_id = v_item
    and v.id not in (
      select (e ->> 'id')::uuid from jsonb_array_elements(v_variants) e where e ->> 'id' is not null
    );
  update public.item_variants set is_default = false where item_id = v_item and is_default;

  v_ord := 0;
  for v_variant in select * from jsonb_array_elements(v_variants) loop
    v_vid := nullif(v_variant ->> 'id', '')::uuid;
    if v_vid is not null then
      update public.item_variants
      set name = btrim(v_variant ->> 'name'),
          price = (v_variant ->> 'price')::integer,
          sort_order = v_ord,
          is_default = coalesce((v_variant ->> 'isDefault')::boolean, false)
      where id = v_vid and item_id = v_item and org_id = p_org_id;
      if not found then
        raise exception 'VARIANT_NOT_FOUND' using errcode = 'P0001';
      end if;
    else
      insert into public.item_variants (org_id, item_id, name, price, sort_order, is_default)
      values (
        p_org_id, v_item, btrim(v_variant ->> 'name'), (v_variant ->> 'price')::integer, v_ord,
        coalesce((v_variant ->> 'isDefault')::boolean, false)
      );
    end if;
    v_ord := v_ord + 1;
  end loop;

  -- Modifier-group links.
  delete from public.item_modifier_groups l
  where l.item_id = v_item and not (l.group_id = any (v_groups));
  insert into public.item_modifier_groups (org_id, item_id, group_id, sort_order)
  select p_org_id, v_item, g.group_id, g.ord - 1
  from unnest(v_groups) with ordinality as g(group_id, ord)
  on conflict (item_id, group_id) do update set sort_order = excluded.sort_order;

  perform private.write_audit(
    p_org_id, case when p_item_id is null then 'menu.item_created' else 'menu.item_updated' end,
    'menu_item', v_item::text, '{}'::jsonb
  );
  return v_item;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- save_modifier_group
-- p_modifiers is an array of {"id": uuid|null, "name": text, "priceDelta": int, "isActive": bool}
-- in display order. A modifier of the group that is not listed is deleted.
-- ---------------------------------------------------------------------------------------------
create function public.save_modifier_group(
  p_org_id uuid,
  p_group_id uuid,
  p_name text,
  p_min_select integer,
  p_max_select integer,
  p_modifiers jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_group uuid := p_group_id;
  v_mods jsonb := coalesce(p_modifiers, '[]'::jsonb);
  v_mod jsonb;
  v_ord integer;
  v_mid uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  if not private.has_permission(p_org_id, 'menu.manage') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if char_length(v_name) not between 1 and 120 then
    raise exception 'NAME_INVALID' using errcode = 'P0001';
  end if;
  if jsonb_typeof(v_mods) <> 'array' or jsonb_array_length(v_mods) > 100 then
    raise exception 'MODIFIERS_INVALID' using errcode = 'P0001';
  end if;

  if v_group is null then
    insert into public.modifier_groups (org_id, name, min_select, max_select)
    values (p_org_id, v_name, p_min_select, p_max_select)
    returning id into v_group;
  else
    perform 1 from public.modifier_groups g where g.id = v_group and g.org_id = p_org_id for update;
    if not found then
      raise exception 'GROUP_NOT_FOUND' using errcode = 'P0001';
    end if;
    update public.modifier_groups
    set name = v_name, min_select = p_min_select, max_select = p_max_select
    where id = v_group;
  end if;

  delete from public.modifiers m
  where m.group_id = v_group
    and m.id not in (
      select (e ->> 'id')::uuid from jsonb_array_elements(v_mods) e where e ->> 'id' is not null
    );

  v_ord := 0;
  for v_mod in select * from jsonb_array_elements(v_mods) loop
    v_mid := nullif(v_mod ->> 'id', '')::uuid;
    if v_mid is not null then
      update public.modifiers
      set name = btrim(v_mod ->> 'name'),
          price_delta = (v_mod ->> 'priceDelta')::integer,
          is_active = coalesce((v_mod ->> 'isActive')::boolean, true),
          sort_order = v_ord
      where id = v_mid and group_id = v_group and org_id = p_org_id;
      if not found then
        raise exception 'MODIFIER_NOT_FOUND' using errcode = 'P0001';
      end if;
    else
      insert into public.modifiers (org_id, group_id, name, price_delta, is_active, sort_order)
      values (
        p_org_id, v_group, btrim(v_mod ->> 'name'), (v_mod ->> 'priceDelta')::integer,
        coalesce((v_mod ->> 'isActive')::boolean, true), v_ord
      );
    end if;
    v_ord := v_ord + 1;
  end loop;

  perform private.write_audit(
    p_org_id, case when p_group_id is null then 'menu.group_created' else 'menu.group_updated' end,
    'modifier_group', v_group::text, '{}'::jsonb
  );
  return v_group;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- delete_modifier_group: the group and its modifiers, or nothing. A group still attached to an item
-- is refused by its foreign key (23503) and the modifiers stay.
-- ---------------------------------------------------------------------------------------------
create function public.delete_modifier_group(p_org_id uuid, p_group_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  if not private.has_permission(p_org_id, 'menu.manage') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  perform 1 from public.modifier_groups g where g.id = p_group_id and g.org_id = p_org_id for update;
  if not found then
    raise exception 'GROUP_NOT_FOUND' using errcode = 'P0001';
  end if;
  delete from public.modifiers m where m.group_id = p_group_id and m.org_id = p_org_id;
  delete from public.modifier_groups g where g.id = p_group_id and g.org_id = p_org_id;
  perform private.write_audit(p_org_id, 'menu.group_deleted', 'modifier_group', p_group_id::text, '{}'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- reorder_menu: sort_order = position in p_ids, for one list. Every id must be a row of that kind
-- in the organization (an unknown or foreign id refuses the whole call). The ids are the whole
-- list the screen shows; rows left out keep their old sort_order.
--   categories  the organization's categories
--   items       items (the caller sends one category's items)
--   groups      modifier groups
--   variants    one item's variants       (p_parent_id = the item)
--   modifiers   one group's modifiers     (p_parent_id = the group)
-- ---------------------------------------------------------------------------------------------
create function public.reorder_menu(
  p_org_id uuid,
  p_kind text,
  p_ids uuid[],
  p_parent_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[] := coalesce(p_ids, '{}');
  v_done integer;
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  if not private.has_permission(p_org_id, 'menu.manage') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if cardinality(v_ids) > 500 or cardinality(v_ids) <> (select count(distinct i) from unnest(v_ids) i) then
    raise exception 'REORDER_INVALID' using errcode = 'P0001';
  end if;

  if p_kind = 'categories' then
    update public.menu_categories t set sort_order = o.ord - 1
    from unnest(v_ids) with ordinality o(id, ord)
    where t.id = o.id and t.org_id = p_org_id;
  elsif p_kind = 'items' then
    update public.menu_items t set sort_order = o.ord - 1
    from unnest(v_ids) with ordinality o(id, ord)
    where t.id = o.id and t.org_id = p_org_id;
  elsif p_kind = 'groups' then
    update public.modifier_groups t set sort_order = o.ord - 1
    from unnest(v_ids) with ordinality o(id, ord)
    where t.id = o.id and t.org_id = p_org_id;
  elsif p_kind = 'variants' then
    update public.item_variants t set sort_order = o.ord - 1
    from unnest(v_ids) with ordinality o(id, ord)
    where t.id = o.id and t.org_id = p_org_id and t.item_id = p_parent_id;
  elsif p_kind = 'modifiers' then
    update public.modifiers t set sort_order = o.ord - 1
    from unnest(v_ids) with ordinality o(id, ord)
    where t.id = o.id and t.org_id = p_org_id and t.group_id = p_parent_id;
  else
    raise exception 'REORDER_INVALID' using errcode = 'P0001';
  end if;

  get diagnostics v_done = row_count;
  if v_done <> cardinality(v_ids) then
    raise exception 'REORDER_INVALID' using errcode = 'P0001'; -- rolls the whole call back
  end if;
end;
$$;

revoke all on function public.save_menu_item(uuid, uuid, uuid, text, text, integer, integer, text[], boolean, jsonb, uuid[]) from public, anon;
revoke all on function public.save_modifier_group(uuid, uuid, text, integer, integer, jsonb) from public, anon;
revoke all on function public.delete_modifier_group(uuid, uuid) from public, anon;
revoke all on function public.reorder_menu(uuid, text, uuid[], uuid) from public, anon;
grant execute on function public.save_menu_item(uuid, uuid, uuid, text, text, integer, integer, text[], boolean, jsonb, uuid[]) to authenticated;
grant execute on function public.save_modifier_group(uuid, uuid, text, integer, integer, jsonb) to authenticated;
grant execute on function public.delete_modifier_group(uuid, uuid) to authenticated;
grant execute on function public.reorder_menu(uuid, text, uuid[], uuid) to authenticated;
