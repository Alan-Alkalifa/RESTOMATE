import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
  token: "aaaaaaaaaaaaaaaaaaaaaa",
};

vi.mock("../../auth/org", async (original) => ({
  ...(await original<typeof import("../../auth/org")>()),
  getOrgContext: async () => ({
    ok: true,
    ctx: {
      org: { id: ORG, slug: "warung" },
      permissions: new Set(world.permissions),
    } as unknown as OrgContext,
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
vi.mock("./read", () => ({
  loadAreas: async () => [],
  loadTables: async () => [],
  loadStations: async () => [],
  loadTableTokens: async () => [{ id: AREA, areaId: AREA, label: "T1", token: world.token }],
}));
// The database's resolver: only the current token answers.
vi.mock("../../supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (_fn: string, { p_token }: { p_token: string }) => ({
      data:
        p_token === world.token
          ? { slug: "warung", location_name: "Hall", table_id: AREA, table_label: "T1" }
          : null,
      error: null,
    }),
  }),
}));

import {
  createArea,
  createTable,
  listAreas,
  listTableQrCodes,
  renameArea,
  reorderAreas,
  rotateTableQr,
  saveTablePositions,
  setAreaActive,
  setTableActive,
  updateTable,
} from "./actions";
import { resolveTableQr } from "./qr";
import {
  createStation,
  listCategoryStations,
  listStations,
  renameStation,
  reorderStations,
  setCategoryStation,
  setDefaultStation,
  setStationActive,
} from "./stations";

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

const table = { ...venue, areaId: AREA, label: " T1 ", capacity: "4" };
const spot = { tableId: AREA, x: 10, y: "20", shape: "round", rotation: "90" };

describe.each([
  ["create_table", () => createTable(table)],
  ["update_table", () => updateTable({ ...table, tableId: AREA })],
  ["save_table_positions", () => saveTablePositions({ ...venue, areaId: AREA, positions: [spot] })],
  ["set_table_active", () => setTableActive({ ...venue, tableId: AREA, active: true })],
  ["rotate_table_qr", () => rotateTableQr({ ...venue, tableId: AREA })],
] as const)("%s", (rpc, run) => {
  it("calls the function and refreshes the tables tag", async () => {
    expect(await run()).toMatchObject({ ok: true });
    expect(world.calls.map((c) => c.fn)).toEqual([rpc]);
    expect(updateTag).toHaveBeenCalledWith(`location:${LOCATION}:tables`);
  });

  it("is forbidden without tables.manage", async () => {
    world.permissions = ["tables.view"];
    expect(await run()).toMatchObject({ error: { code: "forbidden" } });
    expect(world.calls).toEqual([]);
  });
});

describe("table input and errors", () => {
  it("sends positions with the table id as id, and numbers as numbers", async () => {
    await saveTablePositions({ ...venue, areaId: AREA, positions: [spot] });
    expect(world.calls[0].args).toMatchObject({
      p_positions: [{ id: AREA, x: 10, y: 20, shape: "round", rotation: 90 }],
    });
  });

  it.each([
    ["capacity", { capacity: 51 }, "venue.table.capacity.invalid"],
    ["label", { label: "x".repeat(21) }, "venue.table.label.too_long"],
    ["x", { x: 1001 }, "venue.table.position.invalid"],
    ["rotation", { rotation: 45 }, "venue.table.position.invalid"],
  ])("refuses a bad %s before the database", async (field, bad, key) => {
    expect(await createTable({ ...table, ...bad })).toMatchObject({
      error: { code: "validation", fieldErrors: { [field]: [key] } },
    });
    expect(world.calls).toEqual([]);
  });

  it.each([
    ["PLAN_LIMIT:tables", "P0001", "feature_unavailable", { form: ["venue.table.limit"] }],
    ["TABLE_INVALID", "P0001", "conflict", { form: ["venue.table.position.stale"] }],
    [
      'duplicate key value violates unique constraint "tables_location_label_key"',
      "23505",
      "conflict",
      { label: ["venue.table.label.taken"] },
    ],
  ])("maps %s", async (message, code, expected, fieldErrors) => {
    world.answer = { data: null, error: { code, message } };
    expect(await createTable(table)).toMatchObject({ error: { code: expected, fieldErrors } });
  });
});

describe("QR codes", () => {
  beforeEach(() => {
    world.token = "aaaaaaaaaaaaaaaaaaaaaa";
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.test");
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "example.test");
  });
  afterEach(() => vi.unstubAllEnvs());

  const printed = async () => {
    const result = await listTableQrCodes(venue);
    if (!result.ok) throw new Error(result.error.code);
    return result.data.codes[0].url;
  };

  it("builds the URL on the organization's host from configuration", async () => {
    expect(await printed()).toBe("https://warung.example.test/t/aaaaaaaaaaaaaaaaaaaaaa");
  });

  it("needs tables.manage", async () => {
    world.permissions = ["tables.view"];
    expect(await listTableQrCodes(venue)).toMatchObject({ error: { code: "forbidden" } });
  });

  it("stops resolving the old token once rotated", async () => {
    const old = world.token;
    expect(await resolveTableQr(old)).toMatchObject({ tableLabel: "T1" });
    await rotateTableQr({ ...venue, tableId: AREA });
    world.token = "bbbbbbbbbbbbbbbbbbbbbb"; // what the database function does
    expect(await resolveTableQr(old)).toBeNull();
    expect(await printed()).toContain("/t/bbbbbbbbbbbbbbbbbbbbbb");
  });

  it("answers nothing for a malformed token", async () => {
    expect(await resolveTableQr("../admin")).toBeNull();
  });
});

const station = { ...venue, stationId: AREA };

describe.each([
  ["create_station", () => createStation({ ...venue, name: " Grill " })],
  ["rename_station", () => renameStation({ ...station, name: "Bar" })],
  ["reorder_stations", () => reorderStations({ ...venue, stationIds: [AREA] })],
  ["set_default_station", () => setDefaultStation(station)],
  ["set_station_active", () => setStationActive({ ...station, active: false })],
  ["set_category_station", () => setCategoryStation({ ...station, categoryId: AREA })],
] as const)("%s", (rpc, run) => {
  it.each(["menu.manage", "settings.manage"])("is allowed with %s alone", async (permission) => {
    world.permissions = [permission];
    expect(await run()).toMatchObject({ ok: true });
    expect(world.calls.map((c) => c.fn)).toEqual([rpc]);
    expect(updateTag).toHaveBeenCalledWith(`location:${LOCATION}:stations`);
  });

  it("is forbidden to someone who may only see the kitchen", async () => {
    world.permissions = ["kitchen.view", "tables.manage"];
    expect(await run()).toMatchObject({ error: { code: "forbidden" } });
    expect(world.calls).toEqual([]);
  });
});

describe("station answers", () => {
  it("lists with kitchen.view", async () => {
    world.permissions = ["kitchen.view"];
    expect(await listStations(venue)).toEqual({ ok: true, data: { stations: [] } });
  });

  it("says why the default can't be deactivated", async () => {
    world.answer = { data: null, error: { code: "P0001", message: "STATION_DEFAULT" } };
    expect(await setStationActive({ ...station, active: false })).toMatchObject({
      error: { code: "conflict", fieldErrors: { form: ["venue.station.default_required"] } },
    });
  });
});

describe("category routing", () => {
  it("clears a route with an empty station", async () => {
    await setCategoryStation({ ...venue, categoryId: AREA, stationId: "" });
    expect(world.calls[0].args).toMatchObject({ p_station_id: null });
  });

  it("lists each category with where it goes, unassigned as null", async () => {
    world.answer = {
      data: [{ category_id: AREA, station_id: null, routed_station_id: null }],
      error: null,
    };
    expect(await listCategoryStations(venue)).toEqual({
      ok: true,
      data: { categories: [{ categoryId: AREA, stationId: null, routedStationId: null }] },
    });
  });
});
