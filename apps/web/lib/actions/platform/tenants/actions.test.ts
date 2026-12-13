import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

const ADMIN = "11111111-1111-4111-8111-111111111111";
const TENANT_USER = "22222222-2222-4222-8222-222222222222";
const OWNER = "33333333-3333-4333-8333-333333333333";
const ORG = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

type Answer = { data?: unknown; error?: unknown; count?: number | null };

const world = {
  user: null as null | { id: string } | "unavailable",
  /** Per table: what a query on it answers. */
  tables: {} as Record<string, Answer>,
  rpc: { data: null, error: null } as Answer,
  staffUsage: { data: 7, error: null } as Answer,
  staffArgs: [] as unknown[],
  /** Every service-role use, except the platform_admins lookup itself. */
  calls: [] as string[],
  inserts: [] as unknown[],
  locationFilters: {} as Record<string, unknown>,
  tableFilters: {} as Record<string, unknown>,
  rpcArgs: [] as unknown[],
  sent: [] as string[],
  sendError: null as null | { status: number },
};

vi.mock("../../../auth/user", async (original) => {
  const real = await original<typeof import("../../../auth/user")>();
  return {
    ...real,
    getCurrentUser: async () => (world.user === "unavailable" ? real.UNAVAILABLE : world.user),
  };
});

vi.mock("../../../supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      const answer = () => {
        if (table === "platform_admins") {
          return { data: filters.user_id === ADMIN ? { user_id: ADMIN } : null, error: null };
        }
        world.calls.push(table);
        if (table === "locations") world.locationFilters = filters;
        if (table === "tables") world.tableFilters = filters;
        return { data: null, error: null, ...world.tables[table] };
      };
      const query: Record<string, unknown> = {
        select: () => query,
        order: () => query,
        limit: () => query,
        in: () => query,
        eq: (column: string, value: unknown) => {
          filters[column] = value;
          return query;
        },
        insert: (row: unknown) => {
          world.inserts.push(row);
          return query;
        },
        maybeSingle: async () => answer(),
        then: (resolve: (v: unknown) => unknown) => Promise.resolve(answer()).then(resolve),
      };
      return query;
    },
    rpc: async (fn: string, args: unknown) => {
      world.calls.push(`rpc:${fn}`);
      if (fn === "platform_tenant_staff_usage") {
        world.staffArgs.push(args);
        return world.staffUsage;
      }
      world.rpcArgs.push(args);
      return world.rpc;
    },
  }),
}));

vi.mock("../../../supabase/stateless", () => ({
  createStatelessAuthClient: () => ({
    auth: {
      resetPasswordForEmail: async (email: string) => {
        world.sent.push(email);
        return { data: {}, error: world.sendError };
      },
    },
  }),
}));

import { getTenant, listTenants, sendOwnerPasswordReset } from "./actions";

const listRow = {
  id: ORG,
  name: "Warung",
  slug: "warung",
  status: "active",
  created_at: "2026-12-01T00:00:00Z",
  package_key: "growth",
  package_name: "Growth",
  subscription_status: "active",
  location_count: 2,
  last_activity_at: null,
};

const pkg = { key: "growth", name: "Growth", max_locations: 3, max_staff: 25, max_tables: null };
const subscription = (status: string, packages = pkg) => ({
  id: `sub-${status}`,
  status,
  trial_ends_at: null,
  current_period_start: "2026-12-01T00:00:00Z",
  current_period_end: null,
  canceled_at: null,
  created_at: "2026-12-01T00:00:00Z",
  packages,
});

function tenantTables(subscriptions = [subscription("active")]): Record<string, Answer> {
  return {
    organizations: {
      data: {
        id: ORG,
        name: "Warung",
        slug: "warung",
        status: "active",
        currency: "IDR",
        timezone: "Asia/Jakarta",
        created_at: "2026-12-01T00:00:00Z",
      },
    },
    locations: { count: 2 },
    tables: { count: 7 },
    organization_members: { data: [{ user_id: OWNER }] },
    subscriptions: { data: subscriptions },
    audit_logs: { data: [] },
    roles: { data: { id: "owner-role" } },
    profiles: { data: [{ id: OWNER, full_name: "Owner", email: "owner@example.test" }] },
  };
}

beforeEach(() => {
  Object.assign(world, {
    user: { id: ADMIN },
    tables: tenantTables(),
    rpc: { data: { total: 1, items: [listRow] }, error: null },
    calls: [],
    inserts: [],
    staffUsage: { data: 7, error: null },
    staffArgs: [],
    rpcArgs: [],
    sent: [],
    sendError: null,
  });
});

const everyExport = [
  ["listTenants", () => listTenants({})],
  ["getTenant", () => getTenant({ orgId: ORG })],
  ["sendOwnerPasswordReset", () => sendOwnerPasswordReset({ orgId: ORG, userId: OWNER })],
] as const;

describe.each(everyExport)("%s refuses anyone but a platform admin", (_name, call) => {
  it.each([
    ["an anonymous caller", null, "unauthenticated"],
    ["a tenant user", { id: TENANT_USER }, "not_platform_admin"],
    ["when Auth is unreachable", "unavailable", "unavailable"],
  ] as const)("%s", async (_who, user, code) => {
    world.user = user;
    expect(await call()).toEqual({ ok: false, error: { code } });
    expect(world.calls).toEqual([]); // nothing was read, written or sent
    expect(world.inserts).toEqual([]);
    expect(world.sent).toEqual([]);
  });

  it("is refused before its input is looked at", async () => {
    world.user = null;
    expect(await listTenants({ page: "nonsense" })).toMatchObject({
      error: { code: "unauthenticated" },
    });
  });
});

describe("listTenants", () => {
  it("passes search, filters and the page to the database", async () => {
    const result = await listTenants({
      search: " war ",
      packageKey: "growth",
      status: "active",
      page: "3",
      pageSize: "10",
    });
    expect(world.rpcArgs).toEqual([
      {
        p_search: "war",
        p_package_key: "growth",
        p_status: "active",
        p_limit: 10,
        p_offset: 20,
      },
    ]);
    expect(result).toMatchObject({
      ok: true,
      data: {
        total: 1,
        page: 3,
        pageSize: 10,
        tenants: [
          {
            orgId: ORG,
            plan: { key: "growth", name: "Growth", subscriptionStatus: "active" },
            locationCount: 2,
            lastActivityAt: null,
          },
        ],
      },
    });
  });

  it("reads blank filters as none", async () => {
    await listTenants({ search: "", packageKey: "", status: "", page: "" });
    expect(world.rpcArgs).toEqual([
      {
        p_search: undefined,
        p_package_key: undefined,
        p_status: undefined,
        p_limit: 20,
        p_offset: 0,
      },
    ]);
  });

  it("refuses bad input", async () => {
    expect(await listTenants({ status: "deleted", page: 0, pageSize: 500 })).toMatchObject({
      ok: false,
      error: {
        code: "validation",
        fieldErrors: {
          status: ["platform.status.invalid"],
          page: ["platform.page.invalid"],
          pageSize: ["platform.page.invalid"],
        },
      },
    });
    expect(world.calls).toEqual([]);
  });

  it("answers unavailable for a database error or an unknown shape", async () => {
    world.rpc = { data: null, error: { code: "57014" } };
    expect(await listTenants()).toEqual({ ok: false, error: { code: "unavailable" } });
    world.rpc = { data: { total: 1, items: [{ ...listRow, status: "gone" }] }, error: null };
    expect(await listTenants()).toEqual({ ok: false, error: { code: "unavailable" } });
  });
});

describe("getTenant", () => {
  it("reports usage against the current package's limits", async () => {
    const old = subscription("canceled", { ...pkg, key: "starter", max_locations: 1 });
    world.tables = tenantTables([old, subscription("trialing")]);
    const result = await getTenant({ orgId: ORG });
    expect(result).toMatchObject({
      ok: true,
      data: {
        usage: {
          locations: { used: 2, limit: 3 },
          staff: { used: 7, limit: 25 },
          tables: { used: 7, limit: null },
        },
        owners: [{ userId: OWNER, fullName: "Owner", email: "owner@example.test" }],
      },
    });
    expect(result.ok && result.data.subscriptions).toHaveLength(2);
  });

  it("takes staff usage from the count the limit enforces, for that organization", async () => {
    await getTenant({ orgId: ORG });
    expect(world.staffArgs).toEqual([{ p_org_id: ORG }]);
  });

  it.each([
    ["fails", { data: null, error: { code: "XX000" } }],
    ["answers no number", { data: null, error: null }],
  ])("answers unavailable when the staff count %s", async (_how, answer) => {
    world.staffUsage = answer;
    expect(await getTenant({ orgId: ORG })).toEqual({ ok: false, error: { code: "unavailable" } });
  });

  it("hands out the reason of a status change, and nothing else from metadata", async () => {
    const entry = (action: string, metadata: unknown) => ({
      id: action,
      action,
      entity_type: "organization",
      entity_id: ORG,
      actor_id: ADMIN,
      metadata,
      created_at: "2026-12-02T00:00:00Z",
    });
    world.tables.audit_logs = {
      data: [
        entry("platform.org_suspended", { reason: "Unpaid invoices", note: "private" }),
        entry("platform.org_reactivated", { reason: "Paid" }),
        entry("location.updated", { reason: "not a status change" }),
        entry("platform.org_suspended", null),
      ],
    };
    const result = await getTenant({ orgId: ORG });
    if (!result.ok) throw new Error(result.error.code);
    expect(result.data.audit.map((a) => a.reason)).toEqual(["Unpaid invoices", "Paid", null, null]);
    expect(JSON.stringify(result.data)).not.toContain("private");
  });

  it("reports a limit of 0 without a current subscription", async () => {
    world.tables = tenantTables([subscription("canceled")]);
    expect(await getTenant({ orgId: ORG })).toMatchObject({
      data: { usage: { locations: { limit: 0 }, staff: { limit: 0 }, tables: { limit: 0 } } },
    });
  });

  it("counts the organization's active locations and tables only", async () => {
    await getTenant({ orgId: ORG });
    expect(world.tableFilters).toEqual({ org_id: ORG, is_active: true });
    expect(world.locationFilters).toEqual({ org_id: ORG, is_active: true });
  });

  it("answers not_found for an unknown organization", async () => {
    world.tables.organizations = { data: null };
    expect(await getTenant({ orgId: ORG })).toEqual({ ok: false, error: { code: "not_found" } });
  });

  it.each([
    "locations",
    "tables",
    "organization_members",
    "subscriptions",
    "audit_logs",
    "profiles",
  ])("answers unavailable when %s can't be read", async (table) => {
    world.tables[table] = { ...world.tables[table], error: { code: "XX000" } };
    expect(await getTenant({ orgId: ORG })).toEqual({
      ok: false,
      error: { code: "unavailable" },
    });
  });
});

describe("sendOwnerPasswordReset", () => {
  const input = { orgId: ORG, userId: OWNER };
  beforeEach(() => {
    world.tables.profiles = { data: { email: "owner@example.test" } };
    world.tables.audit_logs = { error: null };
  });

  it("audits the request, then sends to the owner's address", async () => {
    expect(await sendOwnerPasswordReset(input)).toEqual({ ok: true, data: undefined });
    expect(world.inserts).toEqual([
      {
        org_id: ORG,
        actor_id: ADMIN,
        action: "platform.owner_password_reset_requested",
        entity_type: "user",
        entity_id: OWNER,
      },
    ]);
    expect(world.sent).toEqual(["owner@example.test"]);
  });

  it("only sends to an active owner of that organization", async () => {
    expect(await sendOwnerPasswordReset({ orgId: ORG, userId: TENANT_USER })).toEqual({
      ok: false,
      error: { code: "not_found" },
    });
    expect(world.inserts).toEqual([]);
    expect(world.sent).toEqual([]);
  });

  it("sends nothing when the audit entry can't be written", async () => {
    world.tables.audit_logs = { error: { code: "XX000" } };
    expect(await sendOwnerPasswordReset(input)).toEqual({
      ok: false,
      error: { code: "unavailable" },
    });
    expect(world.sent).toEqual([]);
  });

  it.each([
    [429, "rate_limited"],
    [500, "unavailable"],
  ])("maps an Auth %s to %s", async (status, code) => {
    world.sendError = { status };
    expect(await sendOwnerPasswordReset(input)).toEqual({ ok: false, error: { code } });
  });

  it("needs both ids", async () => {
    expect(await sendOwnerPasswordReset({ orgId: ORG })).toMatchObject({
      error: { code: "validation", fieldErrors: { userId: ["platform.owner.invalid"] } },
    });
  });
});
