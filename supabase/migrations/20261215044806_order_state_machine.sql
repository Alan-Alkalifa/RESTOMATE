-- M3-BE-02: the order state machine.
--
--   placed -> accepted -> preparing -> ready -> served -> completed
--   placed, accepted, preparing -> cancelled
--
-- A trigger refuses every other move (ORDER_TRANSITION), for every writer, and a second one writes
-- the history of each. A new order is placed. completed needs a paid order, which only
-- complete_orders_after_payment makes. apps/web/lib/actions/orders/status.ts mirrors this map.

create function private.guard_order_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'placed' or new.paid_at is not null then
      raise exception 'ORDER_TRANSITION' using errcode = 'P0001';
    end if;
  elsif new.status is distinct from old.status and not coalesce(
    case old.status
      when 'placed' then new.status in ('accepted', 'cancelled')
      when 'accepted' then new.status in ('preparing', 'cancelled')
      when 'preparing' then new.status in ('ready', 'cancelled')
      when 'ready' then new.status = 'served'
      when 'served' then new.status = 'completed' and new.paid_at is not null
      else false
    end, false) then
    raise exception 'ORDER_TRANSITION' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create function private.log_order_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.order_events
    (org_id, location_id, order_id, actor_id, kind, from_status, to_status, reason)
  values
    (new.org_id, new.location_id, new.id, private.my_member_id(new.org_id), 'status_changed',
     old.status, new.status, case when new.status = 'cancelled' then new.void_reason end);
  return null;
end;
$$;

revoke all on function private.guard_order_status() from public, anon, authenticated, service_role;
revoke all on function private.log_order_status() from public, anon, authenticated, service_role;

-- Triggers run in name order. The guard comes after orders_guard_update, so a billed order says
-- ORDER_LOCKED; the log comes before orders_complete_paid, so "served" is written before the
-- "completed" that follows from it.
create trigger orders_status_guard before insert or update of status on public.orders
  for each row execute function private.guard_order_status();
create trigger orders_audit_status after update of status on public.orders
  for each row when (new.status is distinct from old.status)
  execute function private.log_order_status();

create or replace function private.complete_paid_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.orders set status = 'completed', version = version + 1 where id = new.id;
  return null;
end;
$$;

create or replace function private.complete_orders_after_payment(p_order_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_location uuid;
  v_found integer := 0;
begin
  for v_order in
    select * from public.orders o where o.id = any (p_order_ids) order by o.id for no key update
  loop
    v_found := v_found + 1;
    if v_location is not null and v_order.location_id <> v_location then
      raise exception 'ORDER_INVALID' using errcode = 'P0001';
    end if;
    v_location := v_order.location_id;
    if v_order.status = 'cancelled' then
      raise exception 'ORDER_CANCELLED' using errcode = 'P0001';
    end if;
    if not v_order.locked_for_billing then
      raise exception 'ORDER_NOT_LOCKED' using errcode = 'P0001';
    end if;
  end loop;

  -- Compared with the number of ids sent, so a null or a repeated id is refused too.
  if v_found = 0 or v_found <> cardinality(p_order_ids) then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;

  -- The tables are locked before looking for other open orders, so two payments at one table
  -- can't each see the other's order as still open.
  perform 1 from public.tables t
  where t.id in (select o.table_id from public.orders o where o.id = any (p_order_ids))
  order by t.id for no key update;

  insert into public.order_events (org_id, location_id, order_id, actor_id, kind)
  select o.org_id, o.location_id, o.id, private.my_member_id(o.org_id), 'paid'
  from public.orders o where o.id = any (p_order_ids) and o.paid_at is null;

  update public.orders
  set paid_at = now(), version = version + 1,
      status = case when status = 'served' then 'completed' else status end
  where id = any (p_order_ids) and paid_at is null;
end;
$$;
