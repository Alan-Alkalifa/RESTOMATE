-- M2-BE-14 step 1 of 2: add the flag. Nothing reads it until the next migration.
-- staff_invitations.all_locations already exists (M0-BE-09). Existing members stay false and keep
-- their location_staff rows. No new grant: only definer functions write the column.
alter table public.organization_members
  add column all_locations boolean not null default false;
