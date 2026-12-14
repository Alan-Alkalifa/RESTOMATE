import type { MenuCategory, MenuItem } from "@/lib/actions/menu/read";

export type StatusFilter = "all" | "published" | "draft" | "archived";

/** Above this many items the categories start folded, all but the first. */
export const LONG_MENU = 60;

/** `rows` in the order of `ids`. Rows the list doesn't name keep their place after the named ones. */
export function inOrder<T extends { id: string }>(
  rows: T[],
  ids: readonly string[] | undefined,
): T[] {
  if (!ids) return rows;
  const at = new Map(ids.map((id, index) => [id, index]));
  return [...rows].sort((a, b) => (at.get(a.id) ?? ids.length) - (at.get(b.id) ?? ids.length));
}

export type MenuGroupRows = { category: MenuCategory; items: MenuItem[]; total: number };

/**
 * The list on screen: each category with the items that pass the search and the status filter.
 * `tagLabel` lets a tag be found by the word on screen as well as by its code. While searching or
 * filtering, categories with nothing to show are left out.
 */
export function groupMenu(
  categories: MenuCategory[],
  items: MenuItem[],
  query: string,
  status: StatusFilter,
  tagLabel: (tag: string) => string,
): MenuGroupRows[] {
  const needle = query.trim().toLocaleLowerCase();
  const has = (text: string) => text.toLocaleLowerCase().includes(needle);
  const byCategory = new Map<string, MenuItem[]>();
  const totals = new Map<string, number>();
  for (const item of items) {
    if ((item.archivedAt !== null) !== (status === "archived")) continue;
    totals.set(item.categoryId, (totals.get(item.categoryId) ?? 0) + 1);
    if (status === "published" && !item.isPublished) continue;
    if (status === "draft" && item.isPublished) continue;
    if (
      needle &&
      !has(item.name) &&
      !item.dietaryTags.some((tag) => has(tag) || has(tagLabel(tag)))
    )
      continue;
    const list = byCategory.get(item.categoryId);
    if (list) list.push(item);
    else byCategory.set(item.categoryId, [item]);
  }
  const narrowed = needle !== "" || status !== "all";
  return categories
    .map((category) => ({
      category,
      items: byCategory.get(category.id) ?? [],
      total: totals.get(category.id) ?? 0,
    }))
    .filter((group) => !narrowed || group.items.length > 0);
}

/** The lowest and highest price an item sells at: its variants replace its own price. */
export function priceRange(item: Pick<MenuItem, "price" | "variants">): [number, number] {
  const prices = item.variants.length ? item.variants.map((v) => v.price) : [item.price];
  return [Math.min(...prices), Math.max(...prices)];
}
