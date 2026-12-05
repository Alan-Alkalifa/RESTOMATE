-- B1-T03: indexes for the five foreign keys the staging performance advisor flagged (M0-CL-02).
-- Without one, deleting or re-keying a referenced row scans the whole referencing table. Each
-- index leads with the constraint's columns, in the constraint's order.

create index default_role_permissions_permission_idx
  on public.default_role_permissions (permission_key);

create index role_permissions_role_idx
  on public.role_permissions (org_id, role_id);

create index location_staff_member_idx
  on public.location_staff (org_id, member_id);

create index staff_invitations_accepted_by_idx
  on public.staff_invitations (accepted_by);

create index staff_invitation_locations_invitation_idx
  on public.staff_invitation_locations (org_id, invitation_id);
