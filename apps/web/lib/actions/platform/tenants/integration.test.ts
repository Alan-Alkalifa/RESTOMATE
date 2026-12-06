// End to end against the local Supabase stack with its seed (`pnpm db:start`, `pnpm db:reset`): the
// real actions, the real function and queries, the real access layer. Skipped unless
// RESTOMATE_IT_SUPABASE_URL, RESTOMATE_IT_ANON_KEY and RESTOMATE_IT_SERVICE_ROLE_KEY are set (from
// `supabase status -o json`). Only Next's request APIs are stubbed: the session is the cookie.
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it, vi } from "vitest";

const URL_ = process.env.RESTOMATE_IT_SUPABASE_URL;
const ANON = process.env.RESTOMATE_IT_ANON_KEY;
const SERVICE = process.env.RESTOMATE_IT_SERVICE_ROLE_KEY;
const enabled = Boolean(URL_ && ANON && SERVICE);

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => jar.set(name, value),
  }),
}));

import { getTenant, listTenants, sendOwnerPasswordReset } from "./actions";

const DEMO = "d0000000-0000-4000-8000-000000000201";
const DEMO_OWNER = "d0000000-0000-4000-8000-000000000102";
// The shared password of the local seed users (supabase/seed.sql). Never used anywhere else.
const SEED_PASSWORD = "restomate-local-only";

describe.skipIf(!enabled)("platform tenants, end to end (local stack)", () => {
  async function as(email: string) {
    const anon = createSupabaseClient(URL_!, ANON!, { auth: { persistSession: false } });
    const signIn = await anon.auth.signInWithPassword({ email, password: SEED_PASSWORD });
    if (signIn.error) throw new Error(`signIn: ${signIn.error.code}`);
    jar.clear();
    const ref = new URL(URL_!).hostname.split(".")[0];
    jar.set(`sb-${ref}-auth-token`, JSON.stringify(signIn.data.session));
  }

  beforeAll(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", URL_!);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", ANON!);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", SERVICE!);
  });

  it("refuses a restaurant owner everything", async () => {
    await as("owner@demo.example.test");
    const refused = { ok: false, error: { code: "not_platform_admin" } };
    expect(await listTenants()).toEqual(refused);
    expect(await getTenant({ orgId: DEMO })).toEqual(refused);
    expect(await sendOwnerPasswordReset({ orgId: DEMO, userId: DEMO_OWNER })).toEqual(refused);
  });

  it("searches, filters and pages the seed", async () => {
    await as("admin@restomate.example.test");
    const found = await listTenants({ search: "demo", packageKey: "growth", status: "active" });
    expect(found).toMatchObject({
      ok: true,
      data: { total: 1, tenants: [{ slug: "demo", locationCount: 2 }] },
    });
    const first = await listTenants({ pageSize: 1 });
    const second = await listTenants({ pageSize: 1, page: 2 });
    if (!first.ok || !second.ok) throw new Error("list failed");
    expect(first.data.total).toBeGreaterThanOrEqual(2);
    expect(first.data.tenants[0]?.orgId).not.toBe(second.data.tenants[0]?.orgId);
  });

  it("reads one tenant and sends its owner a reset", async () => {
    await as("admin@restomate.example.test");
    const tenant = await getTenant({ orgId: DEMO });
    if (!tenant.ok) throw new Error(tenant.error.code);
    expect(tenant.data.usage.locations.used).toBe(2);
    expect(tenant.data.usage.staff.used).toBe(5);
    expect(tenant.data.subscriptions[0]).toMatchObject({ packageKey: "growth", status: "active" });
    expect(tenant.data.owners).toEqual([
      { userId: DEMO_OWNER, fullName: "Demo Owner", email: "owner@demo.example.test" },
    ]);

    expect(await sendOwnerPasswordReset({ orgId: DEMO, userId: DEMO_OWNER })).toMatchObject({
      ok: true,
    });
    const after = await getTenant({ orgId: DEMO });
    expect(after.ok && after.data.audit[0]?.action).toBe("platform.owner_password_reset_requested");
  });
});
