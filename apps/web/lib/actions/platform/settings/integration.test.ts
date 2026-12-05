// End to end against the local Supabase stack with its seed: the real actions, function and reads.
// Skipped unless RESTOMATE_IT_SUPABASE_URL, RESTOMATE_IT_ANON_KEY and
// RESTOMATE_IT_SERVICE_ROLE_KEY are set. It puts the settings back.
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

import * as actions from "./actions";
import { getPublicSettings, isSignupEnabled } from "./read";

// The shared password of the local seed users (supabase/seed.sql). Never used anywhere else.
const SEED_PASSWORD = "restomate-local-only";

describe.skipIf(!enabled)("platform settings, end to end (local stack)", () => {
  const off = { enabled: false, level: "info" as const, message: { en: "", id: "" } };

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
  afterAll(async () => {
    await actions.setSignupEnabled({ enabled: true });
    await actions.setMaintenanceBanner(off);
    await actions.setDefaultCurrencies({ currencies: ["IDR"] });
    await actions.setTaxPresets({ presets: [] });
  });

  it("writes each setting and reads it back at once", async () => {
    const banner = { enabled: true, level: "critical" as const, message: { en: "A", id: "B" } };
    const presets = [{ name: "PB1", rateBps: 1000, inclusive: true }];
    expect(await actions.setSignupEnabled({ enabled: false })).toMatchObject({ ok: true });
    expect(await actions.setMaintenanceBanner(banner)).toMatchObject({ ok: true });
    expect(await actions.setDefaultCurrencies({ currencies: ["USD"] })).toMatchObject({ ok: true });
    expect(await actions.setTaxPresets({ presets })).toMatchObject({ ok: true });

    expect(await actions.getPlatformSettings()).toEqual({
      ok: true,
      data: {
        signupEnabled: false,
        maintenanceBanner: banner,
        defaultCurrencies: ["USD"],
        taxPresets: presets,
      },
    });
    expect(await isSignupEnabled()).toBe(false);
    expect(await getPublicSettings()).toEqual({
      signupEnabled: false,
      maintenanceBanner: { level: "critical", message: { en: "A", id: "B" } },
    });
  });
});
