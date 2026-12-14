// How getLocationMenu maps the view rows, without a database.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("../../auth", () => ({
  getOrgContext: async () => ({ ok: true, ctx: { user: { id: "u" }, org: { id: "o" } } }),
  ok: (data: unknown) => ({ ok: true, data }),
  fail: (code: string) => ({ ok: false, error: { code } }),
}));

const rows: Record<string, object[]> = {};
const selected: Record<string, string> = {};
vi.mock("../../supabase/server", () => ({
  createClient: async () => ({
    from: (view: string) => {
      const query = {
        select: (columns: string) => {
          selected[view] = columns;
          return query;
        },
        eq: () => query,
        limit: async () => ({ data: rows[view], error: null }),
      };
      return query;
    },
  }),
}));

import { getLocationMenu } from "./read";

const orgId = "00000000-0000-4000-8000-000000000001";
const locationId = "00000000-0000-4000-8000-000000000002";

describe("getLocationMenu", () => {
  beforeEach(() => {
    rows.location_menu_items = [
      { item_id: "hidden-draft", is_available: false, is_hidden: true },
      { item_id: "draft", is_available: false, is_hidden: false },
    ];
    rows.location_menu_variants = [
      { item_id: "draft", variant_id: "v", is_available: false, is_hidden: true },
    ];
  });

  it("reports hidden here apart from availability, for items and variants", async () => {
    const result = await getLocationMenu({ orgId, locationId });
    expect(result).toMatchObject({
      ok: true,
      data: {
        items: [
          { itemId: "hidden-draft", isAvailable: false, isHidden: true },
          { itemId: "draft", isAvailable: false, isHidden: false },
        ],
        variants: [{ variantId: "v", isHidden: true }],
      },
    });
    expect(selected.location_menu_items).toContain("is_hidden");
    expect(selected.location_menu_variants).toContain("is_hidden");
  });
});
