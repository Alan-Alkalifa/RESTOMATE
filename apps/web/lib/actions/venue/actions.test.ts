import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { updateTag } from "next/cache";
import { PERMISSION_KEYS } from "../../auth/keys";
import type { OrgContext } from "../../auth/org";

const ORG = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const LOCATION = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const AREA = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const world = {
  permissions: PERMISSION_KEYS as readonly string[],
  location: { id: LOCATION } as { id: string } | null,
  calls: [] as { fn: string; args: unknown }[],
  answer: { data: AREA, error: null } as { data: unknown; error: unknown },
};

vi.mock("../../auth/org", async (original) => ({
  ...(await original<typeof import("../../auth/org")>()),
  getOrgContext: async () => ({
    ok: true,
    ctx: { org: { id: ORG }, permissions: new Set(world.permissions) } as unknown as OrgContext,
  }),
}));
vi.mock("../../supabase/server", () => ({
  createClient: async () => {
    const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: async () => ({ data: world.location, error: null }),
    };
    return {
      from: () => query,
      rpc: async (fn: string, args: unknown) => {
        world.calls.push({ fn, args });
        return world.answer;
      },
    };
  },
}));
vi.mock("./read", () => ({ loadAreas: async () => [] }));

import { createArea, listAreas, renameArea, reorderAreas, setAreaActive } from "./actions";

const venue = { orgId: ORG, locationId: LOCATION };
const writes = [
  ["create_area", () => createArea({ ...venue, name: " Terrace " })],
  ["rename_area", () => renameArea({ ...venue, areaId: AREA, name: "Garden" })],
  ["reorder_areas", () => reorderAreas({ ...venue, areaIds: [AREA] })],
  ["set_area_active", () => setAreaActive({ ...venue, areaId: AREA, active: false })],
] as const;

beforeEach(() => {
  vi.mocked(updateTag).mockClear();
  Object.assign(world, {
    permissions: PERMISSION_KEYS,
    location: { id: LOCATION },
    calls: [],
    answer: { data: AREA, error: null },
  });
});

describe.each(writes)("%s", (rpc, run) => {
  it("calls the function and refreshes the location's tag", async () => {
    expect(await run()).toMatchObject({ ok: true });
    expect(world.calls.map((c) => c.fn)).toEqual([rpc]);
    expect(updateTag).toHaveBeenCalledWith(`location:${LOCATION}:areas`);
  });

  it("is forbidden without tables.manage or without the location", async () => {
    world.permissions = ["tables.view"];
    expect(await run()).toMatchObject({ error: { code: "forbidden" } });
    world.permissions = PERMISSION_KEYS;
    world.location = null;
    expect(await run()).toMatchObject({ error: { code: "forbidden" } });
    expect(world.calls).toEqual([]);
    expect(updateTag).not.toHaveBeenCalled();
  });
});

describe("floor plan answers", () => {
  it("lists with tables.view only", async () => {
    world.permissions = ["tables.view"];
    expect(await listAreas(venue)).toEqual({ ok: true, data: { areas: [] } });
  });

  it("refuses a long name before the database", async () => {
    expect(await createArea({ ...venue, name: "x".repeat(61) })).toMatchObject({
      error: { fieldErrors: { name: ["venue.area.name.too_long"] } },
    });
    expect(world.calls).toEqual([]);
  });

  it.each([
    ["AREA_LIMIT", "P0001", { form: ["venue.area.limit"] }],
    ["ORDER_INVALID", "P0001", { form: ["venue.area.order.stale"] }],
    [
      'duplicate key value violates unique constraint "areas_location_name_key"',
      "23505",
      { name: ["venue.area.name.taken"] },
    ],
  ])("maps %s to conflict", async (message, code, fieldErrors) => {
    world.answer = { data: null, error: { code, message } };
    expect(await createArea({ ...venue, name: "Terrace" })).toMatchObject({
      error: { code: "conflict", fieldErrors },
    });
    expect(updateTag).not.toHaveBeenCalled();
  });
});
