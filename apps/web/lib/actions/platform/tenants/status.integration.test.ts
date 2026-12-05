// End to end against the local Supabase stack with its seed: the real action, function and access
// layer. Skipped unless RESTOMATE_IT_SUPABASE_URL, RESTOMATE_IT_ANON_KEY and
// RESTOMATE_IT_SERVICE_ROLE_KEY are set. It leaves the Demo Restaurant active again.
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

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

import { getOrgContext } from "../../../auth";
import { getTenant } from "./actions";
import { setTenantStatus } from "./status";

const DEMO = "d0000000-0000-4000-8000-000000000201";
// The shared password of the local seed users (supabase/seed.sql). Never used anywhere else.
const SEED_PASSWORD = "restomate-local-only";

describe.skipIf(!enabled)("tenant status, end to end (local stack)", () => {
  const service = enabled
    ? createSupabaseClient(URL_!, SERVICE!, { auth: { persistSession: false } })
    : (null as never);
  const guest = enabled
    ? createSupabaseClient(URL_!, ANON!, { auth: { persistSession: false } })
    : (null as never);

  async function as(email: string) {
    const anon = createSupabaseClient(URL_!, ANON!, { auth: { persistSession: false } });
    const signIn = await anon.auth.signInWithPassword({ email, password: SEED_PASSWORD });
    if (signIn.error) throw new Error(`signIn: ${signIn.error.code}`);
    jar.clear();
    const ref = new URL(URL_!).hostname.split(".")[0];
    jar.set(`sb-${ref}-auth-token`, JSON.stringify(signIn.data.session));
  }
  const storefront = async () =>
    (await guest.rpc("get_storefront", { p_slug: "demo" })).data as { suspended: boolean };

  beforeAll(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", URL_!);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", ANON!);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", SERVICE!);
  });
  afterAll(async () => {
    await service.from("organizations").update({ status: "active" }).eq("id", DEMO);
  });

  it("blocks the owner and the storefront at once, and restores both", async () => {
    await as("owner@demo.example.test");
    expect(await getOrgContext({ orgId: DEMO })).toMatchObject({ ok: true });
    const refused = await setTenantStatus({ orgId: DEMO, status: "suspended", reason: "Test" });
    expect(refused).toEqual({ ok: false, error: { code: "not_platform_admin" } });

    await as("admin@restomate.example.test");
    const suspend = { orgId: DEMO, status: "suspended", reason: "Integration test" };
    expect(await setTenantStatus(suspend)).toMatchObject({ ok: true });
    expect(await setTenantStatus(suspend)).toMatchObject({ error: { code: "conflict" } });

    await as("owner@demo.example.test");
    expect(await getOrgContext({ orgId: DEMO })).toEqual({ ok: false, reason: "org_suspended" });
    expect(await storefront()).toEqual({ slug: "demo", suspended: true });

    await as("admin@restomate.example.test");
    expect(
      await setTenantStatus({ orgId: DEMO, status: "active", reason: "Integration test over" }),
    ).toMatchObject({ ok: true });

    await as("owner@demo.example.test");
    expect(await getOrgContext({ orgId: DEMO })).toMatchObject({ ok: true });
    expect((await storefront()).suspended).toBe(false);

    // The owner, active again, can't read the platform's rows or their reasons; the admin can.
    const owner = createSupabaseClient(URL_!, ANON!, { auth: { persistSession: false } });
    await owner.auth.signInWithPassword({
      email: "owner@demo.example.test",
      password: SEED_PASSWORD,
    });
    const visible = await owner.from("audit_logs").select("action").like("action", "platform.%");
    expect(visible).toMatchObject({ error: null, data: [] });

    await as("admin@restomate.example.test");
    const tenant = await getTenant({ orgId: DEMO });
    expect(tenant.ok && tenant.data.audit.map((a) => a.action)).toContain("platform.org_suspended");
  });
});
