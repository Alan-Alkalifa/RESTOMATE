import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Vitest does not run `'use cache'`, so `cached` below stands in for it with the two rules that
 * matter here: an answer is kept under the tags the function gave it until `updateTag` names one,
 * and an answer with the "seconds" lifetime is not kept.
 */
const world = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  error: null as unknown,
  throws: false,
  noEnv: false,
  calls: [] as string[],
  tags: [] as string[],
  life: "",
  entry: undefined as { value: unknown; tags: string[] } | undefined,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  cacheTag: (...tags: string[]) => world.tags.push(...tags),
  cacheLife: (profile: string) => (world.life = profile),
  updateTag: (tag: string) => {
    if (world.entry?.tags.includes(tag)) world.entry = undefined;
  },
}));
vi.mock("../../env", () => ({
  getSupabaseEnv: () => {
    if (world.noEnv) throw new Error("no env");
    return { url: "http://localhost", publishableKey: "key" };
  },
}));
vi.mock("../../supabase/stateless", () => ({
  createStatelessAuthClient: () => {
    if (world.throws) throw new Error("no env");
    return {
      rpc: async (fn: string) => {
        world.calls.push(fn);
        return { data: world.error ? null : structuredClone(world.rows), error: world.error };
      },
    };
  },
}));

import { updateTag } from "next/cache";
import { getPublicPackages } from "./packages";
import { PUBLIC_PACKAGES_TAG } from "./types";

async function cached() {
  if (world.entry) return world.entry.value as Awaited<ReturnType<typeof getPublicPackages>>;
  world.tags = [];
  world.life = "";
  const value = await getPublicPackages();
  if (world.life !== "seconds") world.entry = { value, tags: world.tags };
  return value;
}

const row = (over: Record<string, unknown> = {}) => ({
  key: "starter",
  name: "Starter",
  description: null,
  currency: "IDR",
  price_monthly: 100000,
  price_yearly: 1000000,
  trial_days: 14,
  max_locations: 1,
  max_staff: null,
  max_tables: 20,
  feature_online_payments: true,
  feature_reservations: false,
  feature_customers: false,
  feature_custom_roles: false,
  feature_staff_schedules: false,
  feature_advanced_reports: false,
  feature_csv_export: false,
  feature_theme_customization: false,
  feature_custom_domain: false,
  feature_loyalty: true,
  ...over,
});

beforeEach(() => {
  Object.assign(world, {
    rows: [row()],
    error: null,
    throws: false,
    noEnv: false,
    calls: [],
    tags: [],
    life: "",
    entry: undefined,
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("getPublicPackages", () => {
  it("reads the public function and maps its columns", async () => {
    expect(await getPublicPackages()).toEqual([
      {
        key: "starter",
        name: "Starter",
        description: null,
        currency: "IDR",
        priceMonthly: 100000,
        priceYearly: 1000000,
        trialDays: 14,
        limits: { locations: 1, staff: null, tables: 20 },
        features: {
          onlinePayments: true,
          reservations: false,
          customers: false,
          customRoles: false,
          staffSchedules: false,
          advancedReports: false,
          csvExport: false,
          themeCustomization: false,
          customDomain: false,
          loyalty: true,
        },
      },
    ]);
    expect(world.calls).toEqual(["get_public_packages"]);
  });

  it("keeps the database's order and passes on no extra column", async () => {
    world.rows = [row({ key: "b", id: "secret-id", is_default: true }), row({ key: "a" })];
    const result = await getPublicPackages();
    expect(result?.map((p) => p.key)).toEqual(["b", "a"]);
    expect(JSON.stringify(result)).not.toMatch(/secret-id|is_default|isDefault/);
  });

  it("is a shared cache entry tagged packages:public", async () => {
    await getPublicPackages();
    expect(PUBLIC_PACKAGES_TAG).toBe("packages:public");
    expect(world.tags).toEqual(["packages:public"]);
    expect(world.life).toBe("hours");
    const source = readFileSync(new URL("./packages.ts", import.meta.url), "utf8");
    expect(source).toMatch(/\{\n {2}"use cache";\n {2}cacheTag\(PUBLIC_PACKAGES_TAG\);/);
  });

  it("shows an edit on the next read after updateTag('packages:public')", async () => {
    expect((await cached())?.[0]?.priceMonthly).toBe(100000);
    world.rows = [row({ price_monthly: 150000 })];
    updateTag("something:else");
    expect((await cached())?.[0]?.priceMonthly).toBe(100000);
    updateTag("packages:public");
    expect((await cached())?.[0]?.priceMonthly).toBe(150000);
    expect(world.calls).toHaveLength(2);
  });

  it("answers [] when no package is public", async () => {
    world.rows = [];
    expect(await getPublicPackages()).toEqual([]);
    expect(world.life).toBe("hours");
  });

  it.each([
    ["the database refuses", () => (world.error = { code: "XX000", message: "detail" })],
    ["the client can't be built", () => (world.throws = true)],
  ])("answers null and keeps nothing when %s", async (_name, fail) => {
    fail();
    expect(await cached()).toBeNull();
    expect(world.life).toBe("seconds");
    expect(console.error).toHaveBeenCalledWith("[public] packages_unavailable");

    world.error = null;
    world.throws = false;
    expect(await cached()).toHaveLength(1);
  });

  it("without a Supabase environment answers null and never enters the cache (B1-T14)", async () => {
    world.noEnv = true;
    expect(await cached()).toBeNull();
    expect(world.calls).toEqual([]);
    expect(world.life).toBe(""); // no lifetime was set, so no cache entry exists to miss
    expect(world.tags).toEqual([]);
  });
});
