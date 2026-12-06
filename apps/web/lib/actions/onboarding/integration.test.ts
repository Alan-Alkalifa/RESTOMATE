// End to end against the local Supabase stack (`pnpm db:start`): the real actions, database
// functions, Storage policies and access layer. Skipped unless RESTOMATE_IT_SUPABASE_URL,
// RESTOMATE_IT_ANON_KEY and RESTOMATE_IT_SERVICE_ROLE_KEY are set (from `supabase status -o json`).
// Only Next's request APIs are stubbed: the signed-in user's session is the cookie.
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

const funnel = vi.hoisted(() => ({
  trackOnboardingStep: vi.fn(),
  trackOnboardingCompleted: vi.fn(),
}));
vi.mock("../../analytics/funnel", () => funnel);

import { createOrganization } from "../organization/actions";
import {
  completeOnboarding,
  getOnboardingState,
  saveOnboardingBranding,
  saveOnboardingLocation,
} from "./actions";

const run = Math.random().toString(36).slice(2, 8);
const email = `it-onb-${run}@example.com`;
const password = `it-${run}-Password!`;
let userId = "";
let orgId = "";

const png = (last: number) =>
  new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, last])], "l.png", {
    type: "image/png",
  });

function brandingForm(fields: Record<string, string | Blob>) {
  const data = new FormData();
  for (const [k, v] of Object.entries({ orgId, ...fields })) data.append(k, v);
  return data;
}

describe.skipIf(!enabled)("onboarding, end to end (local stack)", () => {
  const admin = enabled
    ? createSupabaseClient(URL_!, SERVICE!, { auth: { persistSession: false } })
    : (null as never);
  const logos = async () => {
    const { data, error } = await admin.storage.from("org-logos").list(orgId);
    if (error) throw new Error("list failed");
    return data.map((f) => f.name);
  };

  beforeAll(async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", URL_!);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", ANON!);
    vi.stubEnv("ARCJET_KEY", "");

    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (created.error) throw new Error(`createUser: ${created.error.code}`);
    userId = created.data.user.id;
    const anon = createSupabaseClient(URL_!, ANON!, { auth: { persistSession: false } });
    const signIn = await anon.auth.signInWithPassword({ email, password });
    if (signIn.error) throw new Error(`signIn: ${signIn.error.code}`);
    const ref = new URL(URL_!).hostname.split(".")[0];
    jar.set(`sb-${ref}-auth-token`, JSON.stringify(signIn.data.session));

    const org = await createOrganization({ name: "IT Onboarding", slug: `it-onb-${run}` });
    if (!org.ok) throw new Error(`createOrganization: ${org.error.code}`);
    orgId = org.data.orgId;
  }, 60_000);

  afterAll(async () => {
    vi.unstubAllEnvs();
    if (orgId) {
      const names = await logos();
      if (names.length)
        await admin.storage.from("org-logos").remove(names.map((n) => `${orgId}/${n}`));
      await admin.from("organizations").delete().eq("id", orgId);
    }
    if (userId) await admin.auth.admin.deleteUser(userId);
  }, 60_000);

  it(
    "goes through every step, resumes, and survives double submits",
    { timeout: 120_000 },
    async () => {
      const state = async () => {
        const result = await getOnboardingState({ orgId });
        if (!result.ok) throw new Error(result.error.code);
        return result.data;
      };
      expect((await state()).step).toBe("location");

      const location = { orgId, name: "Pusat", address: "Jl. Satu", taxBps: 1100 };
      const first = await saveOnboardingLocation(location);
      expect(first).toMatchObject({ ok: true, data: { step: "branding" } });
      expect(await saveOnboardingLocation(location)).toEqual(first);
      const { count } = await admin
        .from("locations")
        .select("id", { count: "exact", head: true })
        .eq("org_id", orgId);
      expect(count).toBe(1);

      // The same file twice, then another one: the policies allow upload, replace and delete.
      const form = () => brandingForm({ logo: png(1), brandPrimary: "#112233" });
      expect(await saveOnboardingBranding(form())).toEqual({ ok: true, data: { step: "plan" } });
      expect(await saveOnboardingBranding(form())).toEqual({ ok: true, data: { step: "plan" } });
      const one = await logos();
      expect(one).toHaveLength(1);
      expect(await saveOnboardingBranding(brandingForm({ logo: png(2) }))).toMatchObject({
        ok: true,
      });
      const two = await logos();
      expect(two).toHaveLength(1);
      expect(two).not.toEqual(one);

      const resumed = await state();
      expect(resumed).toMatchObject({
        step: "plan",
        location: { name: "Pusat", address: "Jl. Satu", taxBps: 1100 },
        branding: { brandPrimary: null },
      });
      expect((await fetch(resumed.branding.logoUrl!)).status).toBe(200);

      const done = await completeOnboarding({ orgId });
      expect(done).toMatchObject({ ok: true });
      expect(await completeOnboarding({ orgId })).toEqual(done);
      expect(await state()).toMatchObject({ step: "done" });

      // One funnel event per step and one completion, however often each was submitted.
      expect(funnel.trackOnboardingStep.mock.calls.map(([who, step]) => [who, step])).toEqual(
        ["location", "branding", "plan"].map((step) => [{ userId, orgId }, step]),
      );
      expect(funnel.trackOnboardingCompleted).toHaveBeenCalledTimes(1);
    },
  );
});
