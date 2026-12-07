-- M1-BE-06: platform admin package management (PROJECT 5.1.4, 5.1.5).
--
-- Server only: execute is granted to service_role alone, and each function checks that the actor
-- is a platform admin. Each change and its audit row ('platform.package_*', org_id null) are one
-- transaction. Archiving sets is_active = false; subscriptions keep their package.
--
-- Errors (message / code): NOT_PLATFORM_ADMIN 42501; PACKAGE_NOT_FOUND, PACKAGE_IS_DEFAULT,
-- PACKAGE_ARCHIVED (P0001). A taken key is 23505, a value a check refuses is 23514.

create function private.assert_platform_actor(p_actor_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if not exists (select 1 from public.platform_admins a where a.user_id = p_actor_id) then
    raise exception 'NOT_PLATFORM_ADMIN' using errcode = '42501';
  end if;
end;
$$;
revoke all on function private.assert_platform_actor(uuid) from public, anon, authenticated, service_role;

-- Creates (p_package_id null) or replaces the editable fields of a package. p_values is keyed by
-- column name and holds every editable column. The key is set on creation only. is_active and
-- is_default are never taken from p_values.
create function public.admin_save_package(p_actor_id uuid, p_package_id uuid, p_values jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new public.packages;
  v_old public.packages;
  v_id uuid;
  v_changes jsonb;
begin
  perform private.assert_platform_actor(p_actor_id);
  v_new := jsonb_populate_record(null::public.packages, p_values);

  if p_package_id is null then
    insert into public.packages (
      key, name, description, currency, price_monthly, price_yearly, trial_days,
      max_locations, max_staff, max_tables,
      feature_online_payments, feature_reservations, feature_customers, feature_custom_roles,
      feature_staff_schedules, feature_advanced_reports, feature_csv_export,
      feature_theme_customization, feature_custom_domain, feature_loyalty, is_public, sort_order
    ) values (
      v_new.key, v_new.name, v_new.description, v_new.currency, v_new.price_monthly,
      v_new.price_yearly, v_new.trial_days, v_new.max_locations, v_new.max_staff, v_new.max_tables,
      v_new.feature_online_payments, v_new.feature_reservations, v_new.feature_customers,
      v_new.feature_custom_roles, v_new.feature_staff_schedules, v_new.feature_advanced_reports,
      v_new.feature_csv_export, v_new.feature_theme_customization, v_new.feature_custom_domain,
      v_new.feature_loyalty, v_new.is_public, v_new.sort_order
    )
    returning id into v_id;

    insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
    values (p_actor_id, 'platform.package_created', 'package', v_id::text,
            jsonb_build_object('key', v_new.key));
    return v_id;
  end if;

  select * into v_old from public.packages p where p.id = p_package_id for update;
  if not found then
    raise exception 'PACKAGE_NOT_FOUND' using errcode = 'P0001';
  end if;

  -- Old and new value of each column that differs, for the audit row.
  select coalesce(jsonb_object_agg(n.key, jsonb_build_array(to_jsonb(v_old) -> n.key, n.value)), '{}')
  into v_changes
  from jsonb_each(to_jsonb(v_new)) n
  where n.key = any (array[
      'name', 'description', 'currency', 'price_monthly', 'price_yearly', 'trial_days',
      'max_locations', 'max_staff', 'max_tables',
      'feature_online_payments', 'feature_reservations', 'feature_customers',
      'feature_custom_roles', 'feature_staff_schedules', 'feature_advanced_reports',
      'feature_csv_export', 'feature_theme_customization', 'feature_custom_domain',
      'feature_loyalty', 'is_public', 'sort_order'])
    and n.value is distinct from to_jsonb(v_old) -> n.key;
  if v_changes = '{}' then
    return p_package_id;
  end if;

  update public.packages p set
    name = v_new.name,
    description = v_new.description,
    currency = v_new.currency,
    price_monthly = v_new.price_monthly,
    price_yearly = v_new.price_yearly,
    trial_days = v_new.trial_days,
    max_locations = v_new.max_locations,
    max_staff = v_new.max_staff,
    max_tables = v_new.max_tables,
    feature_online_payments = v_new.feature_online_payments,
    feature_reservations = v_new.feature_reservations,
    feature_customers = v_new.feature_customers,
    feature_custom_roles = v_new.feature_custom_roles,
    feature_staff_schedules = v_new.feature_staff_schedules,
    feature_advanced_reports = v_new.feature_advanced_reports,
    feature_csv_export = v_new.feature_csv_export,
    feature_theme_customization = v_new.feature_theme_customization,
    feature_custom_domain = v_new.feature_custom_domain,
    feature_loyalty = v_new.feature_loyalty,
    is_public = v_new.is_public,
    sort_order = v_new.sort_order
  where p.id = p_package_id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (p_actor_id, 'platform.package_updated', 'package', p_package_id::text,
          jsonb_build_object('key', v_old.key, 'changes', v_changes));
  return p_package_id;
end;
$$;

create function public.admin_archive_package(p_actor_id uuid, p_package_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_package public.packages;
begin
  perform private.assert_platform_actor(p_actor_id);
  select * into v_package from public.packages p where p.id = p_package_id for update;
  if not found then
    raise exception 'PACKAGE_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_package.is_default then
    raise exception 'PACKAGE_IS_DEFAULT' using errcode = 'P0001';
  end if;
  if not v_package.is_active then
    return;
  end if;

  update public.packages set is_active = false where id = p_package_id;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (p_actor_id, 'platform.package_archived', 'package', p_package_id::text,
          jsonb_build_object('key', v_package.key));
end;
$$;

create function public.admin_set_default_package(p_actor_id uuid, p_package_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_package public.packages;
  v_previous text;
begin
  perform private.assert_platform_actor(p_actor_id);
  -- One change of default at a time.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('public.packages.default'));

  select * into v_package from public.packages p where p.id = p_package_id for update;
  if not found then
    raise exception 'PACKAGE_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not v_package.is_active then
    raise exception 'PACKAGE_ARCHIVED' using errcode = 'P0001';
  end if;
  if v_package.is_default then
    return;
  end if;

  update public.packages set is_default = false where is_default returning key into v_previous;
  update public.packages set is_default = true where id = p_package_id;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (p_actor_id, 'platform.package_default_changed', 'package', p_package_id::text,
          jsonb_build_object('key', v_package.key, 'previous_key', v_previous));
end;
$$;

revoke all on function public.admin_save_package(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.admin_archive_package(uuid, uuid) from public, anon, authenticated;
revoke all on function public.admin_set_default_package(uuid, uuid) from public, anon, authenticated;
grant execute on function public.admin_save_package(uuid, uuid, jsonb) to service_role;
grant execute on function public.admin_archive_package(uuid, uuid) to service_role;
grant execute on function public.admin_set_default_package(uuid, uuid) to service_role;
