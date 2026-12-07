import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
let context: unknown;
vi.mock("../auth", async () => ({
  ...(await vi.importActual<typeof import("../auth/result")>("../auth/result")),
  getOrgContext: async () => context,
}));
vi.mock("../auth/org", () => ({
  hasFeature: (ctx: { package: { features: Record<string, boolean> } | null }, key: string) =>
    ctx.package?.features[key] === true,
}));

import { getOrgLimits, hasFeature } from "./index";

const ORG = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const pkg = {
  max_locations: 3,
  max_staff: null,
  max_tables: 100,
  features: { reservations: true, loyalty: false },
};

beforeEach(() => {
  context = { ok: true, ctx: { package: pkg } };
});

describe("hasFeature", () => {
  it("follows the package", async () => {
    expect(await hasFeature(ORG, "reservations")).toBe(true);
    expect(await hasFeature(ORG, "loyalty")).toBe(false);
  });

  it("is false without access or without a package", async () => {
    context = { ok: false, reason: "no_membership" };
    expect(await hasFeature(ORG, "reservations")).toBe(false);
    context = { ok: true, ctx: { package: null } };
    expect(await hasFeature(ORG, "reservations")).toBe(false);
  });
});

describe("getOrgLimits", () => {
  it("returns the package's limits, null meaning unlimited", async () => {
    expect(await getOrgLimits(ORG)).toEqual({
      ok: true,
      data: { maxLocations: 3, maxStaff: null, maxTables: 100 },
    });
  });

  it("allows nothing without a current subscription", async () => {
    context = { ok: true, ctx: { package: null } };
    expect(await getOrgLimits(ORG)).toEqual({
      ok: true,
      data: { maxLocations: 0, maxStaff: 0, maxTables: 0 },
    });
  });

  it.each(["unauthenticated", "no_membership", "org_suspended", "unavailable"])(
    "passes on the refusal %s",
    async (reason) => {
      context = { ok: false, reason };
      expect(await getOrgLimits(ORG)).toEqual({ ok: false, error: { code: reason } });
    },
  );
});
