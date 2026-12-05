-- M1-BE-12: onboarding and branding constraints, and org-logos isolation.
-- The size limit and MIME list are enforced by the Storage service from the bucket row, so here
-- they are pinned on that row; the database itself refuses other file extensions.
begin;
select plan(47);

-- ---------------------------------------------------------------------------------------------
-- Fixture: two organizations. Org one has an owner, a manager, a cashier and a deactivated owner.
-- ---------------------------------------------------------------------------------------------
insert into auth.users (id, instance_id, aud, role, email)
select ('00000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'logo' || n || '@example.test'
from generate_series(1, 6) n;
-- 1 owner1, 2 manager1, 3 owner2, 4 second owner1 (deactivated), 5 non-member, 6 cashier1

insert into public.organizations (id, name, slug) values
  ('11111111-1111-1111-1111-111111111111', 'One', 'logo-one'),
  ('22222222-2222-2222-2222-222222222222', 'Two', 'logo-two');

update public.packages set max_staff = 10 where is_default;
insert into public.subscriptions (org_id, package_id, status, trial_ends_at, current_period_end)
select o.id, p.id, 'trialing', now() + interval '14 days', now() + interval '14 days'
from public.organizations o, public.packages p
where o.slug in ('logo-one', 'logo-two') and p.is_default;

insert into public.organization_members (org_id, user_id, role_id)
select r.org_id, ('00000000-0000-0000-0000-0000000000' || lpad(v.n::text, 2, '0'))::uuid, r.id
from (values
  ('11111111-1111-1111-1111-111111111111'::uuid, 1, 'owner'),
  ('11111111-1111-1111-1111-111111111111'::uuid, 2, 'manager'),
  ('22222222-2222-2222-2222-222222222222'::uuid, 3, 'owner'),
  ('11111111-1111-1111-1111-111111111111'::uuid, 4, 'owner'),
  ('11111111-1111-1111-1111-111111111111'::uuid, 6, 'cashier')
) v(org_id, n, key)
join public.roles r on r.org_id = v.org_id and r.system_key = v.key;
update public.organization_members set status = 'deactivated', deactivated_at = now()
where user_id = '00000000-0000-0000-0000-000000000004';

create function pg_temp.act_as(p_user int) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-0000000000' || lpad(p_user::text, 2, '0'), 'role', 'authenticated')::text,
    true);
$$;
grant execute on function pg_temp.act_as(int) to authenticated;

select is(
  (select count(*)::int from public.organizations
   where slug in ('demo', 'kopi-kedua') and onboarding_step = 'done' and onboarding_completed_at is not null),
  2,
  'the seeded organizations are done with onboarding'
);

-- ---------------------------------------------------------------------------------------------
-- organizations columns
-- ---------------------------------------------------------------------------------------------
select is(
  (select onboarding_step from public.organizations where slug = 'logo-one'), 'location',
  'a new organization starts at the location step'
);
select ok(
  (select onboarding_completed_at is null and logo_path is null and brand_primary is null and brand_accent is null
   from public.organizations where slug = 'logo-one'),
  'no completion time or branding by default'
);
select lives_ok($$update public.organizations set onboarding_step = 'branding' where slug = 'logo-one'$$, 'branding step');
select lives_ok($$update public.organizations set onboarding_step = 'plan' where slug = 'logo-one'$$, 'plan step');
select throws_ok($$update public.organizations set onboarding_step = 'menu' where slug = 'logo-one'$$, '23514', null, 'unknown step refused');
select throws_ok($$update public.organizations set onboarding_step = null where slug = 'logo-one'$$, '23502', null, 'null step refused');
select throws_ok($$update public.organizations set onboarding_step = 'done' where slug = 'logo-one'$$, '23514', null, 'done needs a completion time');
select throws_ok($$update public.organizations set onboarding_completed_at = now() where slug = 'logo-one'$$, '23514', null, 'a completion time needs done');
select lives_ok($$update public.organizations set onboarding_step = 'done', onboarding_completed_at = now() where slug = 'logo-one'$$, 'completion');

select lives_ok($$update public.organizations set brand_primary = '#0a1B2c', brand_accent = '#FFFFFF' where slug = 'logo-one'$$, '#RRGGBB accepted');
select throws_ok($$update public.organizations set brand_primary = '#fff' where slug = 'logo-one'$$, '23514', null, 'short colour refused');
select throws_ok($$update public.organizations set brand_primary = 'ff0000' where slug = 'logo-one'$$, '23514', null, 'colour without # refused');
select throws_ok($$update public.organizations set brand_primary = '#GG0000' where slug = 'logo-one'$$, '23514', null, 'non-hex primary refused');
select throws_ok($$update public.organizations set brand_accent = 'red' where slug = 'logo-one'$$, '23514', null, 'named accent refused');
select throws_ok($$update public.organizations set brand_accent = '#FF000080' where slug = 'logo-one'$$, '23514', null, 'accent with alpha refused');

select lives_ok($$update public.organizations set logo_path = '11111111-1111-1111-1111-111111111111/logo.webp' where slug = 'logo-one'$$, 'own logo path accepted');
select throws_ok($$update public.organizations set logo_path = '22222222-2222-2222-2222-222222222222/logo.png' where slug = 'logo-one'$$, '23514', null, 'another org''s logo path refused');
select throws_ok($$update public.organizations set logo_path = '11111111-1111-1111-1111-111111111111/logo.svg' where slug = 'logo-one'$$, '23514', null, 'svg logo path refused');
select throws_ok($$update public.organizations set logo_path = '11111111-1111-1111-1111-111111111111/a/logo.png' where slug = 'logo-one'$$, '23514', null, 'nested logo path refused');

-- Grants: the server writes the new columns, a signed-in client does not.
select ok(
  (select bool_and(has_column_privilege('service_role', 'public.organizations', c, 'update'))
   from unnest(array['onboarding_step', 'onboarding_completed_at', 'logo_path', 'brand_primary', 'brand_accent']) c),
  'service_role may update the new columns'
);
select ok(
  not (select bool_or(has_column_privilege(r, 'public.organizations', c, 'update'))
   from unnest(array['onboarding_step', 'onboarding_completed_at', 'logo_path', 'brand_primary', 'brand_accent']) c,
        unnest(array['anon', 'authenticated']) r),
  'clients may not update them'
);
select ok(not has_function_privilege('anon', 'private.org_logo_org_id(text)', 'execute'), 'anon cannot execute the path helper');

-- ---------------------------------------------------------------------------------------------
-- Bucket
-- ---------------------------------------------------------------------------------------------
select is(
  (select row(public, file_size_limit)::text from storage.buckets where id = 'org-logos'),
  row(true, 1048576::bigint)::text,
  'org-logos is public and capped at 1 MB'
);
select is(
  (select array_agg(m order by m) from storage.buckets, unnest(allowed_mime_types) m where id = 'org-logos'),
  array['image/jpeg', 'image/png', 'image/webp'],
  'PNG, JPEG and WebP only'
);

-- ---------------------------------------------------------------------------------------------
-- Object policies. One object per org, written by postgres.
-- ---------------------------------------------------------------------------------------------
insert into storage.objects (bucket_id, name) values
  ('org-logos', '11111111-1111-1111-1111-111111111111/logo.png'),
  ('org-logos', '22222222-2222-2222-2222-222222222222/logo.png');

set local role authenticated;

-- Owner of org one.
select pg_temp.act_as(1);
select results_eq(
  $$select name from storage.objects where bucket_id = 'org-logos' order by name$$,
  array['11111111-1111-1111-1111-111111111111/logo.png'],
  'owner reads only their own org''s logo objects'
);
select lives_ok($$insert into storage.objects (bucket_id, name) values ('org-logos', '11111111-1111-1111-1111-111111111111/new.jpg')$$, 'owner uploads to own folder');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('org-logos', '22222222-2222-2222-2222-222222222222/new.png')$$, '42501', null, 'owner cannot upload to another org');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('org-logos', '11111111-1111-1111-1111-111111111111/logo.svg')$$, '42501', null, 'svg name refused');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('org-logos', 'logo.png')$$, '42501', null, 'name without an org folder refused');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('org-logos', 'not-an-id/logo.png')$$, '42501', null, 'folder that is not an id refused');
select throws_ok($$update storage.objects set name = '22222222-2222-2222-2222-222222222222/moved.png' where name = '11111111-1111-1111-1111-111111111111/new.jpg'$$, '42501', null, 'owner cannot move an object into another org');
select is_empty(
  $$update storage.objects set version = 'x' where name = '22222222-2222-2222-2222-222222222222/logo.png' returning 1$$,
  'owner cannot replace another org''s logo'
);
select isnt_empty(
  $$update storage.objects set version = 'x' where name = '11111111-1111-1111-1111-111111111111/logo.png' returning 1$$,
  'owner replaces own logo'
);
-- The Storage API sets this before deleting; without it any direct delete is refused.
set local storage.allow_delete_query = 'true';
select is_empty(
  $$delete from storage.objects where name = '22222222-2222-2222-2222-222222222222/logo.png' returning 1$$,
  'owner cannot delete another org''s logo'
);
select isnt_empty(
  $$delete from storage.objects where name = '11111111-1111-1111-1111-111111111111/new.jpg' returning 1$$,
  'owner deletes own logo'
);

-- Manager: holds settings.branding.
select pg_temp.act_as(2);
select lives_ok($$insert into storage.objects (bucket_id, name) values ('org-logos', '11111111-1111-1111-1111-111111111111/m.png')$$, 'manager uploads to own org');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('org-logos', '22222222-2222-2222-2222-222222222222/m.png')$$, '42501', null, 'manager cannot upload to another org');

-- Cashier (no settings.branding), deactivated owner, non-member.
select pg_temp.act_as(6);
select is_empty($$select 1 from storage.objects where bucket_id = 'org-logos'$$, 'cashier without settings.branding reads no logo objects');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('org-logos', '11111111-1111-1111-1111-111111111111/c.png')$$, '42501', null, 'cashier cannot upload');
select is_empty($$delete from storage.objects where bucket_id = 'org-logos' returning 1$$, 'cashier cannot delete');

select pg_temp.act_as(4);
select is_empty($$select 1 from storage.objects where bucket_id = 'org-logos'$$, 'deactivated owner reads nothing');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('org-logos', '11111111-1111-1111-1111-111111111111/d.png')$$, '42501', null, 'deactivated owner cannot upload');

select pg_temp.act_as(5);
select throws_ok($$insert into storage.objects (bucket_id, name) values ('org-logos', '11111111-1111-1111-1111-111111111111/n.png')$$, '42501', null, 'non-member cannot upload');

reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is_empty($$select 1 from storage.objects where bucket_id = 'org-logos'$$, 'anon lists nothing');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('org-logos', '11111111-1111-1111-1111-111111111111/a.png')$$, '42501', null, 'anon cannot upload');
reset role;

-- A suspended organization loses write access.
update public.organizations set status = 'suspended' where slug = 'logo-one';
set local role authenticated;
select pg_temp.act_as(1);
select throws_ok($$insert into storage.objects (bucket_id, name) values ('org-logos', '11111111-1111-1111-1111-111111111111/s.png')$$, '42501', null, 'suspended org cannot upload');
reset role;

select * from finish();
rollback;
