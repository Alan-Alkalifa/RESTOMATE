-- M2-BE-11: create_sample_data. Once per organization, in the owner's language, all or nothing,
-- through the venue functions, and within the plan's tables limit.
begin;
select plan(30);

insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'smp' || n || '@example.test'
from generate_series(1, 5) n;
-- 1 owner EN, 2 owner ID, 3 owner small plan, 4 cashier (EN org), 5 owner of another org

insert into public.organizations (id, name, slug) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'EN', 'smp-en'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'ID', 'smp-id'),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'Small', 'smp-small'),
  ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'Other', 'smp-other');
insert into public.packages (key, name, max_locations, max_staff, max_tables) values
  ('smp_big', 'Big', 5, 10, 20),
  ('smp_four', 'Four tables', 5, 10, 4),
  ('smp_none', 'Unlimited tables', 5, 10, null);
insert into public.subscriptions (org_id, package_id, status)
select o.id, p.id, 'active' from public.organizations o
join public.packages p on p.key = case o.slug when 'smp-small' then 'smp_four' when 'smp-other' then 'smp_none' else 'smp_big' end
where o.slug like 'smp-%';
insert into public.organization_members (org_id, user_id, role_id)
select r.org_id, ('00000000-0000-0000-0000-0000000000' || lpad(v.n::text, 2, '0'))::uuid, r.id
from (values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'::uuid, 1, 'owner'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'::uuid, 2, 'owner'),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc'::uuid, 3, 'owner'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'::uuid, 4, 'cashier'),
  ('dddddddd-dddd-dddd-dddd-dddddddddddd'::uuid, 5, 'owner')
) v(org_id, n, key)
join public.roles r on r.org_id = v.org_id and r.system_key = v.key;
insert into public.locations (id, org_id, name) values
  ('a1000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'EN L'),
  ('b1000000-0000-0000-0000-000000000001', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'ID L'),
  ('c1000000-0000-0000-0000-000000000001', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 'S L'),
  ('d1000000-0000-0000-0000-000000000001', 'dddddddd-dddd-dddd-dddd-dddddddddddd', 'O L'),
  ('d1000000-0000-0000-0000-000000000002', 'dddddddd-dddd-dddd-dddd-dddddddddddd', 'O L2');

create function pg_temp.act_as(p_user int) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-0000000000' || lpad(p_user::text, 2, '0'), 'role', 'authenticated')::text,
    true);
$$;
grant execute on function pg_temp.act_as(int) to authenticated;
-- Counts as the postgres role, whatever role the test is in.
create function pg_temp.n(p_sql text) returns bigint language plpgsql security definer as $$
declare v bigint; begin execute p_sql into v; return v; end $$;
grant execute on function pg_temp.n(text) to authenticated;

select ok(not has_function_privilege('anon', 'public.create_sample_data(uuid,uuid,text)', 'execute'), 'anon cannot run it');

set local role authenticated;

-- Permissions and input
select pg_temp.act_as(4);
select throws_ok($$select * from public.create_sample_data('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a1000000-0000-0000-0000-000000000001', 'en')$$,
  '42501', 'FORBIDDEN', 'a cashier cannot');
select pg_temp.act_as(5);
select throws_ok($$select * from public.create_sample_data('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a1000000-0000-0000-0000-000000000001', 'en')$$,
  '42501', 'FORBIDDEN', 'the owner of another organization cannot');
select pg_temp.act_as(1);
select throws_ok($$select * from public.create_sample_data('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a1000000-0000-0000-0000-000000000001', 'fr')$$,
  'P0001', 'LANGUAGE_INVALID', 'only en and id');
select throws_ok($$select * from public.create_sample_data('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'b1000000-0000-0000-0000-000000000001', 'en')$$,
  'P0002', 'LOCATION_NOT_FOUND', 'a location of another organization');
select is(pg_temp.n($$select count(*) from public.sample_data_runs$$), 0::bigint, 'refusals leave no run recorded');

-- English
select results_eq($$select * from public.create_sample_data('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a1000000-0000-0000-0000-000000000001', 'en')$$,
  $$values (false, 5, 6, 6)$$, 'the first call makes 5 items and 6 tables');
select results_eq($$select name from public.menu_categories where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' order by sort_order$$,
  $$values ('Food'), ('Drinks')$$, 'English categories');
select results_eq($$select c.name, i.name, i.price, i.is_published from public.menu_items i join public.menu_categories c on c.id = i.category_id
  where i.org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' order by c.sort_order, i.sort_order$$,
  $$values ('Food', 'Fried rice (Nasi Goreng)', 25000, true), ('Food', 'Fried noodles (Mie Goreng)', 23000, true), ('Food', 'Chicken satay', 30000, true),
           ('Drinks', 'Sweet iced tea', 8000, true), ('Drinks', 'Milk coffee', 18000, true)$$,
  'five published items, in order, in English');
select results_eq($$select v.name, v.price, v.is_default from public.item_variants v join public.menu_items i on i.id = v.item_id
  where i.org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and i.name = 'Fried rice (Nasi Goreng)' order by v.sort_order$$,
  $$values ('Regular', 25000, true), ('Jumbo', 33000, false)$$, 'Nasi Goreng variants have absolute prices');
select results_eq($$select g.name, g.min_select, g.max_select from public.modifier_groups g
  join public.item_modifier_groups l on l.group_id = g.id join public.menu_items i on i.id = l.item_id
  where i.org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and i.name like 'Fried rice%' order by l.sort_order$$,
  $$values ('Spice level', 1, 1), ('Extra', 0, 1)$$, 'a required choice of exactly one, and an optional extra');
select results_eq($$select m.name, m.price_delta from public.modifiers m join public.modifier_groups g on g.id = m.group_id
  where g.org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' order by g.name desc, m.sort_order$$,
  $$values ('Mild', 0), ('Medium', 0), ('Hot', 0), ('Egg', 5000)$$, 'spice choices and the egg extra');
select results_eq($$select i.name, i.dietary_tags from public.menu_items i where i.org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and i.name like 'Fried rice%'$$,
  $$values ('Fried rice (Nasi Goreng)', array['halal', 'spicy'])$$, 'dietary tags where they fit');
select results_eq($$select a.name, count(t.id)::int, min(t.capacity), min(t.label), max(t.label)
  from public.areas a left join public.tables t on t.area_id = a.id where a.org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' group by a.name$$,
  $$values ('Indoor', 6, 4, 'T1', 'T6')$$, 'one area with T1 to T6 of four seats');
select results_eq($$select count(distinct (pos_x, pos_y))::int, min(pos_x), max(pos_x), max(pos_y) from public.tables where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$,
  $$values (6, 120, 560, 340)$$, 'a three by two grid, six distinct places inside the plan');

-- A second call is a no-op
select results_eq($$select * from public.create_sample_data('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a1000000-0000-0000-0000-000000000001', 'en')$$,
  $$values (true, 0, 6, 0)$$, 'a second call reports already done');
select is(pg_temp.n($$select count(*) from public.menu_items where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$), 5::bigint, 'and adds nothing');
select is(pg_temp.n($$select count(*) from public.tables where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$), 6::bigint, 'not a table either');
select is(pg_temp.n($$select count(*) from public.sample_data_runs where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$), 1::bigint, 'one run recorded');
select throws_ok($$insert into public.sample_data_runs (org_id, location_id, language) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a1000000-0000-0000-0000-000000000001', 'en')$$,
  '42501', null, 'a client cannot write the run table');

-- Indonesian
select pg_temp.act_as(2);
select results_eq($$select * from public.create_sample_data('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'b1000000-0000-0000-0000-000000000001', 'id')$$,
  $$values (false, 5, 6, 6)$$, 'Indonesian: the same counts');
select results_eq($$select name from public.menu_categories where org_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' order by sort_order$$,
  $$values ('Makanan'), ('Minuman')$$, 'Indonesian categories');
select results_eq($$select i.name from public.menu_items i where i.org_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' order by i.category_id = (select id from public.menu_categories where org_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' and name = 'Minuman'), i.sort_order$$,
  $$values ('Nasi Goreng'), ('Mie Goreng'), ('Sate Ayam'), ('Es Teh Manis'), ('Kopi Susu')$$, 'Indonesian item names');
select results_eq($$select a.name from public.areas a where a.org_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'$$, $$values ('Dalam ruangan')$$, 'Indonesian area');
select results_eq($$select g.name from public.modifier_groups g where g.org_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' order by g.name$$,
  $$values ('Tambahan'), ('Tingkat pedas')$$, 'Indonesian modifier groups');

-- Isolation: organization A's data stays out of B's
select is(pg_temp.n($$select count(*) from public.menu_items where org_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'$$), 5::bigint, 'organization B has its own five items');

-- The plan's tables limit: four tables allowed, so four are made, and it says so
select pg_temp.act_as(3);
select results_eq($$select * from public.create_sample_data('cccccccc-cccc-cccc-cccc-cccccccccccc', 'c1000000-0000-0000-0000-000000000001', 'en')$$,
  $$values (false, 5, 6, 4)$$, 'max_tables 4: four tables created, six requested');
select is(pg_temp.n($$select count(*) from public.tables where org_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc' and is_active$$), 4::bigint, 'four tables exist');

-- All or nothing: a failure inside leaves nothing, not even the run record
select pg_temp.act_as(5);
reset role;
update public.locations set is_active = false where id = 'd1000000-0000-0000-0000-000000000001';
set local role authenticated;
select pg_temp.act_as(5);
select throws_ok($$select * from public.create_sample_data('dddddddd-dddd-dddd-dddd-dddddddddddd', 'd1000000-0000-0000-0000-000000000001', 'en')$$,
  'P0002', 'LOCATION_NOT_FOUND', 'an inactive location is refused');
select is(pg_temp.n($$select count(*) from public.menu_categories where org_id = 'dddddddd-dddd-dddd-dddd-dddddddddddd'$$) + pg_temp.n($$select count(*) from public.sample_data_runs where org_id = 'dddddddd-dddd-dddd-dddd-dddddddddddd'$$),
  0::bigint, 'and leaves no menu and no run');

select * from finish();
rollback;
