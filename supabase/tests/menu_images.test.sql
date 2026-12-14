-- M2-BE-09: the menu-images bucket policies and set_menu_item_image / stale_menu_images /
-- clear_menu_image_paths. Tenant isolation, permission, name shape, replace and clean-up.
begin;
select plan(34);

insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mimg' || n || '@example.test'
from generate_series(1, 4) n;
-- 1 owner A, 2 cashier A, 3 owner B, 4 outsider

insert into public.organizations (id, name, slug) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'A', 'mimg-a'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'B', 'mimg-b');
insert into public.packages (key, name, max_locations) values ('test_mimg', 'Menu images (test)', 2);
insert into public.subscriptions (org_id, package_id, status)
select o.id, p.id, 'active' from public.organizations o, public.packages p
where o.slug in ('mimg-a', 'mimg-b') and p.key = 'test_mimg';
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
  ('c2000000-0000-0000-0000-000000000001', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'B mains');
insert into public.menu_items (id, org_id, category_id, name, price) values
  ('11000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1000000-0000-0000-0000-000000000001', 'A1', 1000),
  ('11000000-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1000000-0000-0000-0000-000000000001', 'A2', 1000),
  ('22000000-0000-0000-0000-000000000001', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'c2000000-0000-0000-0000-000000000001', 'B1', 1000);

create function pg_temp.act_as(p_user int) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-0000000000' || lpad(p_user::text, 2, '0'), 'role', 'authenticated')::text,
    true);
$$;
grant execute on function pg_temp.act_as(int) to authenticated;

-- The bucket
select is(
  (select row(public, file_size_limit)::text from storage.buckets where id = 'menu-images'),
  '(t,2097152)', 'menu-images is public with a 2 MB limit');
select is(
  (select array_agg(m order by m) from storage.buckets, unnest(allowed_mime_types) m where id = 'menu-images'),
  array['image/jpeg', 'image/png', 'image/webp'], 'JPEG, PNG and WebP only (no SVG)');

-- Objects exist already in both orgs (as the migration owner)
insert into storage.objects (bucket_id, name) values
  ('menu-images', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb/22000000-0000-0000-0000-000000000001/b.png'),
  ('menu-images', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/11000000-0000-0000-0000-000000000001/old.png');

set local role authenticated;
select pg_temp.act_as(1);

select lives_ok($$insert into storage.objects (bucket_id, name) values ('menu-images', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/11000000-0000-0000-0000-000000000001/new.webp')$$, 'owner uploads under own org and item');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('menu-images', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb/22000000-0000-0000-0000-000000000001/x.png')$$, '42501', null, 'owner cannot write into another org');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('menu-images', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/22000000-0000-0000-0000-000000000001/x.png')$$, '42501', null, 'own org folder, but another org''s item');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('menu-images', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/99000000-0000-0000-0000-000000000001/x.png')$$, '42501', null, 'item that does not exist');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('menu-images', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/11000000-0000-0000-0000-000000000001/x.svg')$$, '42501', null, 'svg name refused');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('menu-images', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/x.png')$$, '42501', null, 'name without an item folder refused');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('menu-images', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/11000000-0000-0000-0000-000000000001/a/b.png')$$, '42501', null, 'extra sub-folder refused');
select is_empty($$update storage.objects set name = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb/22000000-0000-0000-0000-000000000001/m.png' where name like 'aaaaaaaa%new.webp' returning 1$$, 'no update policy: an image cannot be moved');
select is(
  (select count(*)::int from storage.objects where bucket_id = 'menu-images'), 2, 'owner A lists only own objects');

-- Another org's objects: invisible, undeletable
set local storage.allow_delete_query = 'true';
select is_empty(
  $$delete from storage.objects where name like 'bbbbbbbb%' returning 1$$,
  'owner A cannot delete B''s object');
select results_eq(
  $$delete from storage.objects where name like 'aaaaaaaa%old.png' returning 1$$,
  $$values (1)$$, 'owner A deletes own object');

-- set_menu_item_image
select is(public.set_menu_item_image('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11000000-0000-0000-0000-000000000001',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/11000000-0000-0000-0000-000000000001/old.png'), null, 'first image: no previous path');
select is(public.set_menu_item_image('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11000000-0000-0000-0000-000000000001',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/11000000-0000-0000-0000-000000000001/new.webp'),
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/11000000-0000-0000-0000-000000000001/old.png', 'replace returns the old path');
select is(public.set_menu_item_image('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11000000-0000-0000-0000-000000000001',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/11000000-0000-0000-0000-000000000001/new.webp'), null, 'same path again: nothing to delete');
select throws_ok($$select public.set_menu_item_image('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11000000-0000-0000-0000-000000000001',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/11000000-0000-0000-0000-000000000002/z.png')$$, 'P0001', 'IMAGE_PATH_INVALID', 'a path of another item is refused');
select throws_ok($$select public.set_menu_item_image('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11000000-0000-0000-0000-000000000001',
  'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb/22000000-0000-0000-0000-000000000001/z.png')$$, 'P0001', 'IMAGE_PATH_INVALID', 'a path of another org is refused');
select throws_ok($$select public.set_menu_item_image('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22000000-0000-0000-0000-000000000001', null)$$,
  'P0002', 'ITEM_NOT_FOUND', 'another org''s item is not found');
select throws_ok($$select public.set_menu_item_image('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '22000000-0000-0000-0000-000000000001', null)$$,
  '42501', 'FORBIDDEN', 'owner A has no permission in org B');
select throws_ok($$update public.menu_items set image_path = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb/x/y.png' where id = '11000000-0000-0000-0000-000000000001'$$,
  '23514', null, 'a direct update cannot point at a foreign path');
select is(public.set_menu_item_image('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11000000-0000-0000-0000-000000000001'),
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/11000000-0000-0000-0000-000000000001/new.webp', 'remove (no path) returns the old path');
select is((select image_path from public.menu_items where id = '11000000-0000-0000-0000-000000000001'), null, 'and clears it');

-- Clean-up
reset role;
update public.menu_items set image_path = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/11000000-0000-0000-0000-000000000001/s.png',
  archived_at = now() - interval '31 days' where id = '11000000-0000-0000-0000-000000000001';
update public.menu_items set image_path = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/11000000-0000-0000-0000-000000000002/r.png',
  archived_at = now() - interval '5 days' where id = '11000000-0000-0000-0000-000000000002';
set local role authenticated;
select pg_temp.act_as(1);
select results_eq($$select * from public.stale_menu_images('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')$$,
  $$values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/11000000-0000-0000-0000-000000000001/s.png')$$,
  'only images of items archived over 30 days ago are stale');
select is(public.clear_menu_image_paths('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', array[
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/11000000-0000-0000-0000-000000000001/s.png',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/11000000-0000-0000-0000-000000000002/r.png']), 1,
  'clearing forgets stale paths only (a recently archived item keeps its image)');

-- Others
select pg_temp.act_as(2);
select is_empty($$select 1 from storage.objects where bucket_id = 'menu-images'$$, 'cashier lists nothing');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('menu-images', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/11000000-0000-0000-0000-000000000001/c.png')$$, '42501', null, 'cashier cannot upload');
select throws_ok($$select public.set_menu_item_image('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11000000-0000-0000-0000-000000000001', null)$$, '42501', 'FORBIDDEN', 'cashier cannot set an image');
select throws_ok($$select * from public.stale_menu_images('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')$$, '42501', 'FORBIDDEN', 'cashier cannot ask for stale images');
select pg_temp.act_as(4);
select throws_ok($$insert into storage.objects (bucket_id, name) values ('menu-images', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/11000000-0000-0000-0000-000000000001/n.png')$$, '42501', null, 'non-member cannot upload');
select pg_temp.act_as(3);
select is_empty($$select 1 from storage.objects where name like 'aaaaaaaa%'$$, 'owner B sees nothing of A');
reset role;
set local role anon;
select is_empty($$select 1 from storage.objects where bucket_id = 'menu-images'$$, 'anon lists nothing');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('menu-images', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/11000000-0000-0000-0000-000000000001/a.png')$$, '42501', null, 'anon cannot upload');
select throws_ok($$select public.set_menu_item_image('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11000000-0000-0000-0000-000000000001', null)$$, '42501', null, 'anon cannot call set_menu_item_image');

select * from finish();
rollback;
