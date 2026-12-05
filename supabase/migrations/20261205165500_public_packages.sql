-- M1-BE-01: the public pricing read for the marketing site (acceptance 5.2.3).
--
-- get_public_packages() returns one row for each package that is active AND public, ordered by
-- sort_order (then key, so ties have one order). Only the columns a pricing page shows: never the id,
-- is_active, is_public, is_default, sort_order or the timestamps. `key` identifies a package.
-- A null limit means unlimited.
--
-- Definer with search_path = '': anon and authenticated still have no privilege and no policy on
-- public.packages, only execute on this function. A column added to packages later is not public
-- until a migration adds it here.

create function public.get_public_packages()
returns table (
  key text,
  name text,
  description text,
  currency text,
  price_monthly integer,
  price_yearly integer,
  trial_days integer,
  max_locations integer,
  max_staff integer,
  max_tables integer,
  feature_online_payments boolean,
  feature_reservations boolean,
  feature_customers boolean,
  feature_custom_roles boolean,
  feature_staff_schedules boolean,
  feature_advanced_reports boolean,
  feature_csv_export boolean,
  feature_theme_customization boolean,
  feature_custom_domain boolean,
  feature_loyalty boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.key, p.name, p.description, p.currency, p.price_monthly, p.price_yearly, p.trial_days,
    p.max_locations, p.max_staff, p.max_tables,
    p.feature_online_payments, p.feature_reservations, p.feature_customers, p.feature_custom_roles,
    p.feature_staff_schedules, p.feature_advanced_reports, p.feature_csv_export,
    p.feature_theme_customization, p.feature_custom_domain, p.feature_loyalty
  from public.packages p
  where p.is_active and p.is_public
  order by p.sort_order, p.key;
$$;

revoke all on function public.get_public_packages() from public;
grant execute on function public.get_public_packages() to anon, authenticated;
