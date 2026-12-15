-- M3-BE-02: the order state machine.
begin;
select plan(12);

create function pg_temp.uuid_of(n int) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.org() returns uuid language sql as $$
  select id from public.organizations where slug = 'state-a';
$$;
create function pg_temp.member() returns uuid language sql as $$
  select id from public.organization_members where user_id = pg_temp.uuid_of(1);
$$;
create function pg_temp.new_order() returns uuid language sql as $$
  insert into public.orders (org_id, location_id, channel)
  select org_id, id, 'takeaway' from public.locations where name = 'State hall'
  returning id;
$$;

insert into auth.users (id, email) values (pg_temp.uuid_of(1), 'st1@example.test');
insert into public.organizations (name, slug) values ('State', 'state-a');
insert into public.packages (key, name, max_locations, max_staff) values ('st_test', 'State test', 1, 5);
insert into public.subscriptions (org_id, package_id, status)
select pg_temp.org(), id, 'active' from public.packages where key = 'st_test';
insert into public.organization_members (org_id, user_id, role_id)
select pg_temp.org(), pg_temp.uuid_of(1), r.id from public.roles r where r.org_id = pg_temp.org() and r.system_key = 'owner';
insert into public.locations (org_id, name) values (pg_temp.org(), 'State hall');
select set_config('request.jwt.claims',
  json_build_object('sub', pg_temp.uuid_of(1), 'role', 'authenticated')::text, true);

-- An order in the given status, reached through legal moves. "completed" is paid and served.
create function pg_temp.order_in(s text) returns uuid language plpgsql as $$
declare
  v_id uuid := pg_temp.new_order();
  v_step text;
  v_path text[] := case
    when s = 'cancelled' then array['cancelled']
    else (array['accepted', 'preparing', 'ready', 'served'])[1:coalesce(
      array_position(array['placed', 'accepted', 'preparing', 'ready', 'served'], s) - 1, 4)]
  end;
begin
  foreach v_step in array v_path loop
    update public.orders set status = v_step where id = v_id;
  end loop;
  if s = 'completed' then
    perform private.lock_orders_for_billing(array[v_id]);
    perform private.complete_orders_after_payment(array[v_id]);
  end if;
  return v_id;
end;
$$;

-- Every pair of statuses, tried on an unpaid order: "ok" or the error.
create function pg_temp.try(f text, t text) returns text language plpgsql as $$
declare
  v_id uuid;
begin
  -- Outside the WHERE clause: there it would run once per row and match nothing.
  v_id := pg_temp.order_in(f);
  update public.orders set status = t where id = v_id;
  return 'ok';
exception when others then
  return sqlerrm;
end;
$$;
create temp table states (s text, n int);
insert into states select * from unnest(array['placed', 'accepted', 'preparing', 'ready', 'served', 'completed', 'cancelled']) with ordinality;
create temp table tried as
  select f.s as f, t.s as t, pg_temp.try(f.s, t.s) as result
  from states f cross join states t where f.s <> t.s;

select results_eq(
  $$select f || '>' || t from tried where result = 'ok' order by 1$$,
  $$values ('accepted>cancelled'), ('accepted>preparing'), ('placed>accepted'), ('placed>cancelled'),
           ('preparing>cancelled'), ('preparing>ready'), ('ready>served')$$,
  'exactly the legal moves of an unpaid order');
-- completed > cancelled is refused by the billing lock, which comes first: a completed order is billed.
select results_eq(
  $$select result, count(*)::int from tried where result <> 'ok' group by 1 order by 1$$,
  $$values ('ORDER_LOCKED', 1), ('ORDER_TRANSITION', 34)$$, 'every other one is refused');

select throws_ok(
  $$insert into public.orders (org_id, location_id, channel, status)
    select org_id, id, 'takeaway', 'served' from public.locations where name = 'State hall'$$,
  'P0001', 'ORDER_TRANSITION', 'a new order is placed');

-- Each legal move writes one event, with who and when.
create temp table walked as select pg_temp.order_in('served') as id;
select results_eq(
  $$select from_status || '>' || to_status from public.order_events
    where order_id = (select id from walked) and kind = 'status_changed' order by 1$$,
  $$values ('accepted>preparing'), ('placed>accepted'), ('preparing>ready'), ('ready>served')$$,
  'one event for each move');
select is(
  (select count(*)::int from public.order_events
   where order_id = (select id from walked) and actor_id = pg_temp.member() and at is not null),
  4, 'each with its actor and time');

-- Cancelling records the void reason.
create temp table dropped as select pg_temp.new_order() as id;
update public.orders set status = 'cancelled', voided_at = now(), void_reason = 'left', voided_by = pg_temp.member()
where id = (select id from dropped);
select is(
  (select from_status || '>' || to_status || ':' || reason from public.order_events where order_id = (select id from dropped)),
  'placed>cancelled:left', 'with the reason');

-- completed: only by payment.
select private.lock_orders_for_billing(array[(select id from walked)]);
select throws_ok(
  $$update public.orders set status = 'completed' where id = (select id from walked)$$,
  'P0001', 'ORDER_TRANSITION', 'not without payment, even when billed');
select private.complete_orders_after_payment(array[(select id from walked)]);
select is(
  (select count(*)::int from public.order_events
   where order_id = (select id from walked) and from_status = 'served' and to_status = 'completed'),
  1, 'payment after serving writes one completion event');

-- Paid first: the kitchen is not skipped, and serving completes.
create temp table early as select pg_temp.new_order() as id;
select private.lock_orders_for_billing(array[(select id from early)]);
select private.complete_orders_after_payment(array[(select id from early)]);
select throws_ok(
  $$update public.orders set status = 'served' where id = (select id from early)$$,
  'P0001', 'ORDER_TRANSITION', 'a paid order still goes through the kitchen');
update public.orders set status = 'accepted' where id = (select id from early);
update public.orders set status = 'preparing' where id = (select id from early);
update public.orders set status = 'ready' where id = (select id from early);
update public.orders set status = 'served' where id = (select id from early);
select is((select status from public.orders where id = (select id from early)), 'completed', 'served completes it');
select results_eq(
  $$select from_status || '>' || to_status from public.order_events
    where order_id = (select id from early) and to_status in ('served', 'completed') order by 1$$,
  $$values ('ready>served'), ('served>completed')$$, 'both moves are recorded once');
select is((select count(*)::int from public.order_events where actor_id is null), 0, 'no event lacks an actor');

select * from finish();
rollback;
