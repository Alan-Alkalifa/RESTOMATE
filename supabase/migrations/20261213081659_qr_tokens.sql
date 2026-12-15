-- M2-BE-04: table QR tokens.
--
-- Every table has a random token of 128 bits, made here. The printed code is the URL
-- https://<slug>.<root domain>/t/<token>, built by the app. No client role can read the token or
-- call the resolver: the app server does both, so M4 can rate limit the public page (Arcjet).

-- 16 random bytes as 22 URL-safe characters (base64url, no padding).
create function private.new_qr_token()
returns text
language sql
volatile
set search_path = ''
as $$
  select translate(encode(extensions.gen_random_bytes(16), 'base64'), '+/=', '-_');
$$;

revoke all on function private.new_qr_token() from public, anon, authenticated, service_role;

alter table public.tables alter column qr_token set default private.new_qr_token();
update public.tables set qr_token = private.new_qr_token() where qr_token is null;
alter table public.tables
  alter column qr_token set not null,
  add constraint tables_qr_token_format check (qr_token ~ '^[A-Za-z0-9_-]{22}$');

-- The old token stops working when this commits: no grace period.
create function public.rotate_table_qr(p_location_id uuid, p_table_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.lock_venue(p_location_id);
begin
  update public.tables set qr_token = private.new_qr_token()
  where id = p_table_id and location_id = p_location_id;
  if not found then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  perform private.write_audit(v_org, 'table.qr_rotated', 'table', p_table_id::text,
    jsonb_build_object('location_id', p_location_id));
end;
$$;

revoke all on function public.rotate_table_qr(uuid, uuid) from public, anon, service_role;
grant execute on function public.rotate_table_qr(uuid, uuid) to authenticated;

-- Read only. Null ("not available") for an unknown or rotated token, a deactivated table, area or
-- location, and a suspended organization alike.
create function public.resolve_table_qr(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'slug', o.slug,
    'location_name', l.name,
    'table_id', t.id,
    'table_label', t.label)
  from public.tables t
  join public.areas a on a.id = t.area_id
  join public.locations l on l.id = t.location_id
  join public.organizations o on o.id = t.org_id
  where t.qr_token = p_token
    and t.is_active and a.is_active and l.is_active
    and o.status = 'active';
$$;

revoke all on function public.resolve_table_qr(text) from public, anon, authenticated;
grant execute on function public.resolve_table_qr(text) to service_role;
