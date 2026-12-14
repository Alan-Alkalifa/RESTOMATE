import { describe, expect, it } from "vitest";
import type { LocationMenu, MenuItem } from "@/lib/actions/menu/read";
import { itemState, msUntilMidnight } from "./availability";

const item = {
  id: "i",
  name: "Rice",
  price: 25000,
  isPublished: true,
  variants: [{ id: "v", name: "Large", price: 30000 }],
} as MenuItem;
const location: LocationMenu = {
  items: [
    {
      itemId: "i",
      categoryId: "c",
      price: 27000,
      priceOverridden: true,
      isAvailable: false,
      isHidden: true,
      isSoldOut: true,
    },
  ],
  variants: [],
};

describe("itemState", () => {
  it("takes price and state from the location and keeps the menu's price beside them", () => {
    expect(itemState(item, location)).toMatchObject({
      price: 27000,
      menuPrice: 25000,
      priceOverridden: true,
      hidden: true,
      soldOut: true,
    });
  });
  it("takes hidden from the override, not from availability", () => {
    const draft = { items: [{ ...location.items[0], isHidden: false }], variants: [] };
    expect(itemState(item, draft).hidden).toBe(false);
  });
  it("falls back to the menu when the location read has no row yet", () => {
    const state = itemState(item, { items: [], variants: [] });
    expect(state).toMatchObject({ price: 25000, hidden: false });
    expect(state.variants[0]).toMatchObject({ price: 30000, hidden: false, soldOut: false });
  });
});

describe("msUntilMidnight", () => {
  it("counts to midnight of the location, not of the browser", () => {
    const now = new Date("2026-12-13T16:59:30Z"); // 23:59:30 in Jakarta
    expect(msUntilMidnight("Asia/Jakarta", now)).toBe(30_000);
    expect(msUntilMidnight("UTC", now)).toBe((86_400 - 61_170) * 1000);
  });
});
