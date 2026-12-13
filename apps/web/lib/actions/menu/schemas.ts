import { z } from "zod";
import { UUID } from "../../auth/keys";
import {
  DIETARY_TAGS,
  MENU_IMAGE_MAX_BYTES,
  MENU_IMAGE_TYPES,
  MENU_DESCRIPTION_MAX,
  MENU_NAME_MAX,
  MENU_PRICE_MAX,
  MENU_TAX_BPS_MAX,
} from "./limits";

/**
 * The Zod schemas the menu forms and the Server Actions share (M2-BE-08): no server-only import,
 * no secret. The rules are the database's own (`limits.ts`). A message is a stable key, never text,
 * and never echoes what was typed. Nested lists (variants, modifiers) are plain objects: send JSON,
 * not a flat form.
 */

const blankToUndefined = (v: unknown) =>
  v === null || (typeof v === "string" && v.trim() === "") ? undefined : v;
const blankToNull = (v: unknown) =>
  v === undefined || v === null || (typeof v === "string" && v.trim() === "") ? null : v;

const uuid = (key: string) => z.string({ error: key }).regex(UUID, { error: key });
const orgId = uuid("menu.org.invalid");

/** A checkbox sends "on"/"true" (or nothing); a JSON caller sends a boolean. */
const flag = (key: string, fallback: boolean) =>
  z.preprocess(
    (v) =>
      v === "on" || v === "true"
        ? true
        : v === "false" || v === "" || v === null
          ? false
          : v === undefined
            ? fallback
            : v,
    z.boolean({ error: key }),
  );

const name = z
  .string({ error: "menu.name.required" })
  .trim()
  .min(1, { error: "menu.name.required" })
  .max(MENU_NAME_MAX, { error: "menu.name.too_long" });

const description = z.preprocess(
  blankToUndefined,
  z
    .string({ error: "menu.field.invalid" })
    .trim()
    .max(MENU_DESCRIPTION_MAX, { error: "menu.description.too_long" })
    .optional(),
);

const money = (key: string) =>
  z.coerce
    .number({ error: key })
    .int({ error: key })
    .min(0, { error: key })
    .max(MENU_PRICE_MAX, { error: key });

const price = money("menu.price.invalid");

// ---- Categories ----------------------------------------------------------------------------
export const saveCategorySchema = z.object({
  orgId,
  /** Absent creates. */
  id: uuid("menu.id.invalid").optional(),
  name,
  description,
  isActive: flag("menu.field.invalid", true),
});

/** Anything that acts on one row of an organization. */
export const rowSchema = z.object({ orgId, id: uuid("menu.id.invalid") });

// ---- Items ---------------------------------------------------------------------------------
const variantSchema = z.object({
  id: uuid("menu.id.invalid").optional(),
  name,
  price,
  isDefault: flag("menu.field.invalid", false),
});

export const saveItemSchema = z
  .object({
    orgId,
    id: uuid("menu.id.invalid").optional(),
    categoryId: uuid("menu.category.invalid"),
    name,
    description,
    price,
    /** Basis points; blank means the location's rate. */
    taxBps: z.preprocess(
      blankToNull,
      z.coerce
        .number({ error: "menu.tax.invalid" })
        .int({ error: "menu.tax.invalid" })
        .min(0, { error: "menu.tax.invalid" })
        .max(MENU_TAX_BPS_MAX, { error: "menu.tax.invalid" })
        .nullable(),
    ),
    dietaryTags: z
      .array(z.enum(DIETARY_TAGS, { error: "menu.dietary.invalid" }), {
        error: "menu.dietary.invalid",
      })
      .max(DIETARY_TAGS.length, { error: "menu.dietary.invalid" })
      .default([])
      .refine((tags) => new Set(tags).size === tags.length, { error: "menu.dietary.invalid" }),
    isPublished: flag("menu.field.invalid", false),
    variants: z
      .array(variantSchema, { error: "menu.variants.invalid" })
      .max(50, { error: "menu.variants.invalid" })
      .default([])
      .refine((v) => v.filter((x) => x.isDefault).length <= 1, { error: "menu.variants.default" }),
    groupIds: z
      .array(uuid("menu.groups.invalid"), { error: "menu.groups.invalid" })
      .max(20, { error: "menu.groups.invalid" })
      .default([])
      .refine((ids) => new Set(ids).size === ids.length, { error: "menu.groups.invalid" }),
  })
  .strict();

export const setPublishedSchema = z.object({
  orgId,
  id: uuid("menu.id.invalid"),
  published: flag("menu.field.invalid", false),
});

export const setArchivedSchema = z.object({
  orgId,
  id: uuid("menu.id.invalid"),
  archived: flag("menu.field.invalid", true),
});

// ---- Item image (M2-BE-09) -------------------------------------------------------------------
/** An empty file input sends a nameless file of size 0: that is "no image". */
export const setImageSchema = z.object({
  orgId,
  id: uuid("menu.id.invalid"),
  image: z.preprocess(
    (v) => (v instanceof Blob && v.size === 0 ? undefined : v),
    z
      .instanceof(Blob, { error: "menu.image.invalid" })
      .refine((f) => f.size <= MENU_IMAGE_MAX_BYTES, { error: "menu.image.too_large" })
      .refine((f) => (MENU_IMAGE_TYPES as readonly string[]).includes(f.type), {
        error: "menu.image.type",
      }),
  ),
});

export const removeImageSchema = z.object({ orgId, id: uuid("menu.id.invalid") });

// ---- Modifier groups -----------------------------------------------------------------------
const modifierSchema = z.object({
  id: uuid("menu.id.invalid").optional(),
  name,
  /** Blank or absent means free. */
  priceDelta: z.preprocess(blankToUndefined, money("menu.price.invalid").default(0)),
  isActive: flag("menu.field.invalid", true),
});

export const saveGroupSchema = z
  .object({
    orgId,
    id: uuid("menu.id.invalid").optional(),
    name,
    minSelect: z.coerce
      .number({ error: "menu.group.bounds_invalid" })
      .int({ error: "menu.group.bounds_invalid" })
      .min(0, { error: "menu.group.bounds_invalid" })
      .max(100, { error: "menu.group.bounds_invalid" }),
    maxSelect: z.coerce
      .number({ error: "menu.group.bounds_invalid" })
      .int({ error: "menu.group.bounds_invalid" })
      .min(1, { error: "menu.group.bounds_invalid" })
      .max(100, { error: "menu.group.bounds_invalid" }),
    modifiers: z
      .array(modifierSchema, { error: "menu.modifiers.invalid" })
      .max(100, { error: "menu.modifiers.invalid" })
      .default([]),
  })
  .refine((g) => g.maxSelect >= g.minSelect, {
    path: ["maxSelect"],
    error: "menu.group.bounds_invalid",
  });

// ---- Order ---------------------------------------------------------------------------------
export const REORDER_KINDS = ["categories", "items", "groups", "variants", "modifiers"] as const;
export const reorderSchema = z
  .object({
    orgId,
    kind: z.enum(REORDER_KINDS, { error: "menu.reorder.invalid" }),
    /** The whole list, in the new order. */
    ids: z
      .array(uuid("menu.reorder.invalid"), { error: "menu.reorder.invalid" })
      .max(500, { error: "menu.reorder.invalid" })
      .refine((ids) => new Set(ids).size === ids.length, { error: "menu.reorder.invalid" }),
    /** The item (for variants) or group (for modifiers) the list belongs to. */
    parentId: uuid("menu.reorder.invalid").optional(),
  })
  .refine((r) => (r.kind === "variants" || r.kind === "modifiers") === (r.parentId !== undefined), {
    path: ["parentId"],
    error: "menu.reorder.invalid",
  });

// ---- Overrides -----------------------------------------------------------------------------
const overrideTarget = {
  orgId,
  locationId: uuid("menu.location.invalid"),
  itemId: uuid("menu.id.invalid"),
  variantId: z.preprocess(blankToUndefined, uuid("menu.id.invalid").optional()),
};

export const overrideSchema = z.object({
  ...overrideTarget,
  /** Blank or null inherits the base price. */
  priceOverride: z.preprocess(blankToNull, money("menu.price.invalid").nullable()),
  isAvailable: flag("menu.field.invalid", true),
});

export const soldOutSchema = z.object({
  ...overrideTarget,
  soldOut: flag("menu.field.invalid", true),
});

// ---- Reads ---------------------------------------------------------------------------------
export const menuQuerySchema = z.object({ orgId });
export const locationMenuQuerySchema = z.object({
  orgId,
  locationId: uuid("menu.location.invalid"),
});

/** Field name -> message keys. An unexpected Zod message becomes a generic key: no text, no value. */
export function fieldErrorsOf(error: z.ZodError): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? "form");
    const key = issue.message.startsWith("menu.") ? issue.message : "menu.field.invalid";
    const list = (out[field] ??= []);
    if (!list.includes(key)) list.push(key);
  }
  return out;
}
