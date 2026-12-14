-- M2-BE-10: menu changes are broadcast per location, with ids and a kind only; and only members
-- who can reach the location can join its channel.
begin;
select plan(21);

insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mrt' || n || '@example.test'
from generate_series(1, 5) n;
-- 1 owner A, 2 cashier A at L1, 3 cashier A at no location, 4 owner B, 5 outsider

insert into public.organizations (id, name, slug) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'A', 'mrt-a'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'B', 'mrt-b');
insert into public.packages (key, name, max_locations) values ('test_mrt', 'Menu realtime (test)', 5);
insert into public.subscriptions (org_id, package_id, status)
select o.id, p.id, 'active' from public.organizations o, public.packages p
where o.slug in ('mrt-a', 'mrt-b') and p.key = 'test_mrt';
insert into public.locations (id, org_id, name) values
  ('a1000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'L1'),
  ('a1000000-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'L2'),
  ('b1000000-0000-0000-0000-000000000001', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'LB');
insert into public.organization_members (org_id, user_id, role_id)
select r.org_id, ('00000000-0000-0000-0000-0000000000' || lpad(v.n::text, 2, '0'))::uuid, r.id
from (values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'::uuid, 1, 'owner'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'::uuid, 2, 'cashier'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'::uuid, 3, 'cashier'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'::uuid, 4, 'owner')
) v(org_id, n, key)
join public.roles r on r.org_id = v.org_id and r.system_key = v.key;
insert into public.location_staff (org_id, location_id, member_id)
select m.org_id, 'a1000000-0000-0000-0000-000000000001', m.id
from public.organization_members m where m.user_id = '00000000-0000-0000-0000-000000000002';

insert into public.menu_categories (id, org_id, name) values
  ('c1000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Mains');
delete from realtime.messages;

-- A shared-menu change goes to every active location of the organization, not to another org's.
insert into public.menu_items (id, org_id, category_id, name, price) values
  ('11000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1000000-0000-0000-0000-000000000001', 'Nasi Goreng', 25000);
select results_eq(
  $$select topic, event, payload::text, private from realtime.messages order by topic$$,
  $$values ('location:a1000000-0000-0000-0000-000000000001:menu', 'menu_changed', '{"id": "11000000-0000-0000-0000-000000000001", "kind": "item"}', true),
           ('location:a1000000-0000-0000-0000-000000000002:menu', 'menu_changed', '{"id": "11000000-0000-0000-0000-000000000001", "kind": "item"}', true)$$,
  'a new item is sent on every active location of its org, private, with an id and a kind');
select is((select count(*)::int from realtime.messages where payload::text like '%Nasi%' or payload::text like '%25000%'), 0, 'no name or price in a payload');

-- One transaction, many rows: one message per location, kind and id.
delete from realtime.messages;
insert into public.item_variants (org_id, item_id, name, price, is_default, sort_order)
select 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11000000-0000-0000-0000-000000000001', 'V' || n, 1000, n = 1, n
from generate_series(1, 10) n;
update public.menu_items set price = 26000 where id = '11000000-0000-0000-0000-000000000001';
select is((select count(*)::int from realtime.messages where topic like 'location:a1000000-0000-0000-0000-000000000001:%'), 0,
  'repeats in one transaction are not sent again (already sent for the item above)');

-- Another transaction-sized scope: the dedupe key is per transaction, so use a fresh key via a new kind.
insert into public.modifier_groups (id, org_id, name, min_select, max_select) values
  ('90000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Spice', 0, 1);
insert into public.modifiers (org_id, group_id, name, price_delta, sort_order) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '90000000-0000-0000-0000-000000000001', 'Hot', 0, 0),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '90000000-0000-0000-0000-000000000001', 'Mild', 0, 1);
select is((select count(*)::int from realtime.messages where payload ->> 'kind' = 'modifier_group' and topic like '%a1000000-0000-0000-0000-000000000001%'), 1,
  'a group and its two modifiers are one message per location');

-- An override goes only to its own location.
delete from realtime.messages;
insert into public.location_menu_overrides (org_id, location_id, item_id, price_override)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a1000000-0000-0000-0000-000000000002', '11000000-0000-0000-0000-000000000001', 27000);
select results_eq(
  $$select topic, payload::text from realtime.messages$$,
  $$values ('location:a1000000-0000-0000-0000-000000000002:menu', '{"id": "11000000-0000-0000-0000-000000000001", "kind": "override"}')$$,
  'an override is sent on its own location only');

-- A deactivated location gets nothing.
update public.locations set is_active = false where id = 'a1000000-0000-0000-0000-000000000002';
delete from realtime.messages;
insert into public.menu_categories (id, org_id, name) values
  ('c1000000-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Drinks');
select is((select array_agg(topic) from realtime.messages), array['location:a1000000-0000-0000-0000-000000000001:menu'],
  'an inactive location is skipped');

-- The trigger and the helper are not callable by API roles
select throws_ok($$set local role authenticated; select private.menu_broadcast()$$, '42501', null, 'authenticated cannot call the trigger function');
reset role;

-- ---- Who may join ---------------------------------------------------------------------------
create function pg_temp.act_as(p_user int) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-0000000000' || lpad(p_user::text, 2, '0'), 'role', 'authenticated')::text,
    true);
$$;
grant execute on function pg_temp.act_as(int) to authenticated;
create function pg_temp.can(p_user int, p_topic text) returns boolean language plpgsql as $$
declare v boolean;
begin
  perform pg_temp.act_as(p_user);
  perform set_config('realtime.topic', p_topic, true);
  select exists (select 1 from realtime.messages where topic = p_topic) into v;
  return v;
end $$;
grant execute on function pg_temp.can(int, text) to authenticated;

delete from realtime.messages;
insert into realtime.messages (topic, extension, payload, event, private)
values ('location:a1000000-0000-0000-0000-000000000001:menu', 'broadcast', '{}', 'menu_changed', true),
       ('location:a1000000-0000-0000-0000-000000000002:menu', 'broadcast', '{}', 'menu_changed', true),
       ('location:b1000000-0000-0000-0000-000000000001:menu', 'broadcast', '{}', 'menu_changed', true),
       ('location:a1000000-0000-0000-0000-000000000001:other', 'broadcast', '{}', 'menu_changed', true),
       ('location:a1000000-0000-0000-0000-000000000001:menu', 'presence', '{}', 'x', true);

set local role authenticated;
select ok(pg_temp.can(1, 'location:a1000000-0000-0000-0000-000000000001:menu'), 'owner A joins L1');
select ok(pg_temp.can(1, 'location:a1000000-0000-0000-0000-000000000002:menu'), 'owner A joins L2 (any location of the org)');
select ok(not pg_temp.can(1, 'location:b1000000-0000-0000-0000-000000000001:menu'), 'owner A cannot join org B''s location');
select ok(pg_temp.can(2, 'location:a1000000-0000-0000-0000-000000000001:menu'), 'cashier at L1 joins L1');
select ok(not pg_temp.can(2, 'location:a1000000-0000-0000-0000-000000000002:menu'), 'cashier at L1 cannot join L2');
select ok(not pg_temp.can(3, 'location:a1000000-0000-0000-0000-000000000001:menu'), 'member with no location cannot join');
select ok(not pg_temp.can(4, 'location:a1000000-0000-0000-0000-000000000001:menu'), 'owner B cannot join org A''s location');
select ok(pg_temp.can(4, 'location:b1000000-0000-0000-0000-000000000001:menu'), 'owner B joins their own');
select ok(not pg_temp.can(5, 'location:a1000000-0000-0000-0000-000000000001:menu'), 'non-member cannot join');
select ok(not pg_temp.can(1, 'location:a1000000-0000-0000-0000-000000000001:other'), 'another topic shape is refused');
select ok(not pg_temp.can(1, 'location:not-a-uuid:menu'), 'a malformed topic is refused');
select is((select count(*)::int from realtime.messages where extension = 'presence'), 0, 'only broadcast is readable');
select throws_ok($$insert into realtime.messages (topic, extension, payload, event, private)
  values ('location:a1000000-0000-0000-0000-000000000001:menu', 'broadcast', '{}', 'menu_changed', true)$$, '42501', null,
  'a client cannot send on the channel (no insert policy)');
reset role;
set local role anon;
select is((select count(*)::int from realtime.messages), 0, 'anon reads nothing');
reset role;

select * from finish();
rollback;
