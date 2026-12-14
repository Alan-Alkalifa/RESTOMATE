import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const tags = vi.hoisted(() => [] as string[]);
vi.mock("next/cache", () => ({
  cacheLife: vi.fn(),
  cacheTag: (...t: string[]) => tags.push(...t),
  updateTag: vi.fn(),
}));

import { PERMISSION_KEYS } from "../../auth/keys";
import type { OrgContext } from "../../auth/org";
import { setupProgressTag } from "./setup-progress-keys";

const ORG = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const USER = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

type Count = { count: number | null; error: unknown };
const world = {} as {
  user: "signed-in" | "signed-out" | "outage";
  permissions: readonly string[];
  menu: Count;
  tables: Count;
  members: Count;
  invitations: Count;
  queries: { table: string; filters: unknown[][] }[];
};

class Redirect extends Error {}
vi.mock("../../auth/user", async (original) => {
  const real = await original<typeof import("../../auth/user")>();
  return {
    ...real,
    requireUser: async () => {
      if (world.user === "signed-out") throw new Redirect();
      if (world.user === "outage") throw new real.AuthUnavailableError();
      return { id: USER };
    },
  };
});
vi.mock("../../auth/org", async (original) => ({
  ...(await original<typeof import("../../auth/org")>()),
  // The caller belongs to ORG only.
  getOrgContext: async ({ orgId }: { orgId: string }) =>
    orgId === ORG
      ? {
          ok: true,
          ctx: {
            org: { id: ORG },
            permissions: new Set(world.permissions),
          } as unknown as OrgContext,
        }
      : { ok: false, reason: "no_membership" },
}));

const client = () => ({
  from: (table: string) => {
    const filters: unknown[][] = [];
    world.queries.push({ table, filters });
    const query = {
      then: (resolve: (v: Count) => unknown) =>
        resolve(
          {
            menu_items: world.menu,
            tables: world.tables,
            organization_members: world.members,
            staff_invitations: world.invitations,
          }[table]!,
        ),
    } as Record<string, unknown>;
    for (const name of ["select", "eq", "is", "gt"])
      query[name] = (...args: unknown[]) => (filters.push([name, ...args]), query);
    return query;
  },
});
vi.mock("../../supabase/server", () => ({ createClient: async () => client() }));
vi.mock("../../supabase/admin", () => ({ createAdminClient: () => client() }));

import { getSetupProgress } from "./setup-progress";

const items = ({ menu = false, tables = false, invited = false } = {}) => [
  { key: "menu", done: menu, available: true },
  { key: "tables", done: tables, available: true },
  { key: "qr_codes", done: tables, available: true },
  { key: "invite_staff", done: invited, available: true },
  { key: "test_order", done: false, available: false },
];

beforeEach(() => {
  tags.length = 0;
  Object.assign(world, {
    user: "signed-in",
    permissions: PERMISSION_KEYS,
    menu: { count: 0, error: null },
    tables: { count: 0, error: null },
    members: { count: 1, error: null },
    invitations: { count: 0, error: null },
    queries: [],
  });
});

describe("getSetupProgress", () => {
  it("a new restaurant has nothing done; only orders are unavailable", async () => {
    expect(await getSetupProgress(ORG)).toEqual({
      ok: true,
      data: { items: items(), complete: false },
    });
  });

  it("a published menu item marks the menu done, and nothing else", async () => {
    world.menu = { count: 1, error: null };
    expect(await getSetupProgress(ORG)).toMatchObject({
      data: { items: items({ menu: true }), complete: false },
    });
  });

  it("an active table marks tables and QR codes done", async () => {
    world.tables = { count: 3, error: null };
    expect(await getSetupProgress(ORG)).toMatchObject({
      data: { items: items({ tables: true }), complete: false },
    });
  });

  it("is complete when every available item is done", async () => {
    world.menu = { count: 1, error: null };
    world.tables = { count: 1, error: null };
    world.invitations = { count: 1, error: null };
    expect(await getSetupProgress(ORG)).toEqual({
      ok: true,
      data: { items: items({ menu: true, tables: true, invited: true }), complete: true },
    });
  });

  it("an open invitation marks invite staff done on the next read", async () => {
    await getSetupProgress(ORG);
    world.invitations = { count: 1, error: null };
    expect(await getSetupProgress(ORG)).toMatchObject({
      data: { items: items({ invited: true }), complete: false },
    });
  });

  it("so does a second member", async () => {
    world.members = { count: 2, error: null };
    expect(await getSetupProgress(ORG)).toMatchObject({
      data: { items: items({ invited: true }) },
    });
  });

  it("counts this org's sellable items, active tables, members and open invitations only", async () => {
    await getSetupProgress(ORG);
    const byTable = Object.fromEntries(world.queries.map((q) => [q.table, q.filters]));
    expect(byTable.menu_items).toEqual([
      ["select", "id, menu_categories!inner(is_active)", { count: "exact", head: true }],
      ["eq", "org_id", ORG],
      ["eq", "is_published", true],
      ["is", "archived_at", null],
      ["eq", "menu_categories.is_active", true],
    ]);
    expect(byTable.tables).toEqual([
      ["select", "id", { count: "exact", head: true }],
      ["eq", "org_id", ORG],
      ["eq", "is_active", true],
    ]);
    expect(byTable.organization_members).toContainEqual(["eq", "org_id", ORG]);
    expect(byTable.staff_invitations).toEqual([
      ["select", "id", { count: "exact", head: true }],
      ["eq", "org_id", ORG],
      ["is", "accepted_at", null],
      ["is", "revoked_at", null],
      ["gt", "expires_at", expect.stringMatching(/^\d{4}-.*Z$/)],
    ]);
  });

  it("is a private cache entry tagged by org ID", async () => {
    await getSetupProgress(ORG);
    expect(tags).toEqual([setupProgressTag(ORG)]);
    expect(setupProgressTag(ORG)).toBe(`org:${ORG}:setup-progress`);
    const source = readFileSync(new URL("./setup-progress.ts", import.meta.url), "utf8");
    expect(source).toMatch(/\{\n {2}"use cache: private";/);
  });

  it.each([
    ["a member of another org", () => {}, OTHER, "no_membership"],
    [
      "a member without staff.manage",
      () => (world.permissions = PERMISSION_KEYS.filter((p) => p !== "staff.manage")),
      ORG,
      "forbidden",
    ],
    ["a bad id", () => {}, "x", "validation"],
    ["an auth outage", () => (world.user = "outage"), ORG, "unavailable"],
  ])("refuses %s without reading anything", async (_n, arrange, orgId, code) => {
    arrange();
    expect(await getSetupProgress(orgId)).toMatchObject({ ok: false, error: { code } });
    expect(world.queries).toEqual([]);
  });

  it("lets the login redirect through", async () => {
    world.user = "signed-out";
    await expect(getSetupProgress(ORG)).rejects.toBeInstanceOf(Redirect);
  });

  it.each([
    ["the menu fails", () => (world.menu = { count: null, error: { code: "X" } })],
    ["tables fail", () => (world.tables = { count: null, error: { code: "X" } })],
    ["members fail", () => (world.members = { count: null, error: { code: "X" } })],
    ["invitations fail", () => (world.invitations = { count: null, error: { code: "X" } })],
    ["no count comes back", () => (world.invitations = { count: null, error: null })],
  ])("is unavailable, never 'not done', when %s", async (_n, arrange) => {
    arrange();
    expect(await getSetupProgress(ORG)).toEqual({ ok: false, error: { code: "unavailable" } });
  });
});
