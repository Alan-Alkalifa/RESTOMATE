-- M2-BE-19: the location menu says when an item or variant is hidden at the location.
--
-- is_available folds "hidden here" together with draft, archived and inactive category, so a screen
-- can't tell which one applies. is_hidden is the override's own state: true only when this
-- location's override hides that row, false when there is no override. A variant's is_hidden does
-- not follow its item's. is_available is unchanged.
--
-- The new column goes last (`create or replace view` can only append), so existing readers are
-- unaffected, and the views keep their grants. security_invoker must be restated: replacing a view
-- resets its options.

create or replace view public.location_menu_items with (security_invoker = true) as
select
  l.org_id,
  l.id as location_id,
  i.id as item_id,
  i.category_id,
  coalesce(o.price_override, i.price) as price,
  (o.price_override is not null) as price_overridden,
  (i.is_published and i.archived_at is null and c.is_active and coalesce(o.is_available, true)) as is_available,
  private.is_sold_out(o.sold_out_on, l.timezone) as is_sold_out,
  not coalesce(o.is_available, true) as is_hidden
from public.locations l
join public.menu_items i on i.org_id = l.org_id
join public.menu_categories c on c.org_id = i.org_id and c.id = i.category_id
left join public.location_menu_overrides o
  on o.location_id = l.id and o.item_id = i.id and o.variant_id is null;

create or replace view public.location_menu_variants with (security_invoker = true) as
select
  l.org_id,
  l.id as location_id,
  v.item_id,
  v.id as variant_id,
  coalesce(o.price_override, v.price) as price,
  (o.price_override is not null) as price_overridden,
  coalesce(o.is_available, true) as is_available,
  (private.is_sold_out(o.sold_out_on, l.timezone) or private.is_sold_out(oi.sold_out_on, l.timezone)) as is_sold_out,
  not coalesce(o.is_available, true) as is_hidden
from public.locations l
join public.item_variants v on v.org_id = l.org_id
left join public.location_menu_overrides o
  on o.location_id = l.id and o.item_id = v.item_id and o.variant_id = v.id
left join public.location_menu_overrides oi
  on oi.location_id = l.id and oi.item_id = v.item_id and oi.variant_id is null;
