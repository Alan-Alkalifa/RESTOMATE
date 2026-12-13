import { describe, expect, it } from "vitest";
import type { LocationMenu, MenuCategory, MenuItem } from "@/lib/actions/menu/read";
import { itemState, msUntilMidnight } from "./availability";

const category = { id: "c", name: "Food", isActive: true } as MenuCategory;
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
      isSoldOut: true,
    },
  ],
  variants: [],
};

describe("itemState", () => {
  it("takes price and state from the location and keeps the menu's price beside them", () => {
    expect(itemState(item, category, location)).toMatchObject({
      price: 27000,
      menuPrice: 25000,
      priceOverridden: true,
      hidden: true,
      soldOut: true,
    });
  });
  it("does not claim to know if a draft or an inactive category's item is hidden", () => {
    expect(itemState({ ...item, isPublished: false }, category, location).hidden).toBeNull();
    expect(itemState(item, { ...category, isActive: false }, location).hidden).toBeNull();
  });
  it("falls back to the menu when the location read has no row yet", () => {
    const state = itemState(item, category, { items: [], variants: [] });
    expect(state).toMatchObject({ price: 25000, hidden: null });
    expect(state.variants[0]).toMatchObject({ price: 30000, hidden: null, soldOut: false });
  });
});

describe("msUntilMidnight", () => {
  it("counts to midnight of the location, not of the browser", () => {
    const now = new Date("2026-12-13T16:59:30Z"); // 23:59:30 in Jakarta
    expect(msUntilMidnight("Asia/Jakarta", now)).toBe(30_000);
    expect(msUntilMidnight("UTC", now)).toBe((86_400 - 61_170) * 1000);
  });
});
