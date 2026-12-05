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
const ORG = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const world = {
  user: null as null | { id: string } | "unavailable",
  rpc: [] as { fn: string; args: unknown }[],
  answer: { error: null } as { error: null | { code?: string; message?: string } },
  members: { data: [] as { user_id: string }[] | null, error: null as unknown },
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
    rpc: async (fn: string, args: unknown) => {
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
        maybeSingle: async () => ({
          data: filters.user_id === ADMIN ? { user_id: ADMIN } : null,
          error: null,
        }),
        then: (resolve: (v: unknown) => unknown) =>
          Promise.resolve(table === "organization_members" ? world.members : {}).then(resolve),
      };
      return query;
    },
  }),
}));

import { memberTag, packageTag, userMembershipsTag } from "../../../auth/keys";
import { setTenantStatus } from "./status";

const input = { orgId: ORG, status: "suspended", reason: "  Unpaid invoice  " };

beforeEach(() => {
  tags.length = 0;
  Object.assign(world, {
    user: { id: ADMIN },
    rpc: [],
    answer: { error: null },
    members: { data: [{ user_id: TENANT_USER }], error: null },
  });
});

describe("setTenantStatus", () => {
  it.each([
    ["an anonymous caller", null, "unauthenticated"],
    ["a tenant user", { id: TENANT_USER }, "not_platform_admin"],
    ["when Auth is unreachable", "unavailable", "unavailable"],
  ] as const)("refuses %s", async (_who, user, code) => {
    world.user = user;
    expect(await setTenantStatus(input)).toEqual({ ok: false, error: { code } });
    expect(world.rpc).toEqual([]);
    expect(tags).toEqual([]);
  });

  it("changes the status as the verified admin and refreshes the tenant's tags", async () => {
    expect(await setTenantStatus(input)).toEqual({ ok: true, data: undefined });
    expect(world.rpc).toEqual([
      {
        fn: "admin_set_org_status",
        args: {
          p_org_id: ORG,
          p_status: "suspended",
          p_reason: "Unpaid invoice",
          p_actor_id: ADMIN,
        },
      },
    ]);
    expect(tags).toEqual([
      packageTag(ORG),
      userMembershipsTag(TENANT_USER),
      memberTag(ORG, TENANT_USER),
    ]);
  });

  it("never takes the actor from the input", async () => {
    await setTenantStatus({ ...input, p_actor_id: TENANT_USER, actorId: TENANT_USER });
    expect(world.rpc[0]?.args).toMatchObject({ p_actor_id: ADMIN });
  });

  it("still succeeds when the member lookup for the tags fails", async () => {
    world.members = { data: null, error: { code: "XX000" } };
    expect(await setTenantStatus(input)).toMatchObject({ ok: true });
  });

  it.each(["", "  ab  ", "a".repeat(501)])("refuses the reason %j", async (reason) => {
    expect(await setTenantStatus({ ...input, reason })).toMatchObject({
      error: { code: "validation", fieldErrors: { reason: ["platform.reason.invalid"] } },
    });
    expect(world.rpc).toEqual([]);
  });

  it("refuses a missing reason and an unknown status", async () => {
    expect(await setTenantStatus({ orgId: ORG, status: "closed" })).toMatchObject({
      error: {
        code: "validation",
        fieldErrors: {
          status: ["platform.status.invalid"],
          reason: ["platform.reason.invalid"],
        },
      },
    });
  });

  it.each([
    [{ message: "ORG_NOT_FOUND", code: "P0001" }, "not_found"],
    [{ message: "STATUS_UNCHANGED", code: "P0001" }, "conflict"],
    [{ message: "NOT_PLATFORM_ADMIN", code: "42501" }, "not_platform_admin"],
    [{ message: "REASON_INVALID", code: "P0001" }, "validation"],
    [{ message: "fetch failed" }, "unavailable"],
    [{ message: "boom", code: "XX000" }, "unknown"],
  ])("maps %j to %s, without refreshing", async (error, code) => {
    world.answer = { error };
    expect(await setTenantStatus(input)).toMatchObject({ ok: false, error: { code } });
    expect(tags).toEqual([]);
  });
});
