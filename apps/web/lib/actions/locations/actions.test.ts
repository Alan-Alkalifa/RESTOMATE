import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { PERMISSION_KEYS } from "../../auth/keys";
import type { OrgContext } from "../../auth/org";

const ORG = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const LOCATION = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const ctx = (permissions: readonly string[] = PERMISSION_KEYS) =>
  ({
    ok: true,
    ctx: { org: { id: ORG }, permissions: new Set(permissions) } as unknown as OrgContext,
  }) as const;

const world = {
  org: ctx() as ReturnType<typeof ctx> | { ok: false; reason: string },
  refs: [] as unknown[],
  calls: [] as { fn: string; args: Record<string, unknown> }[],
  answer: { data: LOCATION, error: null } as { data: unknown; error: unknown },
};

vi.mock("../../auth/org", async (original) => ({
  ...(await original<typeof import("../../auth/org")>()),
  getOrgContext: async (ref: unknown) => {
    world.refs.push(ref);
    return world.org;
  },
}));
vi.mock("../../supabase/server", () => ({
  createClient: async () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      world.calls.push({ fn, args });
      return world.answer;
    },
  }),
}));

import { updateTag } from "next/cache";
import { createLocation, saveFirstLocation, setLocationActive, updateLocation } from "./actions";

const input = { orgId: ORG, name: "  Pusat  ", taxBps: "1100", taxInclusive: "on" };
const dbError = (message: string, code = "P0001") => ({ data: null, error: { code, message } });

beforeEach(() => {
  Object.assign(world, {
    org: ctx(),
    refs: [],
    calls: [],
    answer: { data: LOCATION, error: null },
  });
});

describe.each([
  ["saveFirstLocation", saveFirstLocation, "save_first_location"],
  ["createLocation", createLocation, "create_location"],
] as const)("%s", (_name, action, rpc) => {
  it("cleans the input and calls its database function for the verified org", async () => {
    expect(await action(input)).toEqual({ ok: true, data: { locationId: LOCATION } });
    expect(world.refs).toEqual([{ orgId: ORG }]);
    expect(world.calls).toEqual([
      {
        fn: rpc,
        args: {
          p_org_id: ORG,
          p_name: "Pusat",
          p_address: undefined,
          p_timezone: undefined,
          p_currency: undefined,
          p_tax_bps: 1100,
          p_service_charge_bps: 0,
          p_tax_on_service: false,
          p_tax_inclusive: true,
        },
      },
    ]);
  });

  it("reads a form and finds the org by its slug", async () => {
    const form = new FormData();
    form.set("orgSlug", "warung");
    form.set("name", "Pusat");
    form.set("currency", "idr");
    form.set("timezone", "Asia/Makassar");
    expect((await action(form)).ok).toBe(true);
    expect(world.refs).toEqual([{ slug: "warung" }]);
    expect(world.calls[0]?.args).toMatchObject({
      p_currency: "IDR",
      p_timezone: "Asia/Makassar",
    });
  });

  it("answers bad input without asking the database", async () => {
    const result = await action({
      orgId: ORG,
      name: " ",
      taxBps: 10001,
      serviceChargeBps: -1,
      timezone: "UTC+7",
      currency: "rupiah",
    });
    expect(result).toEqual({
      ok: false,
      error: {
        code: "validation",
        fieldErrors: {
          name: ["location.name.required"],
          taxBps: ["location.bps.invalid"],
          serviceChargeBps: ["location.bps.invalid"],
          timezone: ["location.timezone.invalid"],
          currency: ["location.currency.invalid"],
        },
      },
    });
    expect(world.calls).toEqual([]);
  });

  it("needs exactly one organization reference", async () => {
    for (const bad of [{ name: "x" }, { name: "x", orgId: ORG, orgSlug: "warung" }]) {
      expect(await action(bad)).toMatchObject({ ok: false, error: { code: "validation" } });
    }
    expect(world.calls).toEqual([]);
  });

  it("refuses a caller without access or without locations.manage", async () => {
    world.org = { ok: false, reason: "no_membership" };
    expect(await action(input)).toMatchObject({ ok: false, error: { code: "no_membership" } });
    world.org = ctx(PERMISSION_KEYS.filter((k) => k !== "locations.manage"));
    expect(await action(input)).toMatchObject({ ok: false, error: { code: "forbidden" } });
    expect(world.calls).toEqual([]);
  });

  it.each([
    ["PLAN_LIMIT:locations", "P0001", "feature_unavailable"],
    ["FORBIDDEN", "42501", "forbidden"],
    ["UNAUTHENTICATED", "28000", "unauthenticated"],
    ["NAME_INVALID", "P0001", "validation"],
    ["invalid timezone", "22023", "validation"],
    ["violates check constraint", "23514", "validation"],
    ["fetch failed", "", "unavailable"],
    ["something else", "XX000", "unknown"],
  ])("maps the database answer %s to %s", async (message, code, expected) => {
    world.answer = dbError(message, code);
    const result = await action(input);
    expect(result).toMatchObject({ ok: false, error: { code: expected } });
    expect(JSON.stringify(result)).not.toContain(message); // never the database text
  });
});

describe("updateLocation and setLocationActive", () => {
  const update = { ...input, locationId: LOCATION };
  const off = { orgId: ORG, locationId: LOCATION, active: false, reason: "  Closed for good " };

  it("call their function for the verified org and refresh the tag", async () => {
    vi.mocked(updateTag).mockClear();
    world.answer = { data: null, error: null };
    expect(await updateLocation(update)).toEqual({ ok: true, data: { locationId: LOCATION } });
    expect(await setLocationActive(off)).toEqual({
      ok: true,
      data: { locationId: LOCATION, active: false },
    });
    expect(world.calls.map((c) => c.fn)).toEqual(["update_location", "set_location_active"]);
    expect(world.calls[1].args).toEqual({
      p_org_id: ORG,
      p_location_id: LOCATION,
      p_active: false,
      p_reason: "Closed for good",
    });
    expect(updateTag).toHaveBeenCalledTimes(2);
    expect(updateTag).toHaveBeenCalledWith(`org:${ORG}:locations`);
  });

  it("needs a reason to deactivate, not to reactivate", async () => {
    expect(await setLocationActive({ ...off, reason: " " })).toMatchObject({
      error: { code: "validation", fieldErrors: { reason: ["location.reason.required"] } },
    });
    expect(world.calls).toEqual([]);
    expect(await setLocationActive({ ...off, active: "true", reason: "" })).toMatchObject({
      ok: true,
    });
  });

  it("refuses without locations.manage, before the database", async () => {
    world.org = ctx([]);
    expect(await updateLocation(update)).toMatchObject({ ok: false, error: { code: "forbidden" } });
    expect(await setLocationActive(off)).toMatchObject({ ok: false, error: { code: "forbidden" } });
    expect(world.calls).toEqual([]);
  });

  it.each([
    ["LAST_LOCATION", "P0001", "conflict", { form: ["location.last_active"] }],
    [
      "PLAN_LIMIT:locations",
      "P0001",
      "feature_unavailable",
      { form: ["org.plan_limit.locations"] },
    ],
    [
      'duplicate key value violates unique constraint "locations_active_name_key"',
      "23505",
      "conflict",
      { name: ["location.name.taken"] },
    ],
    [
      "CURRENCY_UNSUPPORTED",
      "P0001",
      "validation",
      { currency: ["location.currency.unsupported"] },
    ],
    ["REASON_INVALID", "P0001", "validation", { reason: ["location.reason.required"] }],
  ])("maps %s", async (message, code, expected, fieldErrors) => {
    vi.mocked(updateTag).mockClear();
    world.answer = dbError(message, code);
    expect(await updateLocation(update)).toMatchObject({ error: { code: expected, fieldErrors } });
    expect(updateTag).not.toHaveBeenCalled();
  });
});
