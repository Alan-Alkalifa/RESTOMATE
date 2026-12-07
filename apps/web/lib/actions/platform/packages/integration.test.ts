// End to end against the local Supabase stack with its seed: the real actions and functions.
// Skipped unless RESTOMATE_IT_SUPABASE_URL, RESTOMATE_IT_ANON_KEY and
// RESTOMATE_IT_SERVICE_ROLE_KEY are set. It leaves an archived test package behind.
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

import { FEATURE_KEYS } from "../../../auth/keys";
import { archivePackage, createPackage, listPackages, updatePackage } from "./actions";

// The shared password of the local seed users (supabase/seed.sql). Never used anywhere else.
const SEED_PASSWORD = "restomate-local-only";

describe.skipIf(!enabled)("packages, end to end (local stack)", () => {
  beforeAll(async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", URL_!);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", ANON!);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", SERVICE!);
    const anon = createSupabaseClient(URL_!, ANON!, { auth: { persistSession: false } });
    const signIn = await anon.auth.signInWithPassword({
      email: "admin@restomate.example.test",
      password: SEED_PASSWORD,
    });
    if (signIn.error) throw new Error(`signIn: ${signIn.error.code}`);
    const ref = new URL(URL_!).hostname.split(".")[0];
    jar.set(`sb-${ref}-auth-token`, JSON.stringify(signIn.data.session));
  });

  it("creates, edits and archives a package", async () => {
    const key = `it_${Date.now().toString(36)}`;
    const fields = {
      name: "Integration",
      description: "Temporary",
      currency: "IDR",
      priceMonthly: 150000,
      priceYearly: 1500000,
      trialDays: 7,
      maxLocations: 2,
      maxStaff: null,
      maxTables: 10,
      features: Object.fromEntries(FEATURE_KEYS.map((k) => [k, k === "loyalty"])),
      isPublic: false,
      sortOrder: 99,
    };
    const created = await createPackage({ key, ...fields });
    if (!created.ok) throw new Error(`create: ${created.error.code}`);
    const { packageId } = created.data;
    expect(await createPackage({ key, ...fields })).toMatchObject({ error: { code: "conflict" } });

    const find = async () => {
      const list = await listPackages();
      return list.ok ? list.data.packages.find((p) => p.id === packageId) : undefined;
    };
    expect(await find()).toMatchObject({ key, ...fields, isActive: true, isDefault: false });

    const edited = { ...fields, description: null, maxLocations: null, priceMonthly: 0 };
    expect(await updatePackage({ packageId, ...edited })).toMatchObject({ ok: true });
    expect(await find()).toMatchObject(edited);

    expect(await archivePackage({ packageId })).toMatchObject({ ok: true });
    expect(await find()).toMatchObject({ isActive: false });
  });
});
