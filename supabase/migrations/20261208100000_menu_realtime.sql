-- M2-BE-10: menu changes are broadcast per location.
--
-- One private Realtime broadcast channel per location: topic 'location:<location id>:menu', event
-- 'menu_changed', payload {"kind": ..., "id": ...}. IDs and a change kind only, no names or prices:
-- clients refetch through the cached reads (which also covers a reconnect).
--
--   kind            changed rows                                       id
--   item            menu_items, item_variants, item_modifier_groups   the item
--   category        menu_categories                                    the category
--   modifier_group  modifier_groups, modifiers                         the group
--   override        location_menu_overrides (price, hidden, sold out)  the item
--
-- A change to the shared menu is sent on the channel of every active location of the organization;
-- an override only on its own location. The message is written in the same transaction as the
-- change, so it is delivered only if the change commits. Repeats of one (location, kind, id) in one
-- transaction are sent once (saving an item with 30 variants is one message). A broadcast problem
-- never fails a menu write. Nothing is sent at the location's local midnight, when a sold-out date
-- lapses: clients refetch on their own schedule or on focus.

create function private.menu_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
  v_org uuid := (v_row ->> 'org_id')::uuid;
  v_kind text;
  v_id text;
  v_loc uuid;
  v_key text;
begin
  case tg_table_name
    when 'menu_items' then v_kind := 'item'; v_id := v_row ->> 'id';
    when 'item_variants' then v_kind := 'item'; v_id := v_row ->> 'item_id';
    when 'item_modifier_groups' then v_kind := 'item'; v_id := v_row ->> 'item_id';
    when 'menu_categories' then v_kind := 'category'; v_id := v_row ->> 'id';
    when 'modifier_groups' then v_kind := 'modifier_group'; v_id := v_row ->> 'id';
    when 'modifiers' then v_kind := 'modifier_group'; v_id := v_row ->> 'group_id';
    when 'location_menu_overrides' then v_kind := 'override'; v_id := v_row ->> 'item_id';
    else return null;
  end case;

  for v_loc in
    select l.id from public.locations l
    where l.org_id = v_org
      and l.is_active
      and (tg_table_name <> 'location_menu_overrides' or l.id = (v_row ->> 'location_id')::uuid)
  loop
    begin
      -- A transaction-local marker (a custom setting name must start with a letter).
      v_key := 'menu_rt.k' || md5(v_loc::text || v_kind || v_id);
      if coalesce(current_setting(v_key, true), '') = '' then
        perform set_config(v_key, '1', true);
        perform realtime.send(
          jsonb_build_object('kind', v_kind, 'id', v_id),
          'menu_changed',
          'location:' || v_loc::text || ':menu',
          true
        );
      end if;
    exception when others then
      null; -- the menu write matters more than its notification
    end;
  end loop;
  return null;
end;
$$;

revoke all on function private.menu_broadcast() from public, anon, authenticated;

create trigger menu_items_broadcast after insert or update or delete on public.menu_items
  for each row execute function private.menu_broadcast();
create trigger item_variants_broadcast after insert or update or delete on public.item_variants
  for each row execute function private.menu_broadcast();
create trigger item_modifier_groups_broadcast after insert or update or delete on public.item_modifier_groups
  for each row execute function private.menu_broadcast();
create trigger menu_categories_broadcast after insert or update or delete on public.menu_categories
  for each row execute function private.menu_broadcast();
create trigger modifier_groups_broadcast after insert or update or delete on public.modifier_groups
  for each row execute function private.menu_broadcast();
create trigger modifiers_broadcast after insert or update or delete on public.modifiers
  for each row execute function private.menu_broadcast();
create trigger location_menu_overrides_broadcast after insert or update or delete on public.location_menu_overrides
  for each row execute function private.menu_broadcast();

-- ---------------------------------------------------------------------------------------------
-- Who may join: read-only access to a menu channel for members who can reach that location
-- (Owner and Manager: every location; others: where they work), in an active organization.
-- Nobody can send from a client: there is no insert policy. A topic of any other shape is refused.
-- ---------------------------------------------------------------------------------------------
create function private.can_join_menu_channel(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select private.has_location_access(l.org_id, l.id)
      from public.locations l
      where p_topic ~ '^location:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:menu$'
        and l.id = split_part(p_topic, ':', 2)::uuid
    ),
    false
  );
$$;

revoke all on function private.can_join_menu_channel(text) from public, anon;
grant execute on function private.can_join_menu_channel(text) to authenticated;

create policy menu_channel_receive on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and (select private.can_join_menu_channel((select realtime.topic())))
  );
