-- M1-BE-01: get_public_packages. anon gets only active public packages, only public columns,
-- ordered by sort_order, and still can't read the table.
begin;
select plan(16);

-- Whatever the seed holds is set aside, so the answer below is only this test's rows.
update public.packages set is_public = false;

insert into public.packages (key, name, description, price_monthly, price_yearly, trial_days, max_locations, max_staff, max_tables, feature_loyalty, is_active, is_public, sort_order)
values
  ('pub_second', 'Second', 'Two', 200000, 2000000, 7, null, null, null, true, true, true, 20),
  ('pub_first', 'First', null, 100000, 1000000, 14, 1, 5, 20, false, true, true, 10),
  ('pub_tie_b', 'Tie B', null, 0, 0, 0, 1, 1, 1, false, true, true, 30),
  ('pub_tie_a', 'Tie A', null, 0, 0, 0, 1, 1, 1, false, true, true, 30),
  ('hidden_private', 'Private', null, 1, 1, 0, 1, 1, 1, false, true, false, 1),
  ('hidden_archived', 'Archived', null, 1, 1, 0, 1, 1, 1, false, false, true, 2),
  ('hidden_both', 'Both', null, 1, 1, 0, 1, 1, 1, false, false, false, 3);

-- Grants and shape
select ok(has_function_privilege('anon', 'public.get_public_packages()', 'execute'), 'anon can call it');
select ok(has_function_privilege('authenticated', 'public.get_public_packages()', 'execute'), 'authenticated can call it');
select ok(not has_function_privilege('service_role', 'public.get_public_packages()', 'execute'), 'service_role does not need it');
select ok((select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = 'public.get_public_packages()'::regprocedure), 'security definer with an empty search_path');
select is(
  pg_get_function_result('public.get_public_packages()'::regprocedure),
  'TABLE(key text, name text, description text, currency text, price_monthly integer, price_yearly integer, trial_days integer, max_locations integer, max_staff integer, max_tables integer, feature_online_payments boolean, feature_reservations boolean, feature_customers boolean, feature_custom_roles boolean, feature_staff_schedules boolean, feature_advanced_reports boolean, feature_csv_export boolean, feature_theme_customization boolean, feature_custom_domain boolean, feature_loyalty boolean)',
  'exactly the public columns: no id, flags or timestamps'
);
-- Every feature column of the table is on the pricing read (a new one must be decided on).
select is(
  (select count(*)::int from information_schema.columns c
   where c.table_schema = 'public' and c.table_name = 'packages' and c.column_name like 'feature\_%'
     and position(c.column_name || ' boolean' in pg_get_function_result('public.get_public_packages()'::regprocedure)) = 0),
  0, 'no feature column is missing'
);

set local role anon;
select is(
  (select array_agg(p.key order by p.n) from public.get_public_packages() with ordinality as p(key, name, description, currency, price_monthly, price_yearly, trial_days, max_locations, max_staff, max_tables, f1, f2, f3, f4, f5, f6, f7, f8, f9, f10, n)),
  array['pub_first', 'pub_second', 'pub_tie_a', 'pub_tie_b'],
  'anon: only active public packages, by sort_order then key'
);
select is((select count(*)::int from public.get_public_packages() where key like 'hidden\_%'), 0, 'private and archived packages never show');
select results_eq(
  $$select name, description, currency, price_monthly, price_yearly, trial_days, max_locations, max_staff, max_tables, feature_loyalty from public.get_public_packages() where key = 'pub_first'$$,
  $$values ('First'::text, null::text, 'IDR'::text, 100000, 1000000, 14, 1, 5, 20, false)$$,
  'values come through'
);
select results_eq(
  $$select max_locations, max_staff, max_tables, feature_loyalty from public.get_public_packages() where key = 'pub_second'$$,
  $$values (null::integer, null::integer, null::integer, true)$$,
  'a null limit stays null (unlimited)'
);
select throws_ok($$select * from public.packages$$, '42501', null, 'anon still cannot read the table');
reset role;

set local role authenticated;
select is((select count(*)::int from public.get_public_packages()), 4, 'authenticated: the same list');
select throws_ok($$select * from public.packages$$, '42501', null, 'authenticated still cannot read the table');
reset role;

-- An edit shows on the next read
update public.packages set price_monthly = 150000 where key = 'pub_first';
update public.packages set is_active = false where key = 'pub_second';
set local role anon;
select is((select price_monthly from public.get_public_packages() where key = 'pub_first'), 150000, 'a price edit shows');
select is((select count(*)::int from public.get_public_packages() where key = 'pub_second'), 0, 'an archived package leaves the list');
reset role;

update public.packages set is_public = false;
set local role anon;
select is((select count(*)::int from public.get_public_packages()), 0, 'nothing public: an empty list, not an error');
reset role;

select * from finish();
rollback;
