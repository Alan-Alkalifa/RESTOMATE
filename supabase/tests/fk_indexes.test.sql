-- B1-T03: the five foreign keys flagged by the staging advisor (M0-CL-02) each have a covering
-- index: valid, not partial, leading with the constraint's columns in order.
begin;
select plan(6);

create temp view fk_covered as
select c.conname,
       exists (
         select 1 from pg_index i
         where i.indrelid = c.conrelid and i.indisvalid and i.indpred is null
           and (string_to_array(i.indkey::text, ' ')::smallint[])[1:cardinality(c.conkey)] = c.conkey
       ) as covered
from pg_constraint c
where c.contype = 'f' and c.connamespace = 'public'::regnamespace;

select is(
  (select count(*)::int from fk_covered where conname in (
    'default_role_permissions_permission_key_fkey', 'role_permissions_role_fkey',
    'location_staff_member_fkey', 'staff_invitations_accepted_by_fkey',
    'staff_invitation_locations_invitation_fkey')),
  5,
  'the five constraints exist under these names'
);
select ok((select covered from fk_covered where conname = 'default_role_permissions_permission_key_fkey'), 'default_role_permissions (permission_key)');
select ok((select covered from fk_covered where conname = 'role_permissions_role_fkey'), 'role_permissions (org_id, role_id)');
select ok((select covered from fk_covered where conname = 'location_staff_member_fkey'), 'location_staff (org_id, member_id)');
select ok((select covered from fk_covered where conname = 'staff_invitations_accepted_by_fkey'), 'staff_invitations (accepted_by)');
select ok((select covered from fk_covered where conname = 'staff_invitation_locations_invitation_fkey'), 'staff_invitation_locations (org_id, invitation_id)');

select * from finish();
rollback;
