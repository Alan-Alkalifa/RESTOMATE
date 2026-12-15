/**
 * The menu's fixed rules (M2-LD-02, PLAN section 14). The database enforces the same values; keep
 * them in step with `supabase/migrations/*_menu_schema.sql`. No server-only import, no secret: safe in
 * a client component.
 */

/** Dietary tags: a fixed set. Anything else is refused. */
export const DIETARY_TAGS = [
  "halal",
  "vegetarian",
  "vegan",
  "spicy",
  "contains_pork",
  "contains_alcohol",
  "contains_nuts",
  "contains_seafood",
  "gluten_free",
  "dairy_free",
] as const;
export type DietaryTag = (typeof DIETARY_TAGS)[number];

export const isDietaryTag = (value: unknown): value is DietaryTag =>
  typeof value === "string" && (DIETARY_TAGS as readonly string[]).includes(value);

/** Names, 1 to 120 characters after trimming. */
export const MENU_NAME_MAX = 120;
/** Descriptions, up to 1000 characters. */
export const MENU_DESCRIPTION_MAX = 1000;
/** Prices and price deltas: whole IDR, 0 to 100,000,000. */
export const MENU_PRICE_MAX = 100_000_000;
/** Tax in basis points, 0 to 10000. Null on an item means the location's rate. */
export const MENU_TAX_BPS_MAX = 10_000;

/** Menu images (M2-BE-09): the same values as the `menu-images` bucket. */
export const MENU_IMAGE_MAX_BYTES = 2_097_152;
export const MENU_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
