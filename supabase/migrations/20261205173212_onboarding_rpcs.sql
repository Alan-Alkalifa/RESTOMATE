-- M1-BE-02: the onboarding steps after the restaurant exists. Shape for callers:
-- docs/contracts/onboarding.md.
--
-- One function per step, so a step is one transaction: the data and organizations.onboarding_step
-- move together or not at all. The step only moves forward; saving an earlier step again (the "back"
-- button, a double submit) changes its data and leaves the step where it is.
--
-- Errors (message / code): UNAUTHENTICATED 28000, FORBIDDEN 42501, and P0001 ONBOARDING_STEP,
-- ONBOARDING_COMPLETE, PACKAGE_UNAVAILABLE, PACKAGE_NO_TRIAL, SUBSCRIPTION_NOT_TRIAL,
-- PLAN_LIMIT:<key>.

-- Step 'location'. The location itself is ADIT's save_first_location (M1-BE-13), which checks
-- locations.manage, edits the first location (never adds a second one) and writes its audit row.
create function public.onboarding_save_location(
  p_org_id uuid,
  p_name text,
  p_address text default null,
  p_timezone text default null,
  p_currency text default null,
  p_tax_bps integer default 0,
  p_service_charge_bps integer default 0,
  p_tax_on_service boolean default false,
  p_tax_inclusive boolean default false
)
returns table (saved_location_id uuid, current_step text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_location uuid;
begin
  v_location := public.save_first_location(
    p_org_id, p_name, p_address, p_timezone, p_currency,
    p_tax_bps, p_service_charge_bps, p_tax_on_service, p_tax_inclusive
  );

  update public.organizations o
  set onboarding_step = 'branding'
  where o.id = p_org_id and o.onboarding_step = 'location';

  return query
    select v_location, o.onboarding_step from public.organizations o where o.id = p_org_id;
end;
$$;

-- Step 'branding'. p_skip changes nothing but the step. Otherwise the colors are replaced by what is
-- sent (null clears one) and a null p_logo_path keeps the stored logo. previous_logo_path is the
-- logo this call replaced, so the caller can delete that object; null when it did not change.
create function public.onboarding_save_branding(
  p_org_id uuid,
  p_brand_primary text default null,
  p_brand_accent text default null,
  p_logo_path text default null,
  p_skip boolean default false
)
returns table (current_step text, previous_logo_path text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.organizations;
  v_primary text;
  v_accent text;
  v_logo text;
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  if not private.has_permission(p_org_id, 'settings.branding') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  select * into v_old from public.organizations o where o.id = p_org_id for no key update;
  if v_old.onboarding_step = 'location' then
    raise exception 'ONBOARDING_STEP' using errcode = 'P0001';
  end if;

  if coalesce(p_skip, false) then
    v_primary := v_old.brand_primary;
    v_accent := v_old.brand_accent;
    v_logo := v_old.logo_path;
  else
    v_primary := p_brand_primary;
    v_accent := p_brand_accent;
    v_logo := coalesce(p_logo_path, v_old.logo_path);
  end if;

  -- The table checks refuse a bad color or a logo path outside the organization's folder.
  update public.organizations o
  set brand_primary = v_primary,
      brand_accent = v_accent,
      logo_path = v_logo,
      onboarding_step = case when o.onboarding_step = 'branding' then 'plan' else o.onboarding_step end
  where o.id = p_org_id;

  if (v_old.brand_primary, v_old.brand_accent, v_old.logo_path)
     is distinct from (v_primary, v_accent, v_logo) then
    perform private.write_audit(p_org_id, 'organization.branding_updated', 'organization', p_org_id::text, '{}'::jsonb);
  end if;

  return query
    select o.onboarding_step,
           case when v_old.logo_path is distinct from v_logo then v_old.logo_path end
    from public.organizations o where o.id = p_org_id;
end;
$$;

-- Step 'plan', the last one. create_organization already started a trial on the default package; a
-- null p_package_key keeps it. Choosing an active, public package moves that same trial to it, and
-- the end is recounted from the start of the trial with the package's trial_days, so choosing again
-- can never lengthen a trial. The package's limits must hold what the organization already uses.
-- Until billing exists (M6) a package without a trial (trial_days < 1) can't be chosen: it would
-- give a trial that has already ended.
-- Once onboarding is complete, only a repeat of the same choice is accepted (a double submit).
create function public.onboarding_complete(p_org_id uuid, p_package_key text default null)
returns table (completed_at timestamptz, chosen_package_key text, trial_end timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org public.organizations;
  v_sub public.subscriptions;
  v_package public.packages;
  v_current_key text;
  v_changes_plan boolean;
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  if not private.has_permission(p_org_id, 'billing.manage') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  -- The same lock as the plan-limit checks: a location or invitation can't be added meanwhile.
  select * into v_org from public.organizations o where o.id = p_org_id for no key update;
  if v_org.onboarding_step in ('location', 'branding') then
    raise exception 'ONBOARDING_STEP' using errcode = 'P0001';
  end if;

  select * into v_sub from public.subscriptions s
  where s.org_id = p_org_id and s.status in ('trialing', 'active', 'past_due')
  for update;
  select p.key into v_current_key from public.packages p where p.id = v_sub.package_id;

  v_changes_plan := p_package_key is not null and p_package_key is distinct from v_current_key;

  if v_org.onboarding_step = 'done' then
    if v_changes_plan then
      raise exception 'ONBOARDING_COMPLETE' using errcode = 'P0001';
    end if;
  else
    -- Any package that could be chosen here, the one the organization is already on included.
    if exists (
      select 1 from public.packages p
      where p.key = p_package_key and p.trial_days < 1
        and (p.key = v_current_key or (p.is_active and p.is_public))
    ) then
      raise exception 'PACKAGE_NO_TRIAL' using errcode = 'P0001';
    end if;

    if v_changes_plan or v_sub.id is null then
      if p_package_key is null then
        perform private.start_default_trial(p_org_id);
      else
        select * into v_package from public.packages p
        where p.key = p_package_key and p.is_active and p.is_public;
        if not found then
          raise exception 'PACKAGE_UNAVAILABLE' using errcode = 'P0001';
        end if;
        if v_sub.id is not null and v_sub.status <> 'trialing' then
          raise exception 'SUBSCRIPTION_NOT_TRIAL' using errcode = 'P0001';
        end if;
        if private.org_usage(p_org_id, 'locations') > v_package.max_locations then
          raise exception 'PLAN_LIMIT:locations' using errcode = 'P0001';
        end if;
        if private.org_usage(p_org_id, 'staff', true) > v_package.max_staff then
          raise exception 'PLAN_LIMIT:staff' using errcode = 'P0001';
        end if;

        if v_sub.id is null then
          insert into public.subscriptions (org_id, package_id, status, trial_ends_at, current_period_start, current_period_end)
          values (p_org_id, v_package.id, 'trialing',
                  now() + make_interval(days => v_package.trial_days), now(),
                  now() + make_interval(days => v_package.trial_days));
        else
          update public.subscriptions s
          set package_id = v_package.id,
              trial_ends_at = s.current_period_start + make_interval(days => v_package.trial_days),
              current_period_end = s.current_period_start + make_interval(days => v_package.trial_days)
          where s.id = v_sub.id;
        end if;

        perform private.write_audit(p_org_id, 'subscription.plan_chosen', 'package', v_package.id::text, '{}'::jsonb);
      end if;
    end if;

    update public.organizations o
    set onboarding_step = 'done', onboarding_completed_at = now()
    where o.id = p_org_id;
    perform private.write_audit(p_org_id, 'organization.onboarding_completed', 'organization', p_org_id::text, '{}'::jsonb);
  end if;

  return query
    select o.onboarding_completed_at, p.key, s.trial_ends_at
    from public.organizations o
    left join public.subscriptions s
      on s.org_id = o.id and s.status in ('trialing', 'active', 'past_due')
    left join public.packages p on p.id = s.package_id
    where o.id = p_org_id;
end;
$$;

revoke all on function public.onboarding_save_location(uuid, text, text, text, text, integer, integer, boolean, boolean)
  from public, anon;
revoke all on function public.onboarding_save_branding(uuid, text, text, text, boolean) from public, anon;
revoke all on function public.onboarding_complete(uuid, text) from public, anon;

grant execute on function public.onboarding_save_location(uuid, text, text, text, text, integer, integer, boolean, boolean)
  to authenticated;
grant execute on function public.onboarding_save_branding(uuid, text, text, text, boolean) to authenticated;
grant execute on function public.onboarding_complete(uuid, text) to authenticated;
