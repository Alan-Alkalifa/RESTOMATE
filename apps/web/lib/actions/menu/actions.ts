"use server";

import { updateTag } from "next/cache";
import {
  type ActionResult,
  type OrgContext,
  fail,
  getOrgContext,
  hasPermission,
  ok,
  requirePermission,
} from "../../auth";
import { createClient } from "../../supabase/server";
import { readInput as readFields } from "../organization/schemas";
import { menuErrorResult } from "./errors";
import { MENU_IMAGE_BUCKET, menuImagePath, sniffMenuImageType } from "./image";
import {
  fieldErrorsOf,
  overrideSchema,
  removeImageSchema,
  reorderSchema,
  rowSchema,
  saveCategorySchema,
  saveGroupSchema,
  saveItemSchema,
  setArchivedSchema,
  setImageSchema,
  setPublishedSchema,
  soldOutSchema,
} from "./schemas";
import { menuTag, overridesTag } from "./tags";
import type { z } from "zod";

/*
 * Menu actions (M2-BE-08). Each action: parse with the shared Zod schema, find the caller's
 * membership (`getOrgContext`), check the permission, then write as the caller (RLS and the
 * database functions check again), then refresh the cache tag the change touches with `updateTag`:
 * `menuTag(org)` for the menu, `overridesTag(location)` for prices, hiding and sold out at a
 * location. Saving an item with its variants and groups, or a group with its modifiers, is ONE
 * database function: it all happens or none of it does. An item is archived, never deleted.
 * `input` is a plain object (nested lists are JSON); a flat `FormData` also works.
 */

/** The form's string fields, and its files (the item image). Anything else is a plain object. */
function readInput(raw: unknown): Record<string, unknown> {
  if (!(raw instanceof FormData)) return readFields(raw);
  return Object.fromEntries(raw.entries());
}

type Parse<S extends z.ZodType> =
  { ok: true; data: z.output<S> } | { ok: false; result: ReturnType<typeof fail> };

function parse<S extends z.ZodType>(schema: S, input: unknown): Parse<S> {
  const parsed = schema.safeParse(readInput(input));
  if (parsed.success) return { ok: true, data: parsed.data };
  return { ok: false, result: fail("validation", fieldErrorsOf(parsed.error)) };
}

type Gate = { ok: true; ctx: OrgContext } | { ok: false; result: ReturnType<typeof fail> };

/** The caller's membership in the organization, and the permission (menu.manage by default). */
async function gate(orgId: string, allow: (ctx: OrgContext) => boolean): Promise<Gate> {
  const access = await getOrgContext({ orgId });
  if (!access.ok) return { ok: false, result: fail(access.reason) };
  if (!allow(access.ctx)) return { ok: false, result: fail("forbidden") };
  return { ok: true, ctx: access.ctx };
}

const canManage = (ctx: OrgContext) => requirePermission(ctx, "menu.manage").ok;

/** Parse, then gate. Everything else the actions do comes after both. */
async function enter<S extends z.ZodType>(
  schema: S,
  input: unknown,
  allow: (ctx: OrgContext) => boolean = canManage,
): Promise<
  { ok: true; data: z.output<S>; ctx: OrgContext } | { ok: false; result: ReturnType<typeof fail> }
> {
  const parsed = parse(schema, input);
  if (!parsed.ok) return parsed;
  const orgId = (parsed.data as { orgId: string }).orgId;
  const gated = await gate(orgId, allow);
  if (!gated.ok) return gated;
  return { ok: true, data: parsed.data, ctx: gated.ctx };
}

const refreshMenu = (orgId: string) => updateTag(menuTag(orgId));

// ---- Categories ----------------------------------------------------------------------------

/** Create (no `id`) or edit a category. `isActive` false hides it, and so its items, from guests. */
export async function saveCategory(input: unknown): Promise<ActionResult<{ id: string }>> {
  const entered = await enter(saveCategorySchema, input);
  if (!entered.ok) return entered.result;
  const { data: v, ctx } = entered;
  const orgId = ctx.org.id; // the verified org, never the caller's value

  const supabase = await createClient();
  const values = { name: v.name, description: v.description ?? null, is_active: v.isActive };
  if (v.id === undefined) {
    const { data, error } = await supabase
      .from("menu_categories")
      .insert({ org_id: orgId, ...values })
      .select("id")
      .single();
    if (error) return menuErrorResult(error);
    refreshMenu(orgId);
    return ok({ id: data.id });
  }
  const { data, error } = await supabase
    .from("menu_categories")
    .update(values)
    .eq("id", v.id)
    .eq("org_id", orgId)
    .select("id");
  if (error) return menuErrorResult(error);
  if (!data?.length) return fail("not_found", { form: ["menu.category.not_found"] });
  refreshMenu(orgId);
  return ok({ id: v.id });
}

/** Delete an empty category. One that still has items is `conflict` (`menu.in_use`): move or archive them first. */
export async function deleteCategory(input: unknown): Promise<ActionResult<void>> {
  const entered = await enter(rowSchema, input);
  if (!entered.ok) return entered.result;
  const { data: v, ctx } = entered;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("menu_categories")
    .delete()
    .eq("id", v.id)
    .eq("org_id", ctx.org.id)
    .select("id");
  if (error) return menuErrorResult(error);
  if (!data?.length) return fail("not_found", { form: ["menu.category.not_found"] });
  refreshMenu(ctx.org.id);
  return ok();
}

// ---- Items ---------------------------------------------------------------------------------

/**
 * Create (no `id`) or edit an item together with its variants and modifier-group links, in one
 * transaction: a failed save leaves nothing half written, so the screen keeps what was typed.
 * Variants and groups not in the lists are removed from the item. The image is saved separately.
 */
export async function saveMenuItem(input: unknown): Promise<ActionResult<{ id: string }>> {
  const entered = await enter(saveItemSchema, input);
  if (!entered.ok) return entered.result;
  const { data: v, ctx } = entered;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_menu_item", {
    p_org_id: ctx.org.id,
    p_item_id: (v.id ?? null) as string, // null creates
    p_category_id: v.categoryId,
    p_name: v.name,
    p_description: (v.description ?? null) as string, // null is a value here: the generated type has no default
    p_price: v.price,
    p_tax_bps: v.taxBps as number, // null: the location's rate
    p_dietary_tags: v.dietaryTags,
    p_is_published: v.isPublished,
    p_variants: v.variants.map((x) => ({
      id: x.id ?? null,
      name: x.name,
      price: x.price,
      isDefault: x.isDefault,
    })),
    p_group_ids: v.groupIds,
  });
  if (error) return menuErrorResult(error);
  if (!data) return fail("unknown");
  refreshMenu(ctx.org.id);
  return ok({ id: data });
}

/** Show or hide an item from guests. An archived item can't be published. */
export async function setMenuItemPublished(input: unknown): Promise<ActionResult<void>> {
  const entered = await enter(setPublishedSchema, input);
  if (!entered.ok) return entered.result;
  const { data: v, ctx } = entered;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("menu_items")
    .update({ is_published: v.published })
    .eq("id", v.id)
    .eq("org_id", ctx.org.id)
    .is("archived_at", null)
    .select("id");
  if (error) return menuErrorResult(error);
  if (!data?.length) return fail("not_found", { form: ["menu.item.not_found"] });
  refreshMenu(ctx.org.id);
  return ok();
}

/**
 * Archive an item (it leaves the menu and is unpublished, but every row stays, so history and
 * orders keep working) or restore it (it comes back unpublished). Items are never deleted.
 */
export async function setMenuItemArchived(input: unknown): Promise<ActionResult<void>> {
  const entered = await enter(setArchivedSchema, input);
  if (!entered.ok) return entered.result;
  const { data: v, ctx } = entered;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("menu_items")
    .update(
      v.archived
        ? { archived_at: new Date().toISOString(), is_published: false }
        : { archived_at: null },
    )
    .eq("id", v.id)
    .eq("org_id", ctx.org.id)
    .select("id");
  if (error) return menuErrorResult(error);
  if (!data?.length) return fail("not_found", { form: ["menu.item.not_found"] });
  refreshMenu(ctx.org.id);
  return ok();
}

// ---- Item image (M2-BE-09) -----------------------------------------------------------------

type Client = Awaited<ReturnType<typeof createClient>>;

/** Remove objects from Storage. Best effort: an unused file in the org's own folder is harmless. */
async function removeObjects(supabase: Client, paths: string[]) {
  if (!paths.length) return;
  try {
    await supabase.storage.from(MENU_IMAGE_BUCKET).remove(paths);
  } catch {
    // Left for the next clean-up pass or ignored: the menu already points elsewhere.
  }
}

/**
 * Clean-up on the next image write: images of items archived more than 30 days ago are removed
 * from Storage, then their paths cleared. Never fails the write it rides on.
 */
async function cleanupArchivedImages(supabase: Client, orgId: string) {
  try {
    const { data, error } = await supabase.rpc("stale_menu_images", { p_org_id: orgId });
    if (error || !data?.length) return;
    const removed = await supabase.storage.from(MENU_IMAGE_BUCKET).remove(data);
    if (removed.error) return;
    await supabase.rpc("clear_menu_image_paths", { p_org_id: orgId, p_paths: data });
  } catch {
    // Tried again at the next image write.
  }
}

/**
 * Set or replace an item's image (one per item). Checked here before anything is stored: size,
 * declared type and the file's first bytes (JPEG, PNG or WebP; never SVG). Uploaded as the caller
 * under a new random name, then the item is pointed at it in one database call; the old object is
 * deleted afterwards. If pointing fails the new upload is removed. Send `FormData` with `image`.
 */
export async function setMenuItemImage(
  input: unknown,
): Promise<ActionResult<{ imagePath: string }>> {
  const entered = await enter(setImageSchema, input);
  if (!entered.ok) return entered.result;
  const { data: v, ctx } = entered;

  const bytes = new Uint8Array(await v.image.arrayBuffer());
  const type = sniffMenuImageType(bytes);
  if (!type || type !== v.image.type) return fail("validation", { image: ["menu.image.type"] });

  const supabase = await createClient();
  const path = menuImagePath(ctx.org.id, v.id, type);
  const stored = await supabase.storage
    .from(MENU_IMAGE_BUCKET)
    .upload(path, bytes, { contentType: type, upsert: false });
  if (stored.error) {
    // The insert policy refuses an item that isn't this organization's (or a missing permission).
    return fail(
      /row-level security|unauthorized|403/i.test(stored.error.message)
        ? "forbidden"
        : "unavailable",
    );
  }

  const { data: previous, error } = await supabase.rpc("set_menu_item_image", {
    p_org_id: ctx.org.id,
    p_item_id: v.id,
    p_path: path,
  });
  if (error) {
    await removeObjects(supabase, [path]);
    return menuErrorResult(error);
  }
  if (previous) await removeObjects(supabase, [previous]);
  await cleanupArchivedImages(supabase, ctx.org.id);
  refreshMenu(ctx.org.id);
  return ok({ imagePath: path });
}

/** Remove an item's image; the object is deleted from Storage. Removing none is not an error. */
export async function removeMenuItemImage(input: unknown): Promise<ActionResult<void>> {
  const entered = await enter(removeImageSchema, input);
  if (!entered.ok) return entered.result;
  const { data: v, ctx } = entered;

  const supabase = await createClient();
  const { data: previous, error } = await supabase.rpc("set_menu_item_image", {
    p_org_id: ctx.org.id,
    p_item_id: v.id,
    p_path: undefined,
  });
  if (error) return menuErrorResult(error);
  if (previous) await removeObjects(supabase, [previous]);
  await cleanupArchivedImages(supabase, ctx.org.id);
  refreshMenu(ctx.org.id);
  return ok();
}

// ---- Modifier groups -----------------------------------------------------------------------

/**
 * Create (no `id`) or edit a modifier group with its modifiers, in one transaction. `minSelect` 0
 * is optional; `maxSelect` 1 with `minSelect` 1 is a required single choice. Modifiers not in the
 * list are removed.
 */
export async function saveModifierGroup(input: unknown): Promise<ActionResult<{ id: string }>> {
  const entered = await enter(saveGroupSchema, input);
  if (!entered.ok) return entered.result;
  const { data: v, ctx } = entered;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_modifier_group", {
    p_org_id: ctx.org.id,
    p_group_id: (v.id ?? null) as string, // null creates
    p_name: v.name,
    p_min_select: v.minSelect,
    p_max_select: v.maxSelect,
    p_modifiers: v.modifiers.map((m) => ({
      id: m.id ?? null,
      name: m.name,
      priceDelta: m.priceDelta,
      isActive: m.isActive,
    })),
  });
  if (error) return menuErrorResult(error);
  if (!data) return fail("unknown");
  refreshMenu(ctx.org.id);
  return ok({ id: data });
}

/** Delete a group nothing uses. One attached to an item is `conflict` (`menu.in_use`): detach it first. */
export async function deleteModifierGroup(input: unknown): Promise<ActionResult<void>> {
  const entered = await enter(rowSchema, input);
  if (!entered.ok) return entered.result;
  const { data: v, ctx } = entered;

  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_modifier_group", {
    p_org_id: ctx.org.id,
    p_group_id: v.id,
  });
  if (error) return menuErrorResult(error);
  refreshMenu(ctx.org.id);
  return ok();
}

// ---- Order ---------------------------------------------------------------------------------

/**
 * Save the order of one whole list in one call: `ids` in the new order. `kind` is categories,
 * items, groups, variants (with `parentId` = the item) or modifiers (with `parentId` = the group).
 * An id that isn't in the organization refuses the whole call.
 */
export async function reorderMenu(input: unknown): Promise<ActionResult<void>> {
  const entered = await enter(reorderSchema, input);
  if (!entered.ok) return entered.result;
  const { data: v, ctx } = entered;

  const supabase = await createClient();
  const { error } = await supabase.rpc("reorder_menu", {
    p_org_id: ctx.org.id,
    p_kind: v.kind,
    p_ids: v.ids,
    p_parent_id: v.parentId,
  });
  if (error) return menuErrorResult(error);
  refreshMenu(ctx.org.id);
  return ok();
}

// ---- Overrides and sold out ----------------------------------------------------------------

/**
 * Price and availability of an item (or one variant) at one location. A blank `priceOverride`
 * inherits the base price again; `isAvailable` false hides it at this location. Needs `menu.manage`.
 */
export async function setMenuOverride(input: unknown): Promise<ActionResult<void>> {
  const entered = await enter(overrideSchema, input);
  if (!entered.ok) return entered.result;
  const { data: v } = entered;

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_menu_override", {
    p_location_id: v.locationId,
    p_item_id: v.itemId,
    p_variant_id: v.variantId,
    p_price_override: v.priceOverride ?? undefined, // blank inherits the base price
    p_is_available: v.isAvailable,
  });
  if (error) return menuErrorResult(error);
  updateTag(overridesTag(v.locationId));
  return ok();
}

/**
 * Mark an item (or one variant) sold out at a location until the end of the day there, or put it
 * back on sale. Needs `menu.manage`, or `pos.use` with access to that location (the database checks
 * the location). It never changes a price.
 */
export async function setMenuSoldOut(input: unknown): Promise<ActionResult<void>> {
  const entered = await enter(
    soldOutSchema,
    input,
    (ctx) => hasPermission(ctx, "menu.manage") || hasPermission(ctx, "pos.use"),
  );
  if (!entered.ok) return entered.result;
  const { data: v } = entered;

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_menu_sold_out", {
    p_location_id: v.locationId,
    p_item_id: v.itemId,
    p_variant_id: v.variantId,
    p_sold_out: v.soldOut,
  });
  if (error) return menuErrorResult(error);
  // The POS views read this tag.
  updateTag(overridesTag(v.locationId));
  return ok();
}
