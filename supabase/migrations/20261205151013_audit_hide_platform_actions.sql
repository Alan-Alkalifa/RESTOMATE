-- M1-BE-05: the platform admin's actions are internal. Their audit rows (action 'platform.*', such
-- as a suspension with its reason) stay in the organization's log for the platform admin pages,
-- which read with the service role, but a tenant can no longer read them. The tenant's own entries
-- are unchanged. Every platform admin action must use the 'platform.' prefix.
alter policy audit_logs_select on public.audit_logs
  using (
    org_id is not null
    and not starts_with(action, 'platform.')
    and (select private.has_permission(org_id, 'settings.manage'))
  );
