import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const tags: string[] = [];
vi.mock("next/cache", () => ({
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
  updateTag: (tag: string) => tags.push(tag),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

const ADMIN = "11111111-1111-4111-8111-111111111111";
const TENANT_USER = "22222222-2222-4222-8222-222222222222";
const PACKAGE = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const world = {
  user: null as null | { id: string },
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  answer: { data: PACKAGE as unknown, error: null as null | { code?: string; message?: string } },
};

vi.mock("../../../auth/user", async (original) => ({
  ...(await original<typeof import("../../../auth/user")>()),
  getCurrentUser: async () => world.user,
}));
vi.mock("../../../supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      world.rpc.push({ fn, args });
      return world.answer;
    },
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      const query = {
        select: () => query,
        eq: (column: string, value: unknown) => {
          filters[column] = value;
          return query;
        },
        order: () => query,
        maybeSingle: async () => ({
          data: filters.user_id === ADMIN ? { user_id: ADMIN } : null,
          error: null,
        }),
        then: (resolve: (v: unknown) => unknown) =>
          Promise.resolve({ data: table === "packages" ? [row] : [], error: null }).then(resolve),
      };
      return query;
    },
  }),
}));

import { FEATURE_KEYS } from "../../../auth/keys";
import * as actions from "./actions";
import { PUBLIC_PACKAGES_TAG } from "./tags";

const features = Object.fromEntries(FEATURE_KEYS.map((k) => [k, k === "reservations"]));
const row = {
  id: PACKAGE,
  key: "growth",
  name: "Growth",
  description: null,
  currency: "IDR",
  price_monthly: 100000,
  price_yearly: 1000000,
  trial_days: 14,
  max_locations: 3,
  max_staff: null,
  max_tables: 100,
  ...Object.fromEntries(FEATURE_KEYS.map((k) => [`feature_${k}`, k === "reservations"])),
  is_active: true,
  is_public: true,
  is_default: false,
  sort_order: 2,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};
const fields = {
  name: " Growth ",
  description: "  ",
  currency: "IDR",
  priceMonthly: 100000,
  priceYearly: 1000000,
  trialDays: 14,
  maxLocations: 3,
  maxStaff: null,
  maxTables: 100,
  features,
  isPublic: true,
  sortOrder: 2,
};
const calls = {
  listPackages: () => actions.listPackages(),
  createPackage: () => actions.createPackage({ key: "growth", ...fields }),
  updatePackage: () => actions.updatePackage({ packageId: PACKAGE, ...fields }),
  archivePackage: () => actions.archivePackage({ packageId: PACKAGE }),
  setDefaultPackage: () => actions.setDefaultPackage({ packageId: PACKAGE }),
};

beforeEach(() => {
  tags.length = 0;
  Object.assign(world, { user: { id: ADMIN }, rpc: [], answer: { data: PACKAGE, error: null } });
});

describe("package actions", () => {
  it("tests every export", () => {
    expect(Object.keys(actions).sort()).toEqual(Object.keys(calls).sort());
  });

  it.each(Object.entries(calls))("%s refuses anonymous and tenant callers", async (_n, call) => {
    world.user = null;
    expect(await call()).toEqual({ ok: false, error: { code: "unauthenticated" } });
    world.user = { id: TENANT_USER };
    expect(await call()).toEqual({ ok: false, error: { code: "not_platform_admin" } });
    expect(world.rpc).toEqual([]);
    expect(tags).toEqual([]);
  });

  it("lists packages in the schema's shape", async () => {
    const result = await actions.listPackages();
    expect(result).toMatchObject({
      ok: true,
      data: {
        packages: [{ id: PACKAGE, priceMonthly: 100000, maxStaff: null, features, isActive: true }],
      },
    });
  });

  it("creates with column values, as the verified admin, and refreshes pricing", async () => {
    const input = { key: "growth", ...fields, actorId: TENANT_USER, isDefault: true };
    expect(await actions.createPackage(input)).toEqual({ ok: true, data: { packageId: PACKAGE } });
    expect(world.rpc[0]).toEqual({
      fn: "admin_save_package",
      args: {
        p_actor_id: ADMIN,
        p_package_id: null,
        p_values: expect.objectContaining({
          key: "growth",
          name: "Growth",
          description: null,
          max_staff: null,
          feature_reservations: true,
          feature_loyalty: false,
        }),
      },
    });
    expect(world.rpc[0]?.args.p_values).not.toHaveProperty("is_default");
    expect(tags).toEqual([PUBLIC_PACKAGES_TAG]);
  });

  it.each(["updatePackage", "archivePackage", "setDefaultPackage"] as const)(
    "%s refreshes pricing",
    async (name) => {
      expect(await calls[name]()).toMatchObject({ ok: true });
      expect(tags).toEqual([PUBLIC_PACKAGES_TAG]);
    },
  );

  it("never sends a key on edit", async () => {
    await actions.updatePackage({ packageId: PACKAGE, key: "renamed", ...fields });
    expect(world.rpc[0]?.args.p_values).not.toHaveProperty("key");
  });

  it.each([
    ["key", "Bad Key", "platform.key.invalid"],
    ["name", "", "platform.name.invalid"],
    ["priceMonthly", -1, "platform.price.invalid"],
    ["priceYearly", 1.5, "platform.price.invalid"],
    ["trialDays", 366, "platform.trial_days.invalid"],
    ["maxTables", -1, "platform.limit.invalid"],
    ["currency", "idr", "platform.currency.invalid"],
    ["features", { reservations: true }, "platform.features.invalid"],
  ])("refuses %s = %j", async (field, value, key) => {
    const result = await actions.createPackage({ key: "growth", ...fields, [field]: value });
    expect(result).toMatchObject({
      error: { code: "validation", fieldErrors: { [field]: [key] } },
    });
    expect(world.rpc).toEqual([]);
  });

  it.each([
    [{ code: "23505", message: "duplicate key" }, "conflict"],
    [{ code: "P0001", message: "PACKAGE_IS_DEFAULT" }, "conflict"],
    [{ code: "P0001", message: "PACKAGE_ARCHIVED" }, "conflict"],
    [{ code: "P0001", message: "PACKAGE_NOT_FOUND" }, "not_found"],
    [{ message: "fetch failed" }, "unavailable"],
  ])("maps %j to %s without refreshing", async (error, code) => {
    world.answer = { data: null, error };
    expect(await calls.archivePackage()).toMatchObject({ ok: false, error: { code } });
    expect(tags).toEqual([]);
  });
});
