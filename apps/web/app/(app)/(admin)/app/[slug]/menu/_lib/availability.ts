import type { LocationMenu, MenuItem } from "@/lib/actions/menu/read";

/** One item, or one of its variants, as a location sees it. */
export type Row = {
  variantId?: string;
  name: string;
  /** What the location charges. */
  price: number;
  /** The shared menu's price. */
  menuPrice: number;
  priceOverridden: boolean;
  /** Hidden by this location's own override; says nothing about draft or category state. */
  hidden: boolean;
  soldOut: boolean;
};

export type ItemState = Row & { variants: Row[] };

/** The shared menu joined with a location's view. A variant's `hidden` does not follow its item's. */
export function itemState(item: MenuItem, location: LocationMenu): ItemState {
  const here = location.items.find((r) => r.itemId === item.id);
  return {
    name: item.name,
    price: here?.price ?? item.price,
    menuPrice: item.price,
    priceOverridden: here?.priceOverridden ?? false,
    hidden: here?.isHidden ?? false,
    soldOut: here?.isSoldOut ?? false,
    variants: item.variants.map((v) => {
      const row = location.variants.find((r) => r.variantId === v.id);
      return {
        variantId: v.id,
        name: v.name,
        price: row?.price ?? v.price,
        menuPrice: v.price,
        priceOverridden: row?.priceOverridden ?? false,
        hidden: row?.isHidden ?? false,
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
