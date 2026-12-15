-- M2-BE-09: menu images. One image per item, in the public `menu-images` bucket, named
-- '<org id>/<item id>/<random>.<png|jpg|webp>'.
--
--   * Public read by URL (the storefront shows it in M4); listing is closed: only members with
--     menu.manage can list, write or delete, and only under their own organization's folder, and
--     only for an item of that organization.
--   * A replace is a new random name; the old object is deleted by the server after the row points
--     at the new one (set_menu_item_image returns the old path).
--   * Archived items keep their image until clean-up: the next image write in the organization asks
--     for images of items archived more than 30 days ago (stale_menu_images), removes them from
--     Storage, then clears the paths (clear_menu_image_paths).
-- The server checks the file's bytes, size and type before uploading; the bucket enforces the same
-- size and type list. No SVG, because it can carry script.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('menu-images', 'menu-images', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- The pieces of an object name, or null for any other name (so the policies fail closed).
create function private.menu_image_org_id(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Za-z0-9][A-Za-z0-9_-]{0,99}\.(png|jpg|webp)$'
    then split_part(p_name, '/', 1)::uuid
  end;
$$;

create function private.menu_image_item_id(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when private.menu_image_org_id(p_name) is not null then split_part(p_name, '/', 2)::uuid
  end;
$$;

-- Permission plus, when asked, that the item belongs to the organization in the path.
create function private.can_write_menu_image(p_name text, p_check_item boolean)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    private.has_permission(private.menu_image_org_id(p_name), 'menu.manage')
    and (
      not p_check_item
      or exists (
        select 1 from public.menu_items i
        where i.id = private.menu_image_item_id(p_name)
          and i.org_id = private.menu_image_org_id(p_name)
      )
    ),
    false
  );
$$;

revoke all on function private.menu_image_org_id(text) from public, anon;
revoke all on function private.menu_image_item_id(text) from public, anon;
revoke all on function private.can_write_menu_image(text, boolean) from public, anon;
grant execute on function private.menu_image_org_id(text) to authenticated;
grant execute on function private.menu_image_item_id(text) to authenticated;
grant execute on function private.can_write_menu_image(text, boolean) to authenticated;

-- No update policy: an image is replaced by a new name. anon has no policy at all; the bucket is
-- public, so Storage serves a file whose path is known without asking these.
create policy menu_images_select on storage.objects
  for select to authenticated
  using (bucket_id = 'menu-images' and (select private.can_write_menu_image(name, false)));

create policy menu_images_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'menu-images' and (select private.can_write_menu_image(name, true)));

create policy menu_images_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'menu-images' and (select private.can_write_menu_image(name, false)));

-- The stored path always belongs to its own item.
alter table public.menu_items
  add constraint menu_items_image_path_own
  check (image_path is null or image_path like org_id::text || '/' || id::text || '/%');

-- ---------------------------------------------------------------------------------------------
-- set_menu_item_image: point the item at an uploaded object (null removes the image). Returns the
-- path it replaced, for the server to delete from Storage.
-- ---------------------------------------------------------------------------------------------
create function public.set_menu_item_image(p_org_id uuid, p_item_id uuid, p_path text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_previous text;
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  if not private.has_permission(p_org_id, 'menu.manage') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_path is not null
     and (private.menu_image_org_id(p_path) is distinct from p_org_id
          or private.menu_image_item_id(p_path) is distinct from p_item_id) then
    raise exception 'IMAGE_PATH_INVALID' using errcode = 'P0001';
  end if;

  select i.image_path into v_previous
  from public.menu_items i
  where i.id = p_item_id and i.org_id = p_org_id
  for update;
  if not found then
    raise exception 'ITEM_NOT_FOUND' using errcode = 'P0002';
  end if;

  update public.menu_items set image_path = p_path where id = p_item_id;
  return case when v_previous is distinct from p_path then v_previous end;
end;
$$;

-- Images of items archived more than 30 days ago (at most 50 per call).
create function public.stale_menu_images(p_org_id uuid)
returns setof text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  if not private.has_permission(p_org_id, 'menu.manage') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  return query
    select i.image_path from public.menu_items i
    where i.org_id = p_org_id and i.image_path is not null
      and i.archived_at is not null and i.archived_at < now() - interval '30 days'
    order by i.archived_at
    limit 50;
end;
$$;

-- After those objects are removed from Storage: forget the paths (only of items still archived).
create function public.clear_menu_image_paths(p_org_id uuid, p_paths text[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = '28000';
  end if;
  if not private.has_permission(p_org_id, 'menu.manage') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  update public.menu_items
  set image_path = null
  where org_id = p_org_id
    and image_path = any (coalesce(p_paths, '{}'))
    and archived_at is not null and archived_at < now() - interval '30 days';
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.set_menu_item_image(uuid, uuid, text) from public, anon;
revoke all on function public.stale_menu_images(uuid) from public, anon;
revoke all on function public.clear_menu_image_paths(uuid, text[]) from public, anon;
grant execute on function public.set_menu_item_image(uuid, uuid, text) to authenticated;
grant execute on function public.stale_menu_images(uuid) to authenticated;
grant execute on function public.clear_menu_image_paths(uuid, text[]) to authenticated;
