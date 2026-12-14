-- M2-BE-06: the menu schema. Stored bounds (min/max selections, prices, names, dietary tags, one
-- default variant), tenant isolation, menu.manage writes, archived items keep their rows.
begin;
select plan(49);

-- ---------------------------------------------------------------------------------------------
-- Fixture: two organizations. 1 owner A, 2 cashier A (reads, no menu.manage), 3 owner B, 4 outsider.
-- ---------------------------------------------------------------------------------------------
insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'menu' || n || '@example.test'
from generate_series(1, 4) n;

insert into public.organizations (id, name, slug) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'A', 'menu-a'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'B', 'menu-b');

insert into public.packages (key, name, max_locations) values ('test_menu', 'Menu (test)', 2);
insert into public.subscriptions (org_id, package_id, status)
select o.id, p.id, 'active'
from public.organizations o, public.packages p
where o.slug in ('menu-a', 'menu-b') and p.key = 'test_menu';

insert into public.organization_members (org_id, user_id, role_id)
select r.org_id, ('00000000-0000-0000-0000-0000000000' || lpad(v.n::text, 2, '0'))::uuid, r.id
from (values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'::uuid, 1, 'owner'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'::uuid, 2, 'cashier'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'::uuid, 3, 'owner')
) v(org_id, n, key)
join public.roles r on r.org_id = v.org_id and r.system_key = v.key;

create function pg_temp.act_as(p_user int) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-0000000000' || lpad(p_user::text, 2, '0'), 'role', 'authenticated')::text,
    true);
$$;
grant execute on function pg_temp.act_as(int) to authenticated;

-- Rows a statement changed (RLS hides rather than refuses an update or delete).
create function pg_temp.affected(p_sql text) returns int language plpgsql as $$
declare n int;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return n;
end;
$$;
grant execute on function pg_temp.affected(text) to authenticated;

select ok(not has_table_privilege('anon', 'public.menu_items', 'select'), 'anon reads nothing');
select ok(not has_table_privilege('authenticated', 'public.menu_items', 'delete'), 'items have no delete grant');
select ok(
  (select bool_and(c.relrowsecurity) from pg_class c
   where c.oid in ('public.menu_categories'::regclass, 'public.menu_items'::regclass, 'public.item_variants'::regclass,
                   'public.modifier_groups'::regclass, 'public.item_modifier_groups'::regclass, 'public.modifiers'::regclass)),
  'RLS is on for every menu table'
);

-- ---------------------------------------------------------------------------------------------
-- The owner builds a menu
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as(1);

select lives_ok($$
  insert into public.menu_categories (id, org_id, name, sort_order)
  values ('c1000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Mains', 1)
$$, 'owner adds a category');

select lives_ok($$
  insert into public.menu_items (id, org_id, category_id, name, price, tax_bps, dietary_tags, is_published)
  values ('11000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
          'c1000000-0000-0000-0000-000000000001', 'Nasi Goreng', 25000, null, array['halal', 'spicy'], true)
$$, 'owner adds an item (tax null = the location''s rate)');

select lives_ok($$
  insert into public.item_variants (id, org_id, item_id, name, price, is_default) values
    ('a1000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11000000-0000-0000-0000-000000000001', 'Regular', 25000, true),
    ('a1000000-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11000000-0000-0000-0000-000000000001', 'Large', 32000, false)
$$, 'owner adds variants with absolute prices');

select lives_ok($$
  insert into public.modifier_groups (id, org_id, name, min_select, max_select) values
    ('90000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Spice level', 1, 1),
    ('90000000-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Extras', 0, 3)
$$, 'owner adds a required single choice and an optional multi choice');

select lives_ok($$
  insert into public.modifiers (org_id, group_id, name, price_delta) values
    ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '90000000-0000-0000-0000-000000000001', 'Mild', 0),
    ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '90000000-0000-0000-0000-000000000002', 'Egg', 5000)
$$, 'owner adds modifiers');

select lives_ok($$
  insert into public.item_modifier_groups (org_id, item_id, group_id, sort_order) values
    ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000001', 1),
    ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000002', 2)
$$, 'one group can attach to an item (and be reused by others)');

select lives_ok($$
  insert into public.menu_items (org_id, category_id, name, price)
  values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1000000-0000-0000-0000-000000000001', 'Water', 0)
$$, 'an item with no variants, no modifiers and price 0 is allowed');

-- ---------------------------------------------------------------------------------------------
-- Stored bounds
-- ---------------------------------------------------------------------------------------------
select throws_ok($$insert into public.modifier_groups (org_id, name, min_select, max_select) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'x', -1, 1)$$, '23514', null, 'min_select below 0 refused');
select throws_ok($$insert into public.modifier_groups (org_id, name, min_select, max_select) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'x', 0, 0)$$, '23514', null, 'max_select below 1 refused');
select throws_ok($$insert into public.modifier_groups (org_id, name, min_select, max_select) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'x', 3, 2)$$, '23514', null, 'max_select below min_select refused');
select lives_ok($$insert into public.modifier_groups (org_id, name, min_select, max_select) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'exact', 2, 2)$$, 'min equal to max is allowed');
select throws_ok($$update public.modifier_groups set max_select = 0 where id = '90000000-0000-0000-0000-000000000002'$$, '23514', null, 'an update cannot break the bounds either');
select throws_ok($$update public.modifier_groups set min_select = 4 where id = '90000000-0000-0000-0000-000000000002'$$, '23514', null, 'raising min above max is refused');

select throws_ok($$insert into public.menu_items (org_id, category_id, name, price) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1000000-0000-0000-0000-000000000001', 'x', -1)$$, '23514', null, 'negative price refused');
select throws_ok($$insert into public.menu_items (org_id, category_id, name, price) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1000000-0000-0000-0000-000000000001', 'x', 100000001)$$, '23514', null, 'price above 100,000,000 refused');
select lives_ok($$insert into public.menu_items (org_id, category_id, name, price) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1000000-0000-0000-0000-000000000001', 'top', 100000000)$$, 'price 100,000,000 is allowed');
select throws_ok($$insert into public.menu_items (org_id, category_id, name, price, tax_bps) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1000000-0000-0000-0000-000000000001', 'x', 1, 10001)$$, '23514', null, 'tax above 100% refused');
select throws_ok($$insert into public.item_variants (org_id, item_id, name, price) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11000000-0000-0000-0000-000000000001', 'x', -5)$$, '23514', null, 'negative variant price refused');
select throws_ok($$insert into public.modifiers (org_id, group_id, name, price_delta) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '90000000-0000-0000-0000-000000000002', 'x', -1)$$, '23514', null, 'negative modifier price refused');
select throws_ok($$insert into public.menu_categories (org_id, name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '   ')$$, '23514', null, 'blank name refused');
select throws_ok($$insert into public.menu_categories (org_id, name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', repeat('a', 121))$$, '23514', null, 'name over 120 characters refused');
select throws_ok($$insert into public.menu_items (org_id, category_id, name, price, dietary_tags) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1000000-0000-0000-0000-000000000001', 'x', 1, array['halal', 'kosher'])$$, '23514', null, 'a dietary tag outside the fixed set refused');
select throws_ok($$insert into public.item_variants (org_id, item_id, name, price, is_default) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11000000-0000-0000-0000-000000000001', 'Second default', 1, true)$$, '23505', null, 'only one default variant per item');

-- ---------------------------------------------------------------------------------------------
-- A row can't point at another organization's parent
-- ---------------------------------------------------------------------------------------------
reset role;
insert into public.menu_categories (id, org_id, name) values ('c2000000-0000-0000-0000-000000000001', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'B mains');
insert into public.menu_items (id, org_id, category_id, name, price)
values ('12000000-0000-0000-0000-000000000001', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'c2000000-0000-0000-0000-000000000001', 'B dish', 10000);
select throws_ok(
  $$insert into public.menu_items (org_id, category_id, name, price) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c2000000-0000-0000-0000-000000000001', 'x', 1)$$,
  '23503', null, 'an item cannot sit in another organization''s category'
);
select throws_ok(
  $$insert into public.item_modifier_groups (org_id, item_id, group_id) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '12000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000001')$$,
  '23503', null, 'a group cannot attach to another organization''s item'
);

-- ---------------------------------------------------------------------------------------------
-- Isolation and permission
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as(3);
select is((select count(*)::int from public.menu_items), 1, 'owner B sees only B''s item');
select is_empty($$select 1 from public.modifier_groups$$, 'owner B sees none of A''s groups');
select throws_ok(
  $$insert into public.menu_categories (org_id, name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'intruder')$$,
  '42501', null, 'owner B cannot write into A'
);
select is(pg_temp.affected($$update public.menu_items set price = 1 where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$), 0, 'owner B cannot update A''s items'
);
select is(pg_temp.affected($$delete from public.modifiers where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$), 0, 'owner B cannot delete A''s modifiers'
);
select throws_ok(
  $$update public.menu_items set org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' where id = '12000000-0000-0000-0000-000000000001'$$,
  '42501', null, 'an item cannot be moved into another organization'
);

select pg_temp.act_as(4);
select is_empty($$select 1 from public.menu_items$$, 'a non-member sees nothing');
select throws_ok(
  $$insert into public.menu_categories (org_id, name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'x')$$,
  '42501', null, 'a non-member cannot write'
);

select pg_temp.act_as(2);
select is((select count(*)::int from public.menu_items where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 3, 'a cashier reads the menu');
select throws_ok(
  $$insert into public.menu_categories (org_id, name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'x')$$,
  '42501', null, 'a cashier cannot write (no menu.manage)'
);
select is(pg_temp.affected($$update public.menu_items set price = 1$$), 0, 'a cashier cannot update'
);
select is(pg_temp.affected($$delete from public.modifiers$$), 0, 'a cashier cannot delete'
);

-- ---------------------------------------------------------------------------------------------
-- Archiving keeps the rows
-- ---------------------------------------------------------------------------------------------
select pg_temp.act_as(1);
select lives_ok(
  $$update public.menu_items set archived_at = now(), is_published = false where id = '11000000-0000-0000-0000-000000000001'$$,
  'owner archives an item'
);
select is(
  (select count(*)::int from public.item_variants where item_id = '11000000-0000-0000-0000-000000000001'), 2,
  'the archived item keeps its variants'
);
select is(
  (select count(*)::int from public.item_modifier_groups where item_id = '11000000-0000-0000-0000-000000000001'), 2,
  'and its modifier groups'
);
select throws_ok($$delete from public.menu_items where id = '11000000-0000-0000-0000-000000000001'$$, '42501', null, 'an item cannot be deleted, only archived');
select throws_ok(
  $$delete from public.modifier_groups where id = '90000000-0000-0000-0000-000000000001'$$,
  '23503', null, 'a group in use cannot be deleted'
);
select throws_ok(
  $$delete from public.menu_categories where id = 'c1000000-0000-0000-0000-000000000001'$$,
  '23503', null, 'a category with items cannot be deleted'
);
select lives_ok($$delete from public.item_modifier_groups where group_id = '90000000-0000-0000-0000-000000000002'$$, 'a group can be detached from an item');
select is((select count(*)::int from public.modifier_groups where id = '90000000-0000-0000-0000-000000000002'), 1, 'detaching keeps the group');

select has_trigger('public', 'menu_items', 'menu_items_set_updated_at', 'updated_at is maintained by a trigger');

select * from finish();
rollback;
