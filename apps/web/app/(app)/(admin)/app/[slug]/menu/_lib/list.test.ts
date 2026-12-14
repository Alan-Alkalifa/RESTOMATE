import { describe, expect, it } from "vitest";
import type { MenuCategory, MenuItem } from "@/lib/actions/menu/read";
import { groupMenu, inOrder, priceRange } from "./list";

const category = (id: string): MenuCategory => ({
  id,
  name: id,
  description: null,
  isActive: true,
  sortOrder: 0,
});
const item = (id: string, over: Partial<MenuItem> = {}): MenuItem => ({
  id,
  categoryId: "food",
  name: id,
  description: null,
  imagePath: null,
  price: 1000,
  taxBps: null,
  dietaryTags: [],
  isPublished: true,
  archivedAt: null,
  sortOrder: 0,
  variants: [],
  groupIds: [],
  ...over,
});
const categories = [category("food"), category("drinks")];
const items = [
  item("Nasi Goreng", { dietaryTags: ["spicy"] }),
  item("Mie Goreng", { isPublished: false }),
  item("Old Dish", { archivedAt: "2026-01-01T00:00:00Z" }),
  item("Es Teh", { categoryId: "drinks" }),
];
const label = (tag: string) => (tag === "spicy" ? "Pedas" : tag);
const names = (rows: ReturnType<typeof groupMenu>) =>
  rows.map((r) => [r.category.id, r.items.map((i) => i.name)]);

describe("groupMenu", () => {
  it("keeps every category, without archived items", () => {
    expect(names(groupMenu(categories, items, "", "all", label))).toEqual([
      ["food", ["Nasi Goreng", "Mie Goreng"]],
      ["drinks", ["Es Teh"]],
    ]);
  });
  it("finds by name, tag code or tag label and drops empty categories", () => {
    for (const query of ["nasi", " SPICY ", "pedas"]) {
      expect(names(groupMenu(categories, items, query, "all", label))).toEqual([
        ["food", ["Nasi Goreng"]],
      ]);
    }
  });
  it("filters drafts and archived items", () => {
    expect(names(groupMenu(categories, items, "", "draft", label))).toEqual([
      ["food", ["Mie Goreng"]],
    ]);
    expect(names(groupMenu(categories, items, "", "archived", label))).toEqual([
      ["food", ["Old Dish"]],
    ]);
  });
});

describe("inOrder", () => {
  it("applies the given order and leaves unnamed rows at the end", () => {
    const rows = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect(inOrder(rows, ["b", "a"]).map((r) => r.id)).toEqual(["b", "a", "c"]);
    expect(inOrder(rows, undefined)).toBe(rows);
  });
});

describe("priceRange", () => {
  it("uses the variants' prices when there are any", () => {
    const variant = (price: number) => ({
      id: "v",
      name: "v",
      price,
      isDefault: false,
      sortOrder: 0,
    });
    expect(priceRange({ price: 1, variants: [] })).toEqual([1, 1]);
    expect(priceRange({ price: 1, variants: [variant(30), variant(20)] })).toEqual([20, 30]);
  });
});
