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

const world = {
  user: null as null | { id: string },
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  rows: [] as { key: string; value: unknown }[],
  asked: [] as string[][],
  readError: null as null | { code?: string; message?: string },
  writeError: null as null | { code?: string; message?: string },
};

vi.mock("../../../auth/user", async (original) => ({
  ...(await original<typeof import("../../../auth/user")>()),
  getCurrentUser: async () => world.user,
}));
vi.mock("../../../supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      world.rpc.push({ fn, args });
      return { error: world.writeError };
    },
    from: () => {
      const filters: Record<string, unknown> = {};
      const query = {
        select: () => query,
        eq: (column: string, value: unknown) => {
          filters[column] = value;
          return query;
        },
        in: async (_column: string, keys: string[]) => {
          world.asked.push(keys);
          return world.readError
            ? { data: null, error: world.readError }
            : { data: world.rows.filter((r) => keys.includes(r.key)), error: null };
        },
        maybeSingle: async () => ({
          data: filters.user_id === ADMIN ? { user_id: ADMIN } : null,
          error: null,
        }),
      };
      return query;
    },
  }),
}));

import * as actions from "./actions";
import { getPublicSettings, isSignupEnabled } from "./read";
import { PLATFORM_SETTINGS_TAG } from "./values";

const banner = { enabled: true, level: "warning", message: { en: " Soon ", id: "Segera" } };
const preset = { name: "PB1", rateBps: 1000, inclusive: false };
const calls = {
  getPlatformSettings: () => actions.getPlatformSettings(),
  setSignupEnabled: () => actions.setSignupEnabled({ enabled: false }),
  setMaintenanceBanner: () => actions.setMaintenanceBanner(banner),
  setDefaultCurrencies: () => actions.setDefaultCurrencies({ currencies: ["IDR", "USD"] }),
  setTaxPresets: () => actions.setTaxPresets({ presets: [preset] }),
};

beforeEach(() => {
  tags.length = 0;
  Object.assign(world, {
    user: { id: ADMIN },
    rpc: [],
    rows: [],
    asked: [],
    readError: null,
    writeError: null,
  });
});

describe("settings actions", () => {
  it("tests every export", () => {
    expect(Object.keys(actions).sort()).toEqual(Object.keys(calls).sort());
  });

  it.each(Object.entries(calls))("%s refuses anonymous and tenant callers", async (_n, call) => {
    world.user = null;
    expect(await call()).toEqual({ ok: false, error: { code: "unauthenticated" } });
    world.user = { id: TENANT_USER };
    expect(await call()).toEqual({ ok: false, error: { code: "not_platform_admin" } });
    expect(world.rpc).toEqual([]);
    expect(world.asked).toEqual([]);
    expect(tags).toEqual([]);
  });

  it.each([
    ["setSignupEnabled", "signup_enabled", false],
    [
      "setMaintenanceBanner",
      "maintenance_banner",
      { ...banner, message: { en: "Soon", id: "Segera" } },
    ],
    ["setDefaultCurrencies", "default_currencies", ["IDR", "USD"]],
    ["setTaxPresets", "tax_presets", [preset]],
  ] as const)("%s writes as the verified admin and refreshes", async (name, key, value) => {
    expect(await calls[name]()).toEqual({ ok: true, data: undefined });
    expect(world.rpc).toEqual([
      { fn: "admin_set_platform_setting", args: { p_actor_id: ADMIN, p_key: key, p_value: value } },
    ]);
    expect(tags).toEqual([PLATFORM_SETTINGS_TAG]);
  });

  it.each([
    [() => actions.setSignupEnabled({ enabled: "no" }), "enabled", "platform.signup.invalid"],
    [
      () => actions.setMaintenanceBanner({ ...banner, message: { en: "Soon", id: "  " } }),
      "message.id",
      "platform.banner.message.required",
    ],
    [
      () => actions.setMaintenanceBanner({ ...banner, level: "loud" }),
      "level",
      "platform.banner.level.invalid",
    ],
    [
      () => actions.setDefaultCurrencies({ currencies: [] }),
      "currencies",
      "platform.currencies.required",
    ],
    [
      () => actions.setDefaultCurrencies({ currencies: ["ZZZ"] }),
      "currencies.0",
      "platform.currencies.invalid",
    ],
    [
      () => actions.setDefaultCurrencies({ currencies: ["IDR", "IDR"] }),
      "currencies",
      "platform.currencies.duplicate",
    ],
    [
      () => actions.setTaxPresets({ presets: [{ ...preset, rateBps: 10001 }] }),
      "presets.0.rateBps",
      "platform.tax.rate.invalid",
    ],
    [
      () => actions.setTaxPresets({ presets: [preset, { ...preset, name: "pb1" }] }),
      "presets",
      "platform.tax.duplicate",
    ],
  ])("refuses an invalid value with its field (%#)", async (call, field, key) => {
    expect(await call()).toEqual({
      ok: false,
      error: { code: "validation", fieldErrors: { [field]: [key] } },
    });
    expect(world.rpc).toEqual([]);
  });

  it("accepts an empty message while the banner is off", async () => {
    const off = { enabled: false, level: "info", message: { en: "", id: "" } };
    expect(await actions.setMaintenanceBanner(off)).toMatchObject({ ok: true });
  });

  it("does not refresh when the write fails", async () => {
    world.writeError = { message: "fetch failed" };
    expect(await calls.setSignupEnabled()).toEqual({ ok: false, error: { code: "unavailable" } });
    expect(tags).toEqual([]);
  });

  it("reads every setting, with defaults for what is missing", async () => {
    world.rows = [{ key: "tax_presets", value: [preset] }];
    expect(await actions.getPlatformSettings()).toEqual({
      ok: true,
      data: {
        signupEnabled: true,
        maintenanceBanner: { enabled: false, level: "info", message: { en: "", id: "" } },
        defaultCurrencies: ["IDR"],
        taxPresets: [preset],
      },
    });
  });
});

describe("server reads", () => {
  it("public: only the flag and the banner, and the banner only while on", async () => {
    world.rows = [
      { key: "signup_enabled", value: false },
      { key: "maintenance_banner", value: banner },
      { key: "tax_presets", value: [preset] },
    ];
    expect(await getPublicSettings()).toEqual({
      signupEnabled: false,
      maintenanceBanner: { level: "warning", message: { en: "Soon", id: "Segera" } },
    });
    expect(world.asked).toEqual([["signup_enabled", "maintenance_banner"]]);

    world.rows = [{ key: "maintenance_banner", value: { ...banner, enabled: false } }];
    expect(await getPublicSettings()).toEqual({ signupEnabled: true, maintenanceBanner: null });
  });

  it("isSignupEnabled follows the row, and is open without one", async () => {
    expect(await isSignupEnabled()).toBe(true);
    world.rows = [{ key: "signup_enabled", value: false }];
    expect(await isSignupEnabled()).toBe(false);
    world.rows = [{ key: "signup_enabled", value: "true" }];
    expect(await isSignupEnabled()).toBe(false);
  });

  it("when the settings can't be read: signup is refused, pages show no banner", async () => {
    world.readError = { code: "XX000" };
    expect(await isSignupEnabled()).toBe(false);
    expect(await getPublicSettings()).toEqual({ signupEnabled: true, maintenanceBanner: null });
  });
});
