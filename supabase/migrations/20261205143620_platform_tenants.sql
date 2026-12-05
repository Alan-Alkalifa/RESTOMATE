-- M1-BE-04: the platform admin's tenant list. It is a function because "last activity" includes
-- member sign-ins, which are in auth.users and not reachable through the Data API.
--
-- Server only: execute is granted to service_role alone. The app calls it after
-- requirePlatformAdmin; no client role can.
--
-- Answer: {"total": <matches>, "items": [...]}, newest signup first. total counts every match, so a
-- page past the end still reports it.
create function public.platform_list_tenants(
  p_search text default null,
  p_package_key text default null,
  p_status text default null,
  p_limit integer default 20,
  p_offset integer default 0
)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with matches as (
    select
      o.id, o.name, o.slug, o.status, o.created_at,
      p.key as package_key, p.name as package_name, s.status as subscription_status
    from public.organizations o
    -- At most one current subscription per organization (subscriptions_one_current_idx).
    left join public.subscriptions s
      on s.org_id = o.id and s.status in ('trialing', 'active', 'past_due')
    left join public.packages p on p.id = s.package_id
    where
      -- Plain substring match: % and _ in a search are ordinary characters.
      (coalesce(btrim(p_search), '') = ''
        or strpos(lower(o.name), lower(btrim(p_search))) > 0
        or strpos(o.slug, lower(btrim(p_search))) > 0)
      and (p_package_key is null or p.key = p_package_key)
      and (p_status is null or o.status = p_status)
  ),
  page as (
    select m.*
    from matches m
    order by m.created_at desc, m.id
    limit least(greatest(coalesce(p_limit, 20), 1), 100)
    offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object(
    'total', (select count(*) from matches),
    'items', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id', p.id,
            'name', p.name,
            'slug', p.slug,
            'status', p.status,
            'created_at', p.created_at,
            'package_key', p.package_key,
            'package_name', p.package_name,
            'subscription_status', p.subscription_status,
            'location_count', (select count(*) from public.locations l where l.org_id = p.id),
            -- The latest of: an audit entry of the organization (the platform's own actions,
            -- 'platform.*', are not the tenant's activity) and a sign-in by an active member.
            -- greatest() ignores nulls.
            'last_activity_at', greatest(
              (select max(a.created_at) from public.audit_logs a
               where a.org_id = p.id and not starts_with(a.action, 'platform.')),
              (select max(u.last_sign_in_at)
               from public.organization_members om
               join auth.users u on u.id = om.user_id
               where om.org_id = p.id and om.status = 'active')
            )
          )
          order by p.created_at desc, p.id
        )
        from page p
      ),
      '[]'::jsonb
    )
  );
$$;

revoke all on function public.platform_list_tenants(text, text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.platform_list_tenants(text, text, text, integer, integer)
  to service_role;
