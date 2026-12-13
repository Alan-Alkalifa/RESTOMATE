import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const updated: string[] = [];
vi.mock("next/cache", () => ({
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
  updateTag: (tag: string) => updated.push(tag),
}));

const ORG = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const LOC = "1a000000-0000-4000-8000-000000000001";
const ITEM = "11000000-0000-4000-8000-000000000001";
const CAT = "c1000000-0000-4000-8000-000000000001";
const GROUP = "90000000-0000-4000-8000-000000000001";
const VAR = "a1000000-0000-4000-8000-000000000001";

type Result = { data: unknown; error: { code?: string; message?: string } | null };
const world = {
  permissions: new Set<string>(["menu.manage"]),
  access: "ok" as "ok" | "unauthenticated" | "no_membership",
  ops: [] as { table?: string; op: string; args: unknown[] }[],
  /** The answer for a table's query (or for an rpc by name). */
  answers: {} as Record<string, Result>,
};

vi.mock("../../auth", async (original) => ({
  ...(await original<typeof import("../../auth")>()),
  getOrgContext: async () =>
    world.access === "ok"
      ? {
          ok: true,
          ctx: {
            user: { id: "u1" },
            org: { id: ORG, slug: "x", name: "X" },
            member: { id: "m1", roleId: "r1", roleKey: "owner", roleName: "Owner" },
            permissions: world.permissions,
            package: null,
          },
        }
      : { ok: false, reason: world.access },
}));

/** A query builder that records every call and resolves with `world.answers[table]`. */
function builder(table: string) {
  const record = (op: string, args: unknown[]) => world.ops.push({ table, op, args });
  const answer = (): Result => world.answers[table] ?? { data: [{ id: ITEM }], error: null };
  const chain: Record<string, unknown> = {};
  for (const op of ["insert", "update", "delete", "select", "eq", "is"]) {
    chain[op] = (...args: unknown[]) => {
      record(op, args);
      return chain;
    };
  }
  chain.single = () => {
    record("single", []);
    const a = answer();
    return Promise.resolve({ data: Array.isArray(a.data) ? a.data[0] : a.data, error: a.error });
  };
  chain.then = (resolve: (r: Result) => unknown) => resolve(answer());
  return chain;
}
vi.mock("../../supabase/server", () => ({
  createClient: async () => ({
    from: builder,
    rpc: async (fn: string, args: unknown) => {
      world.ops.push({ op: `rpc:${fn}`, args: [args] });
      return world.answers[fn] ?? { data: null, error: null };
    },
  }),
}));

import {
  deleteCategory,
  deleteModifierGroup,
  reorderMenu,
  saveCategory,
  saveMenuItem,
  saveModifierGroup,
  setMenuItemArchived,
  setMenuItemPublished,
  setMenuOverride,
  setMenuSoldOut,
} from "./actions";

beforeEach(() => {
  updated.length = 0;
  Object.assign(world, {
    permissions: new Set(["menu.manage"]),
    access: "ok",
    ops: [],
    answers: {},
  });
});

const item = {
  orgId: ORG,
  categoryId: CAT,
  name: " Nasi Goreng ",
  price: 25000,
  variants: [{ name: "Regular", price: 25000, isDefault: true }],
  groupIds: [GROUP],
};

/** Every action: a valid input, what it writes, and the tag it refreshes. */
const cases: {
  name: string;
  run: (input: unknown) => Promise<{ ok: boolean; error?: { code: string } }>;
  valid: Record<string, unknown>;
  invalid: Record<string, unknown>;
  answers: Record<string, Result>;
  wrote: string;
  tag: string;
}[] = [
  {
    name: "saveCategory",
    run: saveCategory,
    valid: { orgId: ORG, name: "Mains" },
    invalid: { orgId: ORG, name: "   " },
    answers: { menu_categories: { data: [{ id: CAT }], error: null } },
    wrote: "insert",
    tag: `org:${ORG}:menu`,
  },
  {
    name: "deleteCategory",
    run: deleteCategory,
    valid: { orgId: ORG, id: CAT },
    invalid: { orgId: ORG, id: "nope" },
    answers: { menu_categories: { data: [{ id: CAT }], error: null } },
    wrote: "delete",
    tag: `org:${ORG}:menu`,
  },
  {
    name: "saveMenuItem",
    run: saveMenuItem,
    valid: item,
    invalid: { ...item, price: -1 },
    answers: { save_menu_item: { data: ITEM, error: null } },
    wrote: "rpc:save_menu_item",
    tag: `org:${ORG}:menu`,
  },
  {
    name: "setMenuItemPublished",
    run: setMenuItemPublished,
    valid: { orgId: ORG, id: ITEM, published: true },
    invalid: { orgId: ORG, id: "nope", published: true },
    answers: { menu_items: { data: [{ id: ITEM }], error: null } },
    wrote: "update",
    tag: `org:${ORG}:menu`,
  },
  {
    name: "setMenuItemArchived",
    run: setMenuItemArchived,
    valid: { orgId: ORG, id: ITEM, archived: true },
    invalid: { orgId: "nope", id: ITEM },
    answers: { menu_items: { data: [{ id: ITEM }], error: null } },
    wrote: "update",
    tag: `org:${ORG}:menu`,
  },
  {
    name: "saveModifierGroup",
    run: saveModifierGroup,
    valid: {
      orgId: ORG,
      name: "Spice",
      minSelect: 1,
      maxSelect: 1,
      modifiers: [{ name: "Mild", priceDelta: 0 }],
    },
    invalid: { orgId: ORG, name: "Spice", minSelect: 3, maxSelect: 2 },
    answers: { save_modifier_group: { data: GROUP, error: null } },
    wrote: "rpc:save_modifier_group",
    tag: `org:${ORG}:menu`,
  },
  {
    name: "deleteModifierGroup",
    run: deleteModifierGroup,
    valid: { orgId: ORG, id: GROUP },
    invalid: { orgId: ORG },
    answers: {},
    wrote: "rpc:delete_modifier_group",
    tag: `org:${ORG}:menu`,
  },
  {
    name: "reorderMenu",
    run: reorderMenu,
    valid: { orgId: ORG, kind: "categories", ids: [CAT] },
    invalid: { orgId: ORG, kind: "variants", ids: [VAR] }, // variants need a parent
    answers: {},
    wrote: "rpc:reorder_menu",
    tag: `org:${ORG}:menu`,
  },
  {
    name: "setMenuOverride",
    run: setMenuOverride,
    valid: { orgId: ORG, locationId: LOC, itemId: ITEM, priceOverride: 27500 },
    invalid: { orgId: ORG, locationId: LOC, itemId: ITEM, priceOverride: -1 },
    answers: {},
    wrote: "rpc:set_menu_override",
    tag: `location:${LOC}:menu-overrides`,
  },
  {
    name: "setMenuSoldOut",
    run: setMenuSoldOut,
    valid: { orgId: ORG, locationId: LOC, itemId: ITEM },
    invalid: { orgId: ORG, locationId: "nope", itemId: ITEM },
    answers: {},
    wrote: "rpc:set_menu_sold_out",
    tag: `location:${LOC}:menu-overrides`,
  },
];

describe.each(cases)("$name", (c) => {
  it("succeeds, writes once, and refreshes its cache tag", async () => {
    world.answers = c.answers;
    const result = await c.run(c.valid);
    expect(result.ok).toBe(true);
    expect(world.ops.some((o) => o.op === c.wrote)).toBe(true);
    expect(updated).toEqual([c.tag]);
  });

  it("refuses bad input with validation, before any database call, and refreshes nothing", async () => {
    const result = await c.run(c.invalid);
    expect(result).toMatchObject({ ok: false, error: { code: "validation" } });
    expect(world.ops).toEqual([]);
    expect(updated).toEqual([]);
  });

  it("is forbidden without the permission, and touches nothing", async () => {
    world.permissions = new Set(["orders.view"]);
    const result = await c.run(c.valid);
    expect(result).toMatchObject({ ok: false, error: { code: "forbidden" } });
    expect(world.ops).toEqual([]);
    expect(updated).toEqual([]);
  });

  it("returns the access error for a non-member or a signed-out caller", async () => {
    world.access = "no_membership";
    expect(await c.run(c.valid)).toMatchObject({ ok: false, error: { code: "no_membership" } });
    world.access = "unauthenticated";
    expect(await c.run(c.valid)).toMatchObject({ ok: false, error: { code: "unauthenticated" } });
    expect(world.ops).toEqual([]);
  });
});

describe("what the actions send", () => {
  it("saveMenuItem passes the verified org, trimmed values and the lists in one call", async () => {
    world.answers = { save_menu_item: { data: ITEM, error: null } };
    const result = await saveMenuItem({ ...item, orgId: ORG, dietaryTags: ["halal"], taxBps: "" });
    expect(result).toEqual({ ok: true, data: { id: ITEM } });
    expect(world.ops).toEqual([
      {
        op: "rpc:save_menu_item",
        args: [
          {
            p_org_id: ORG,
            p_item_id: null,
            p_category_id: CAT,
            p_name: "Nasi Goreng",
            p_description: null,
            p_price: 25000,
            p_tax_bps: null,
            p_dietary_tags: ["halal"],
            p_is_published: false,
            p_variants: [{ id: null, name: "Regular", price: 25000, isDefault: true }],
            p_group_ids: [GROUP],
          },
        ],
      },
    ]);
  });

  it.each([
    [{ dietaryTags: ["kosher"] }, "dietaryTags"],
    [
      {
        variants: [
          { name: "a", price: 1, isDefault: true },
          { name: "b", price: 1, isDefault: true },
        ],
      },
      "variants",
    ],
    [{ groupIds: [GROUP, GROUP] }, "groupIds"],
    [{ taxBps: 10001 }, "taxBps"],
  ])("saveMenuItem refuses %j", async (patch, field) => {
    const result = await saveMenuItem({ ...item, ...patch });
    expect(result).toMatchObject({ ok: false, error: { code: "validation" } });
    expect(Object.keys((result as { error: { fieldErrors: object } }).error.fieldErrors)).toContain(
      field,
    );
    expect(world.ops).toEqual([]);
  });

  it("a failed save returns the database's refusal as a message key, and refreshes nothing", async () => {
    world.answers = {
      save_menu_item: { data: null, error: { code: "23514", message: "violates check" } },
    };
    expect(await saveMenuItem(item)).toEqual({
      ok: false,
      error: { code: "validation", fieldErrors: { form: ["menu.field.invalid"] } },
    });
    expect(updated).toEqual([]);
  });

  it("an edit of an item that is not there is not_found", async () => {
    world.answers = { menu_items: { data: [], error: null } };
    expect(await setMenuItemPublished({ orgId: ORG, id: ITEM, published: true })).toEqual({
      ok: false,
      error: { code: "not_found", fieldErrors: { form: ["menu.item.not_found"] } },
    });
    expect(updated).toEqual([]);
  });

  it("archiving unpublishes and stamps archived_at; restoring clears it", async () => {
    await setMenuItemArchived({ orgId: ORG, id: ITEM, archived: true });
    const archive = world.ops.find((o) => o.op === "update")?.args[0] as Record<string, unknown>;
    expect(archive.is_published).toBe(false);
    expect(typeof archive.archived_at).toBe("string");
    world.ops = [];
    await setMenuItemArchived({ orgId: ORG, id: ITEM, archived: false });
    expect(world.ops.find((o) => o.op === "update")?.args[0]).toEqual({ archived_at: null });
  });

  it("never deletes an item: there is no item delete action, and archiving only updates", async () => {
    await setMenuItemArchived({ orgId: ORG, id: ITEM, archived: true });
    expect(world.ops.some((o) => o.table === "menu_items" && o.op === "delete")).toBe(false);
  });

  it("deleting a category or group that is still in use is a conflict", async () => {
    world.answers = {
      menu_categories: { data: null, error: { code: "23503", message: "fk" } },
      delete_modifier_group: { data: null, error: { code: "23503", message: "fk" } },
    };
    const conflict = {
      ok: false,
      error: { code: "conflict", fieldErrors: { form: ["menu.in_use"] } },
    };
    expect(await deleteCategory({ orgId: ORG, id: CAT })).toEqual(conflict);
    expect(await deleteModifierGroup({ orgId: ORG, id: GROUP })).toEqual(conflict);
    expect(updated).toEqual([]);
  });
});

describe("sold out and overrides map the database's refusals to message keys", () => {
  it.each([
    ["FORBIDDEN", "42501", "forbidden", undefined],
    ["LOCATION_NOT_FOUND", "P0001", "not_found", { form: ["menu.location.not_found"] }],
    ["VARIANT_NOT_FOUND", "P0001", "not_found", { form: ["menu.variant.not_found"] }],
    ["PRICE_INVALID", "P0001", "validation", { priceOverride: ["menu.price.invalid"] }],
  ])("%s", async (message, code, action, fieldErrors) => {
    world.answers = { set_menu_override: { data: null, error: { code, message } } };
    const result = await setMenuOverride({
      orgId: ORG,
      locationId: LOC,
      itemId: ITEM,
      priceOverride: 1,
    });
    expect(result).toEqual({
      ok: false,
      error: { code: action, ...(fieldErrors && { fieldErrors }) },
    });
    expect(updated).toEqual([]);
  });

  it("a cashier (pos.use only) can mark sold out but not change a price", async () => {
    world.permissions = new Set(["pos.use"]);
    expect(
      await setMenuSoldOut({ orgId: ORG, locationId: LOC, itemId: ITEM, soldOut: true }),
    ).toEqual({ ok: true, data: undefined });
    expect(updated).toEqual([`location:${LOC}:menu-overrides`]);
    expect(
      await setMenuOverride({ orgId: ORG, locationId: LOC, itemId: ITEM, priceOverride: 1 }),
    ).toMatchObject({ ok: false, error: { code: "forbidden" } });
  });
});
