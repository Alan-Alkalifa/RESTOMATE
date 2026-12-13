import type { LocationMenu, MenuCategory, MenuItem } from "@/lib/actions/menu/read";

/** One item, or one of its variants, as a location sees it. */
export type Row = {
  variantId?: string;
  name: string;
  /** What the location charges. */
  price: number;
  /** The shared menu's price. */
  menuPrice: number;
  priceOverridden: boolean;
  /** Hidden at this location; `null` when the read can't tell (see `itemState`). */
  hidden: boolean | null;
  soldOut: boolean;
};

export type ItemState = Row & { variants: Row[] };

/**
 * The shared menu joined with a location's view. `isAvailable` of an item also says draft and
 * inactive category, so for those the read can't tell whether the item is hidden here (MVA-T34
 * adds `isHidden`). A variant's is only its own.
 */
export function itemState(
  item: MenuItem,
  category: MenuCategory,
  location: LocationMenu,
): ItemState {
  const here = location.items.find((r) => r.itemId === item.id);
  const known = item.isPublished && category.isActive && here !== undefined;
  return {
    name: item.name,
    price: here?.price ?? item.price,
    menuPrice: item.price,
    priceOverridden: here?.priceOverridden ?? false,
    hidden: known ? !here.isAvailable : null,
    soldOut: here?.isSoldOut ?? false,
    variants: item.variants.map((v) => {
      const row = location.variants.find((r) => r.variantId === v.id);
      return {
        variantId: v.id,
        name: v.name,
        price: row?.price ?? v.price,
        menuPrice: v.price,
        priceOverridden: row?.priceOverridden ?? false,
        hidden: row ? !row.isAvailable : null,
        soldOut: row?.isSoldOut ?? false,
      };
    }),
  };
}

/** Milliseconds until the next midnight in `timezone`, when sold out ends with no write. */
export function msUntilMidnight(timezone: string, now = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(now);
  const at = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const passed = at("hour") * 3600 + at("minute") * 60 + at("second");
  return (86_400 - passed) * 1000;
}
