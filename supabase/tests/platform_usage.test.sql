-- M2-BE-17: the platform counts what the plan limits count: active locations and active tables.
begin;
select plan(3);

insert into public.packages (key, name, max_locations, max_staff) values ('pu_test', 'Usage test', 5, 20);
insert into public.organizations (name, slug) values ('Usage Count', 'usage-count');
insert into public.subscriptions (org_id, package_id, status)
select o.id, p.id, 'active' from public.organizations o, public.packages p
where o.slug = 'usage-count' and p.key = 'pu_test';
insert into public.locations (org_id, name)
select id, n from public.organizations, unnest(array['One', 'Two', 'Three']) n where slug = 'usage-count';
update public.locations set is_active = false where name = 'Three';

select is((public.platform_list_tenants('usage-count') -> 'items' -> 0 ->> 'location_count')::int, 2,
  'the deactivated location is not counted');
insert into public.areas (org_id, location_id, name, sort_order)
select org_id, id, 'Floor', 0 from public.locations where name = 'One';
insert into public.tables (org_id, location_id, area_id, label, capacity)
select a.org_id, a.location_id, a.id, n, 2 from public.areas a, unnest(array['T1', 'T2', 'T3']) n where a.name = 'Floor';
update public.tables set is_active = false where label = 'T3';
-- The tenant detail counts these rows with the service role, filtered the same way.
select is(private.org_usage((select id from public.organizations where slug = 'usage-count'), 'tables'), 2,
  'the limit counts active tables only');

select ok(not has_function_privilege('authenticated', 'public.platform_list_tenants(text,text,text,integer,integer)', 'execute'),
  'still server only');

select * from finish();
rollback;
