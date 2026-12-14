import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { type ActionResult, fail, getOrgContext, ok } from "../../auth";
import { createClient } from "../../supabase/server";
import { readInput } from "../organization/schemas";
import { fieldErrorsOf, locationMenuQuerySchema, menuQuerySchema } from "./schemas";
import { menuTag, overridesTag } from "./tags";

/*
 * Menu reads (M2-BE-08). Any active member of the organization may read (the database decides
 * what they see). Private caches: a result is reused within a request and never shared between
 * users, and the user and organization IDs are the key. Tags hold IDs only. Render inside
 * `<Suspense>`.
 */

export type MenuVariant = {
  id: string;
  name: string;
  price: number;
  isDefault: boolean;
  sortOrder: number;
};
export type MenuItem = {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  imagePath: string | null;
  price: number;
  /** Basis points; null means the location's rate. */
  taxBps: number | null;
  dietaryTags: string[];
  isPublished: boolean;
  archivedAt: string | null;
  sortOrder: number;
  variants: MenuVariant[];
  /** Attached modifier groups, in order. */
  groupIds: string[];
};
export type MenuCategory = {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  sortOrder: number;
};
export type MenuModifier = {
  id: string;
  name: string;
  priceDelta: number;
  isActive: boolean;
  sortOrder: number;
};
export type MenuGroup = {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  sortOrder: number;
  modifiers: MenuModifier[];
};
export type MenuData = {
  categories: MenuCategory[];
  items: MenuItem[];
  groups: MenuGroup[];
};

const bySort = <T extends { sortOrder: number }>(a: T, b: T) => a.sortOrder - b.sortOrder;

async function loadMenu(userId: string, orgId: string): Promise<MenuData> {
  "use cache: private";
  cacheTag(menuTag(orgId));
  cacheLife({ stale: 30 });
  void userId; // part of the key: the cache is per user

  const supabase = await createClient();
  const [categories, items, groups] = await Promise.all([
    supabase
      .from("menu_categories")
      .select("id, name, description, is_active, sort_order")
      .eq("org_id", orgId)
      .order("sort_order")
      .limit(500),
    supabase
      .from("menu_items")
      .select(
        "id, category_id, name, description, image_path, price, tax_bps, dietary_tags, is_published, archived_at, sort_order, item_variants(id, name, price, is_default, sort_order), item_modifier_groups(group_id, sort_order)",
      )
      .eq("org_id", orgId)
      .order("sort_order")
      .limit(2000),
    supabase
      .from("modifier_groups")
      .select(
        "id, name, min_select, max_select, sort_order, modifiers(id, name, price_delta, is_active, sort_order)",
      )
      .eq("org_id", orgId)
      .order("sort_order")
      .limit(500),
  ]);
  // Thrown, so a failure is never cached or read as an empty menu.
  if (categories.error || items.error || groups.error) throw new Error("menu_unavailable");

  return {
    categories: (categories.data ?? []).map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description,
      isActive: c.is_active,
      sortOrder: c.sort_order,
    })),
    items: (items.data ?? []).map((i) => ({
      id: i.id,
      categoryId: i.category_id,
      name: i.name,
      description: i.description,
      imagePath: i.image_path,
      price: i.price,
      taxBps: i.tax_bps,
      dietaryTags: i.dietary_tags,
      isPublished: i.is_published,
      archivedAt: i.archived_at,
      sortOrder: i.sort_order,
      variants: i.item_variants
        .map((v) => ({
          id: v.id,
          name: v.name,
          price: v.price,
          isDefault: v.is_default,
          sortOrder: v.sort_order,
        }))
        .sort(bySort),
      groupIds: [...i.item_modifier_groups]
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((l) => l.group_id),
    })),
    groups: (groups.data ?? []).map((g) => ({
      id: g.id,
      name: g.name,
      minSelect: g.min_select,
      maxSelect: g.max_select,
      sortOrder: g.sort_order,
      modifiers: g.modifiers
        .map((m) => ({
          id: m.id,
          name: m.name,
          priceDelta: m.price_delta,
          isActive: m.is_active,
          sortOrder: m.sort_order,
        }))
        .sort(bySort),
    })),
  };
}

/** The organization's whole menu, in order, archived items included (the screen filters). */
export async function getMenu(input: unknown): Promise<ActionResult<MenuData>> {
  const parsed = menuQuerySchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const access = await getOrgContext({ orgId: parsed.data.orgId });
  if (!access.ok) return fail(access.reason);
  try {
    return ok(await loadMenu(access.ctx.user.id, access.ctx.org.id));
  } catch {
    return fail("unavailable");
  }
}

export type LocationMenuItem = {
  itemId: string;
  categoryId: string;
  /** The override if there is one, else the base price. */
  price: number;
  priceOverridden: boolean;
  /** Published, not archived, its category active, and not hidden at this location. */
  isAvailable: boolean;
  /** This location's override hides it; false with no override. */
  isHidden: boolean;
  /** Sold out until the end of today at this location. */
  isSoldOut: boolean;
};
export type LocationMenuVariant = {
  itemId: string;
  variantId: string;
  price: number;
  priceOverridden: boolean;
  isAvailable: boolean;
  /** This location's override hides the variant itself (its item's is on the item). */
  isHidden: boolean;
  /** Sold out, itself or with its item. */
  isSoldOut: boolean;
};
export type LocationMenu = { items: LocationMenuItem[]; variants: LocationMenuVariant[] };

async function loadLocationMenu(
  userId: string,
  orgId: string,
  locationId: string,
): Promise<LocationMenu> {
  "use cache: private";
  cacheTag(menuTag(orgId), overridesTag(locationId));
  // Sold out ends at local midnight with no write, so a stored copy must not outlive the minute.
  cacheLife({ stale: 30, revalidate: 60, expire: 300 });
  void userId;

  const supabase = await createClient();
  const [items, variants] = await Promise.all([
    supabase
      .from("location_menu_items")
      .select("item_id, category_id, price, price_overridden, is_available, is_sold_out, is_hidden")
      .eq("org_id", orgId)
      .eq("location_id", locationId)
      .limit(2000),
    supabase
      .from("location_menu_variants")
      .select("item_id, variant_id, price, price_overridden, is_available, is_sold_out, is_hidden")
      .eq("org_id", orgId)
      .eq("location_id", locationId)
      .limit(5000),
  ]);
  if (items.error || variants.error) throw new Error("location_menu_unavailable");

  return {
    items: (items.data ?? []).map((r) => ({
      itemId: r.item_id ?? "",
      categoryId: r.category_id ?? "",
      price: r.price ?? 0,
      priceOverridden: r.price_overridden ?? false,
      isAvailable: r.is_available ?? false,
      isHidden: r.is_hidden ?? false,
      isSoldOut: r.is_sold_out ?? false,
    })),
    variants: (variants.data ?? []).map((r) => ({
      itemId: r.item_id ?? "",
      variantId: r.variant_id ?? "",
      price: r.price ?? 0,
      priceOverridden: r.price_overridden ?? false,
      isAvailable: r.is_available ?? false,
      isHidden: r.is_hidden ?? false,
      isSoldOut: r.is_sold_out ?? false,
    })),
  };
}

/**
 * The menu as one location sees it: effective price, availability and sold out per item and
 * variant. A member sees only locations they work at (Owner and Manager every one).
 */
export async function getLocationMenu(input: unknown): Promise<ActionResult<LocationMenu>> {
  const parsed = locationMenuQuerySchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const access = await getOrgContext({ orgId: parsed.data.orgId });
  if (!access.ok) return fail(access.reason);
  try {
    return ok(
      await loadLocationMenu(access.ctx.user.id, access.ctx.org.id, parsed.data.locationId),
    );
  } catch {
    return fail("unavailable");
  }
}
