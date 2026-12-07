-- M2-BE-08: save_menu_item, save_modifier_group and reorder_menu. Permission, tenant isolation,
-- and all or nothing (a failed save leaves nothing half-written).
begin;
select plan(55);

insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mact' || n || '@example.test'
from generate_series(1, 4) n;
-- 1 owner A, 2 cashier A, 3 owner B, 4 outsider

insert into public.organizations (id, name, slug) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'A', 'mact-a'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'B', 'mact-b');
insert into public.packages (key, name, max_locations) values ('test_mact', 'Menu actions (test)', 2);
insert into public.subscriptions (org_id, package_id, status)
select o.id, p.id, 'active' from public.organizations o, public.packages p
where o.slug in ('mact-a', 'mact-b') and p.key = 'test_mact';
insert into public.organization_members (org_id, user_id, role_id)
select r.org_id, ('00000000-0000-0000-0000-0000000000' || lpad(v.n::text, 2, '0'))::uuid, r.id
from (values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'::uuid, 1, 'owner'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'::uuid, 2, 'cashier'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'::uuid, 3, 'owner')
) v(org_id, n, key)
join public.roles r on r.org_id = v.org_id and r.system_key = v.key;

insert into public.menu_categories (id, org_id, name) values
  ('c1000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Mains'),
  ('c1000000-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Drinks'),
  ('c2000000-0000-0000-0000-000000000001', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'B mains');
insert into public.modifier_groups (id, org_id, name, min_select, max_select) values
  ('90000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Spice', 1, 1),
  ('90000000-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Extras', 0, 3),
  ('9b000000-0000-0000-0000-000000000001', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'B group', 0, 1);

create function pg_temp.act_as(p_user int) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-0000000000' || lpad(p_user::text, 2, '0'), 'role', 'authenticated')::text,
    true);
$$;
grant execute on function pg_temp.act_as(int) to authenticated;
create function pg_temp.keep(p_name text, p_val uuid) returns void language plpgsql as $$
begin perform set_config('t.' || p_name, p_val::text, true); end $$;
grant execute on function pg_temp.keep(text, uuid) to authenticated;

set local role authenticated;
select pg_temp.act_as(1);

-- ---------------------------------------------------------------------------------------------
-- save_menu_item
-- ---------------------------------------------------------------------------------------------
select lives_ok($$
  select pg_temp.keep('item', public.save_menu_item(
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', null, 'c1000000-0000-0000-0000-000000000001',
    '  Nasi Goreng ', ' tasty ', 25000, null, array['halal'], true,
    '[{"name":"Regular","price":25000,"isDefault":true},{"name":"Large","price":32000,"isDefault":false}]'::jsonb,
    array['90000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000002']::uuid[]))
$$, 'creates an item with variants and modifier links in one call');

select results_eq(
  $$select name, description, price, tax_bps, is_published from public.menu_items where id = current_setting('t.item')::uuid$$,
  $$values ('Nasi Goreng', 'tasty', 25000, null::integer, true)$$,
  'trimmed fields stored'
);
select results_eq(
  $$select name, price, is_default, sort_order from public.item_variants where item_id = current_setting('t.item')::uuid order by sort_order$$,
  $$values ('Regular', 25000, true, 0), ('Large', 32000, false, 1)$$,
  'variants stored in order, one default'
);
select results_eq(
  $$select group_id, sort_order from public.item_modifier_groups where item_id = current_setting('t.item')::uuid order by sort_order$$,
  $$values ('90000000-0000-0000-0000-000000000001'::uuid, 0), ('90000000-0000-0000-0000-000000000002'::uuid, 1)$$,
  'groups linked in order'
);

-- Edit: keep Large (renamed), drop Regular, add Small as the default, swap the group list.
select lives_ok($$
  select pg_temp.keep('v_large', (select id from public.item_variants where item_id = current_setting('t.item')::uuid and name = 'Large'))
$$, 'note the Large variant');
select lives_ok($$
  select public.save_menu_item(
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', current_setting('t.item')::uuid, 'c1000000-0000-0000-0000-000000000002',
    'Nasi Goreng Special', null, 27000, 1100, array['halal', 'spicy'], false,
    jsonb_build_array(
      jsonb_build_object('name', 'Small', 'price', 20000, 'isDefault', true),
      jsonb_build_object('id', current_setting('t.v_large'), 'name', 'Big', 'price', 34000, 'isDefault', false)),
    array['90000000-0000-0000-0000-000000000002']::uuid[])
$$, 'edits the item');
select results_eq(
  $$select name, price, is_default, sort_order from public.item_variants where item_id = current_setting('t.item')::uuid order by sort_order$$,
  $$values ('Small', 20000, true, 0), ('Big', 34000, false, 1)$$,
  'variants replaced: one kept by id and renamed, one removed, one added'
);
select is(
  (select id from public.item_variants where item_id = current_setting('t.item')::uuid and name = 'Big'), current_setting('t.v_large')::uuid,
  'the kept variant keeps its id'
);
select results_eq(
  $$select group_id from public.item_modifier_groups where item_id = current_setting('t.item')::uuid$$,
  $$values ('90000000-0000-0000-0000-000000000002'::uuid)$$,
  'a group not listed is detached'
);
select results_eq(
  $$select category_id, price, tax_bps, is_published, description from public.menu_items where id = current_setting('t.item')::uuid$$,
  $$values ('c1000000-0000-0000-0000-000000000002'::uuid, 27000, 1100, false, null::text)$$,
  'the item fields are updated'
);

-- All or nothing: the second variant is invalid, so nothing of this save stays.
select throws_ok($$
  select public.save_menu_item(
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', current_setting('t.item')::uuid, 'c1000000-0000-0000-0000-000000000001',
    'Changed', null, 1, null, '{}', true,
    '[{"name":"OK","price":1,"isDefault":true},{"name":"Bad","price":-5,"isDefault":false}]'::jsonb,
    array['90000000-0000-0000-0000-000000000001']::uuid[])
$$, '23514', null, 'a variant with a bad price fails the whole save');
select results_eq(
  $$select name, price, category_id from public.menu_items where id = current_setting('t.item')::uuid$$,
  $$values ('Nasi Goreng Special', 27000, 'c1000000-0000-0000-0000-000000000002'::uuid)$$,
  'the item is as before the failed save'
);
select results_eq(
  $$select name from public.item_variants where item_id = current_setting('t.item')::uuid order by sort_order$$,
  $$values ('Small'), ('Big')$$,
  'its variants are as before'
);
select results_eq(
  $$select group_id from public.item_modifier_groups where item_id = current_setting('t.item')::uuid$$,
  $$values ('90000000-0000-0000-0000-000000000002'::uuid)$$,
  'its links are as before'
);

select throws_ok($$
  select public.save_menu_item('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', null, 'c1000000-0000-0000-0000-000000000001',
    'Ghost', null, 1, null, '{}', true, '[{"name":"Bad","price":-5,"isDefault":false}]'::jsonb, '{}')
$$, '23514', null, 'a failed create is refused');
select is((select count(*)::int from public.menu_items where name = 'Ghost'), 0, 'and leaves no item behind');

select throws_ok($$select public.save_menu_item('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', null, 'c1000000-0000-0000-0000-000000000001', 'x', null, 1, null, '{}', true,
  '[{"name":"a","price":1,"isDefault":true},{"name":"b","price":1,"isDefault":true}]'::jsonb, '{}')$$, 'P0001', 'VARIANTS_INVALID', 'two default variants refused');
select throws_ok($$select public.save_menu_item('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', null, 'c2000000-0000-0000-0000-000000000001', 'x', null, 1, null, '{}', true, '[]', '{}')$$, 'P0001', 'CATEGORY_NOT_FOUND', 'another org''s category refused');
select throws_ok($$select public.save_menu_item('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', null, 'c1000000-0000-0000-0000-000000000001', 'x', null, 1, null, '{}', true, '[]', array['9b000000-0000-0000-0000-000000000001']::uuid[])$$, 'P0001', 'GROUP_NOT_FOUND', 'another org''s group refused');
select throws_ok($$select public.save_menu_item('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', current_setting('t.item')::uuid, 'c1000000-0000-0000-0000-000000000001', 'x', null, 1, null, '{}', true,
  '[{"id":"00000000-0000-0000-0000-00000000dead","name":"a","price":1,"isDefault":false}]'::jsonb, '{}')$$, 'P0001', 'VARIANT_NOT_FOUND', 'an unknown variant id refused');
select throws_ok($$select public.save_menu_item('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '00000000-0000-0000-0000-00000000dead', 'c1000000-0000-0000-0000-000000000001', 'x', null, 1, null, '{}', true, '[]', '{}')$$, 'P0001', 'ITEM_NOT_FOUND', 'an unknown item refused');
select throws_ok($$select public.save_menu_item('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', null, 'c1000000-0000-0000-0000-000000000001', '   ', null, 1, null, '{}', true, '[]', '{}')$$, 'P0001', 'NAME_INVALID', 'a blank name refused');
select throws_ok($$select public.save_menu_item('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', null, 'c1000000-0000-0000-0000-000000000001', 'x', null, 1, null, array['kosher'], true, '[]', '{}')$$, '23514', null, 'a dietary tag outside the set refused');

-- ---------------------------------------------------------------------------------------------
-- save_modifier_group
-- ---------------------------------------------------------------------------------------------
select lives_ok($$
  select pg_temp.keep('group', public.save_modifier_group(
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', null, 'Sauce', 0, 2,
    '[{"name":"Chili","priceDelta":0,"isActive":true},{"name":"Cheese","priceDelta":3000,"isActive":true}]'::jsonb))
$$, 'creates a group with modifiers');
select results_eq(
  $$select name, price_delta, sort_order from public.modifiers where group_id = current_setting('t.group')::uuid order by sort_order$$,
  $$values ('Chili', 0, 0), ('Cheese', 3000, 1)$$,
  'modifiers stored in order'
);
select lives_ok($$
  select pg_temp.keep('m_cheese', (select id from public.modifiers where group_id = current_setting('t.group')::uuid and name = 'Cheese'))
$$, 'note Cheese');
select lives_ok($$
  select public.save_modifier_group('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', current_setting('t.group')::uuid, 'Sauces', 1, 1,
    jsonb_build_array(jsonb_build_object('id', current_setting('t.m_cheese'), 'name', 'Cheddar', 'priceDelta', 4000, 'isActive', false)))
$$, 'edits the group: drops Chili, renames and reprices Cheese');
select results_eq(
  $$select g.name, g.min_select, g.max_select, m.name, m.price_delta, m.is_active from public.modifier_groups g join public.modifiers m on m.group_id = g.id where g.id = current_setting('t.group')::uuid$$,
  $$values ('Sauces', 1, 1, 'Cheddar', 4000, false)$$,
  'the group and its modifiers are as saved'
);
select throws_ok($$select public.save_modifier_group('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', current_setting('t.group')::uuid, 'Renamed', 2, 1, '[]')$$, '23514', null, 'max below min refused');
select throws_ok($$select public.save_modifier_group('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', current_setting('t.group')::uuid, 'Renamed', 0, 1,
  '[{"name":"x","priceDelta":-1,"isActive":true}]')$$, '23514', null, 'a negative modifier price refused');
select is((select name from public.modifier_groups where id = current_setting('t.group')::uuid), 'Sauces', 'a failed group save changes nothing');
select is((select count(*)::int from public.modifiers where group_id = current_setting('t.group')::uuid), 1, 'nor its modifiers');
select throws_ok($$select public.save_modifier_group('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '9b000000-0000-0000-0000-000000000001', 'x', 0, 1, '[]')$$, 'P0001', 'GROUP_NOT_FOUND', 'another org''s group refused');

-- ---------------------------------------------------------------------------------------------
-- delete_modifier_group
-- ---------------------------------------------------------------------------------------------
select throws_ok($$select public.delete_modifier_group('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '90000000-0000-0000-0000-000000000002')$$, '23503', null, 'a group attached to an item cannot be deleted');
select is((select count(*)::int from public.modifier_groups where id = '90000000-0000-0000-0000-000000000002'), 1, 'and it is still there');
select lives_ok($$select public.delete_modifier_group('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', current_setting('t.group')::uuid)$$, 'an unused group is deleted with its modifiers');
select is((select count(*)::int from public.modifiers where group_id = current_setting('t.group')::uuid), 0, 'its modifiers are gone');
select is((select count(*)::int from public.modifier_groups where id = current_setting('t.group')::uuid), 0, 'and the group');
select throws_ok($$select public.delete_modifier_group('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '9b000000-0000-0000-0000-000000000001')$$, 'P0001', 'GROUP_NOT_FOUND', 'another org''s group is not found');

-- ---------------------------------------------------------------------------------------------
-- reorder_menu
-- ---------------------------------------------------------------------------------------------
select lives_ok($$select public.reorder_menu('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'categories',
  array['c1000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000001']::uuid[])$$, 'reorders categories');
select results_eq(
  $$select id, sort_order from public.menu_categories where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' order by sort_order$$,
  $$values ('c1000000-0000-0000-0000-000000000002'::uuid, 0), ('c1000000-0000-0000-0000-000000000001'::uuid, 1)$$,
  'sort_order follows the list'
);
select throws_ok($$select public.reorder_menu('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'categories',
  array['c1000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000001']::uuid[])$$, 'P0001', 'REORDER_INVALID', 'a foreign id refuses the whole call');
select results_eq(
  $$select id from public.menu_categories where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' order by sort_order$$,
  $$values ('c1000000-0000-0000-0000-000000000002'::uuid), ('c1000000-0000-0000-0000-000000000001'::uuid)$$,
  'and the order is unchanged'
);
select throws_ok($$select public.reorder_menu('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'categories',
  array['c1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001']::uuid[])$$, 'P0001', 'REORDER_INVALID', 'a repeated id refused');
select throws_ok($$select public.reorder_menu('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'tables', '{}')$$, 'P0001', 'REORDER_INVALID', 'an unknown kind refused');
select lives_ok($$select public.reorder_menu('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'variants',
  (select array_agg(id order by name desc) from public.item_variants where item_id = current_setting('t.item')::uuid), current_setting('t.item')::uuid)$$, 'reorders one item''s variants');
select throws_ok($$select public.reorder_menu('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'variants',
  (select array_agg(id) from public.item_variants where item_id = current_setting('t.item')::uuid), 'c1000000-0000-0000-0000-000000000001')$$, 'P0001', 'REORDER_INVALID', 'variants of another parent refused');

-- ---------------------------------------------------------------------------------------------
-- Permission and isolation
-- ---------------------------------------------------------------------------------------------
select pg_temp.act_as(2);
select throws_ok($$select public.save_menu_item('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', null, 'c1000000-0000-0000-0000-000000000001', 'x', null, 1, null, '{}', true, '[]', '{}')$$, '42501', 'FORBIDDEN', 'a cashier cannot save an item');
select throws_ok($$select public.save_modifier_group('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', null, 'x', 0, 1, '[]')$$, '42501', 'FORBIDDEN', 'nor a group');
select throws_ok($$select public.reorder_menu('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'categories', '{}')$$, '42501', 'FORBIDDEN', 'nor reorder');
select throws_ok($$select public.delete_modifier_group('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '90000000-0000-0000-0000-000000000001')$$, '42501', 'FORBIDDEN', 'nor delete a group');
select pg_temp.act_as(3);
select throws_ok($$select public.save_menu_item('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', null, 'c1000000-0000-0000-0000-000000000001', 'x', null, 1, null, '{}', true, '[]', '{}')$$, '42501', 'FORBIDDEN', 'another org''s owner cannot write into A');
select pg_temp.act_as(4);
select throws_ok($$select public.save_modifier_group('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', null, 'x', 0, 1, '[]')$$, '42501', 'FORBIDDEN', 'a non-member cannot');
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$select public.reorder_menu('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'categories', '{}')$$, '28000', 'UNAUTHENTICATED', 'no user refused');

reset role;
select ok(not has_function_privilege('anon', 'public.save_menu_item(uuid,uuid,uuid,text,text,integer,integer,text[],boolean,jsonb,uuid[])', 'execute'), 'anon cannot execute save_menu_item');

select * from finish();
rollback;
