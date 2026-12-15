-- SMS-T37: tax is charged on the service charge by default (PB1, PLAN §14 2026-12-15).
--
-- Applies to locations made from now on, or saved through onboarding without the flag. Existing
-- rows are not changed. The functions are unchanged except for the p_tax_on_service default.

alter table public.locations alter column tax_on_service set default true;

create or replace function public.create_organization(
  p_name text,
  p_slug text,
  p_timezone text default null,
  p_location_name text default null,
  p_address text default null,
  p_tax_bps integer default 0,
  p_service_charge_bps integer default 0,
  p_tax_on_service boolean default true
)
returns table (new_org_id uuid, new_org_slug text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_name text := btrim(coalesce(p_name, ''));
  v_slug text := lower(btrim(coalesce(p_slug, '')));
  v_org uuid;
  v_owner_role uuid;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  if char_length(v_name) not between 1 and 120 then
    raise exception 'NAME_INVALID' using errcode = 'P0001';
  end if;
  if char_length(v_slug) not between 3 and 40
     or v_slug !~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])$' or v_slug ~ '--' then
    raise exception 'SLUG_INVALID' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.reserved_slugs r where r.slug = v_slug) then
    raise exception 'SLUG_RESERVED' using errcode = 'P0001';
  end if;

  -- Serialize this user's creations, so two requests can't both pass the cap.
  perform pg_advisory_xact_lock(hashtextextended('create_organization:' || v_uid::text, 0));
  if (
    select count(*) from public.organization_members m
    join public.roles r on r.org_id = m.org_id and r.id = m.role_id
    where m.user_id = v_uid and m.status = 'active' and r.system_key = 'owner'
  ) >= private.max_owned_orgs() then
    raise exception 'ORG_CAP' using errcode = 'P0001';
  end if;

  begin
    -- The trigger seeds the five system roles.
    insert into public.organizations (name, slug, timezone)
    values (v_name, v_slug, coalesce(p_timezone, 'Asia/Jakarta'))
    returning id into v_org;
  exception when unique_violation then
    raise exception 'SLUG_TAKEN' using errcode = 'P0001';
  end;

  -- The trial first: limits read the subscription.
  perform private.start_default_trial(v_org);

  select r.id into v_owner_role from public.roles r where r.org_id = v_org and r.system_key = 'owner';
  insert into public.organization_members (org_id, user_id, role_id) values (v_org, v_uid, v_owner_role);

  insert into public.locations (org_id, name, address, timezone, tax_bps, service_charge_bps, tax_on_service)
  values (
    v_org,
    coalesce(nullif(btrim(coalesce(p_location_name, '')), ''), v_name),
    p_address,
    coalesce(p_timezone, 'Asia/Jakarta'),
    coalesce(p_tax_bps, 0),
    coalesce(p_service_charge_bps, 0),
    coalesce(p_tax_on_service, true)
  );

  perform private.write_audit(v_org, 'organization.created', 'organization', v_org::text, '{}'::jsonb);

  return query select v_org, v_slug;
end;
$$;

create or replace function public.create_location(
  p_org_id uuid,
  p_name text,
  p_address text default null,
  p_timezone text default null,
  p_currency text default null,
  p_tax_bps integer default 0,
  p_service_charge_bps integer default 0,
  p_tax_on_service boolean default true,
  p_tax_inclusive boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  -- Also the answer for a non-member, a deactivated member, a suspended or an unknown org.
  if not private.has_permission(p_org_id, 'locations.manage') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if char_length(v_name) not between 1 and 120 then
    raise exception 'NAME_INVALID' using errcode = 'P0001';
  end if;

  insert into public.locations (
    org_id, name, address, timezone, currency,
    tax_bps, service_charge_bps, tax_on_service, tax_inclusive
  )
  select
    o.id,
    v_name,
    nullif(btrim(coalesce(p_address, '')), ''),
    coalesce(p_timezone, o.timezone),
    coalesce(p_currency, o.currency),
    coalesce(p_tax_bps, 0),
    coalesce(p_service_charge_bps, 0),
    coalesce(p_tax_on_service, true),
    coalesce(p_tax_inclusive, false)
  from public.organizations o
  where o.id = p_org_id
  returning id into v_id;

  perform private.write_audit(p_org_id, 'location.created', 'location', v_id::text, '{}'::jsonb);

  return v_id;
end;
$$;

create or replace function public.save_first_location(
  p_org_id uuid,
  p_name text,
  p_address text default null,
  p_timezone text default null,
  p_currency text default null,
  p_tax_bps integer default 0,
  p_service_charge_bps integer default 0,
  p_tax_on_service boolean default true,
  p_tax_inclusive boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_address text := nullif(btrim(coalesce(p_address, '')), '');
  v_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  if not private.has_permission(p_org_id, 'locations.manage') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if char_length(v_name) not between 1 and 120 then
    raise exception 'NAME_INVALID' using errcode = 'P0001';
  end if;

  -- The same lock as the limit check: two calls on an empty organization make one location.
  perform 1 from public.organizations o where o.id = p_org_id for no key update;

  select l.id into v_id
  from public.locations l
  where l.org_id = p_org_id
  order by l.created_at, l.id
  limit 1;

  if v_id is null then
    return public.create_location(
      p_org_id, v_name, v_address, p_timezone, p_currency,
      p_tax_bps, p_service_charge_bps, p_tax_on_service, p_tax_inclusive
    );
  end if;

  update public.locations l
  set name = v_name,
      address = v_address,
      timezone = coalesce(p_timezone, l.timezone),
      currency = coalesce(p_currency, l.currency),
      tax_bps = coalesce(p_tax_bps, 0),
      service_charge_bps = coalesce(p_service_charge_bps, 0),
      tax_on_service = coalesce(p_tax_on_service, true),
      tax_inclusive = coalesce(p_tax_inclusive, false)
  where l.id = v_id
    and (l.name, l.address, l.timezone, l.currency, l.tax_bps, l.service_charge_bps,
         l.tax_on_service, l.tax_inclusive)
      is distinct from
        (v_name, v_address, coalesce(p_timezone, l.timezone), coalesce(p_currency, l.currency),
         coalesce(p_tax_bps, 0), coalesce(p_service_charge_bps, 0),
         coalesce(p_tax_on_service, true), coalesce(p_tax_inclusive, false));

  if found then
    perform private.write_audit(p_org_id, 'location.updated', 'location', v_id::text, '{}'::jsonb);
  end if;

  return v_id;
end;
$$;

create or replace function public.onboarding_save_location(
  p_org_id uuid,
  p_name text,
  p_address text default null,
  p_timezone text default null,
  p_currency text default null,
  p_tax_bps integer default 0,
  p_service_charge_bps integer default 0,
  p_tax_on_service boolean default true,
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
