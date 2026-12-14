-- M2-BE-18: choosing a package in the onboarding plan step also checks the tables limit, like the
-- locations and staff limits (PLAN_LIMIT:<key>). Only active tables count (private.org_usage
-- 'tables', M2-BE-03). Everything else in onboarding_complete is as in M1-BE-02; the grants stay.
-- This is the only place in the app's own modules that moves an organization to another package
-- (the platform admin's package changes belong to the platform module).

create or replace function public.onboarding_complete(p_org_id uuid, p_package_key text default null)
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
        -- Active tables only (M2-BE-18): a deactivated table doesn't use the plan. A null limit is unlimited.
        if private.org_usage(p_org_id, 'tables') > v_package.max_tables then
          raise exception 'PLAN_LIMIT:tables' using errcode = 'P0001';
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
