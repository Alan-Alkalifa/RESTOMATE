-- M1-BE-12: onboarding state and branding on organizations, and the org-logos bucket.
-- Shape for callers: docs/contracts/organization.md (schema section).

-- ---------------------------------------------------------------------------------------------
-- organizations: onboarding state and branding
-- ---------------------------------------------------------------------------------------------
-- onboarding_step is the step still to do. 'done' goes together with onboarding_completed_at.
-- A new organization starts at 'location'. The previous app version never names these columns, so
-- its inserts keep working.
alter table public.organizations
  add column onboarding_step text not null default 'location'
    constraint organizations_onboarding_step_check
      check (onboarding_step in ('location', 'branding', 'plan', 'done')),
  add column onboarding_completed_at timestamptz,
  add column logo_path text,
  add column brand_primary text
    constraint organizations_brand_primary_format check (brand_primary ~ '^#[0-9A-Fa-f]{6}$'),
  add column brand_accent text
    constraint organizations_brand_accent_format check (brand_accent ~ '^#[0-9A-Fa-f]{6}$');

-- Organizations that exist already were created complete.
update public.organizations
set onboarding_step = 'done', onboarding_completed_at = created_at;

alter table public.organizations
  add constraint organizations_onboarding_completion check (
    (onboarding_step = 'done') = (onboarding_completed_at is not null)
  ),
  -- An object name in org-logos, always in the organization's own folder.
  add constraint organizations_logo_path_format check (
    split_part(logo_path, '/', 1) = id::text
    and logo_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9][A-Za-z0-9_-]{0,99}\.(png|jpg|jpeg|webp)$'
  );

-- Writes stay server-only. authenticated already reads the whole row (organizations_select_member).
grant update (onboarding_step, onboarding_completed_at, logo_path, brand_primary, brand_accent)
  on table public.organizations to service_role;

-- ---------------------------------------------------------------------------------------------
-- org-logos bucket
-- ---------------------------------------------------------------------------------------------
-- Public: the storefront shows logos by URL. The Storage service enforces the size limit and the
-- MIME list from this row. No SVG, because it can carry script.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('org-logos', 'org-logos', true, 1048576, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- The organization that an object name belongs to: '<org id>/<file>.<png|jpg|jpeg|webp>'.
-- null for any other name, so the policies below fail closed.
create function private.org_logo_org_id(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Za-z0-9][A-Za-z0-9_-]{0,99}\.(png|jpg|jpeg|webp)$'
    then split_part(p_name, '/', 1)::uuid
  end;
$$;

revoke all on function private.org_logo_org_id(text) from public, anon;
grant execute on function private.org_logo_org_id(text) to authenticated;

-- Only members with settings.branding (Owner and Manager by default) can list or write, and only in their own organization's folder.
-- select is needed for replace (upsert) and delete. Because the bucket is public, Storage serves a
-- file whose path is known to anyone without asking these policies; anon has no policy, so it can
-- do nothing else.
create policy org_logos_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'org-logos'
    and (select private.has_permission(private.org_logo_org_id(name), 'settings.branding'))
  );

create policy org_logos_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'org-logos'
    and (select private.has_permission(private.org_logo_org_id(name), 'settings.branding'))
  );

create policy org_logos_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'org-logos'
    and (select private.has_permission(private.org_logo_org_id(name), 'settings.branding'))
  )
  with check (
    bucket_id = 'org-logos'
    and (select private.has_permission(private.org_logo_org_id(name), 'settings.branding'))
  );

create policy org_logos_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'org-logos'
    and (select private.has_permission(private.org_logo_org_id(name), 'settings.branding'))
  );
