// End to end against the local Supabase stack (`pnpm db:start`): the real action, the real RPC and
// the real access layer. Skipped unless RESTOMATE_IT_SUPABASE_URL, RESTOMATE_IT_ANON_KEY and
// RESTOMATE_IT_SERVICE_ROLE_KEY are set (from `supabase status -o json`), so CI's unit job is not
// affected. Only Next's request APIs are stubbed: the signed-in user's session is the cookie.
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

import { createOrganization } from "../organization/actions";
import { createSampleData } from "./actions";

const run = Math.random().toString(36).slice(2, 8);
const email = `it-sample-${run}@example.com`;
const password = `it-${run}-Password!`;
let userId = "";
const orgs: Record<"en" | "id" | "small", string> = { en: "", id: "", small: "" };
const jar_ = jar;

describe.skipIf(!enabled)("sample data, end to end (local stack)", () => {
  const admin = enabled
    ? createSupabaseClient(URL_!, SERVICE!, { auth: { persistSession: false } })
    : (null as never);
  const pkgKeys = [`it_smp_big_${run}`, `it_smp_four_${run}`];

  const useOrg = async (which: keyof typeof orgs, tables: number) => {
    const pkg = await admin
      .from("packages")
      .select("id")
      .eq("key", tables > 6 ? pkgKeys[0] : pkgKeys[1])
      .single();
    if (pkg.error) throw new Error("package");
    const sub = await admin
      .from("subscriptions")
      .update({ package_id: pkg.data.id })
      .eq("org_id", orgs[which]);
    if (sub.error) throw new Error("subscription");
  };
  const count = async (table: string, org: string, extra: Record<string, unknown> = {}) => {
    let q = admin.from(table).select("*", { count: "exact", head: true }).eq("org_id", org);
    for (const [k, v] of Object.entries(extra)) q = q.eq(k, v as string);
    const { count: n, error } = await q;
    if (error) throw new Error(`${table}: ${error.message}`);
    return n ?? 0;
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
    jar_.set(`sb-${ref}-auth-token`, JSON.stringify(signIn.data.session));

    for (const which of ["en", "id", "small"] as const) {
      const org = await createOrganization({
        name: `IT Sample ${which}`,
        slug: `it-smp-${which}-${run}`,
      });
      if (!org.ok) throw new Error(`createOrganization: ${org.error.code}`);
      orgs[which] = org.data.orgId;
    }
    const pkgs = await admin.from("packages").insert([
      { key: pkgKeys[0], name: "IT big", max_locations: 5, max_staff: 10, max_tables: 20 },
      { key: pkgKeys[1], name: "IT four", max_locations: 5, max_staff: 10, max_tables: 4 },
    ]);
    if (pkgs.error) throw new Error(`packages: ${pkgs.error.message}`);
    await useOrg("en", 20);
    await useOrg("id", 20);
    await useOrg("small", 4);
  }, 90_000);

  afterAll(async () => {
    vi.unstubAllEnvs();
    for (const id of Object.values(orgs))
      if (id) await admin.from("organizations").delete().eq("id", id);
    await admin.from("packages").delete().in("key", pkgKeys);
    if (userId) await admin.auth.admin.deleteUser(userId);
  }, 60_000);

  it(
    "makes the menu and six tables once, in English; a second call changes nothing",
    { timeout: 60_000 },
    async () => {
      const first = await createSampleData({ orgId: orgs.en, language: "en" });
      expect(first).toEqual({
        ok: true,
        data: { alreadyDone: false, itemsCreated: 5, tablesRequested: 6, tablesCreated: 6 },
      });
      const names = await admin.from("menu_items").select("name").eq("org_id", orgs.en);
      expect((names.data ?? []).map((r) => r.name).sort()).toEqual([
        "Chicken satay",
        "Fried noodles (Mie Goreng)",
        "Fried rice (Nasi Goreng)",
        "Milk coffee",
        "Sweet iced tea",
      ]);
      expect(await count("tables", orgs.en, { is_active: true })).toBe(6);

      const again = await createSampleData({ orgId: orgs.en, language: "id" });
      expect(again).toEqual({
        ok: true,
        data: { alreadyDone: true, itemsCreated: 0, tablesRequested: 6, tablesCreated: 0 },
      });
      expect(await count("menu_items", orgs.en)).toBe(5);
      expect(await count("tables", orgs.en)).toBe(6);
      expect(await count("sample_data_runs", orgs.en)).toBe(1);
    },
  );

  it(
    "makes Indonesian names for another organization, and leaves the first alone",
    { timeout: 60_000 },
    async () => {
      expect(await createSampleData({ orgId: orgs.id, language: "id" })).toMatchObject({
        ok: true,
        data: { alreadyDone: false, tablesCreated: 6 },
      });
      const items = await admin.from("menu_items").select("name").eq("org_id", orgs.id);
      expect((items.data ?? []).map((r) => r.name).sort()).toEqual([
        "Es Teh Manis",
        "Kopi Susu",
        "Mie Goreng",
        "Nasi Goreng",
        "Sate Ayam",
      ]);
      const area = await admin.from("areas").select("name").eq("org_id", orgs.id);
      expect((area.data ?? []).map((a) => a.name)).toEqual(["Dalam ruangan"]);
      // Isolation: each organization has exactly its own five items and six tables.
      expect(await count("menu_items", orgs.en)).toBe(5);
      expect(await count("menu_items", orgs.id)).toBe(5);
      expect(await count("tables", orgs.en)).toBe(6);
      expect(await count("tables", orgs.id)).toBe(6);
    },
  );

  it(
    "respects max_tables: four tables on a plan of four, and it says so; the menu is still made",
    { timeout: 60_000 },
    async () => {
      expect(await createSampleData({ orgId: orgs.small, language: "en" })).toEqual({
        ok: true,
        data: { alreadyDone: false, itemsCreated: 5, tablesRequested: 6, tablesCreated: 4 },
      });
      expect(await count("tables", orgs.small, { is_active: true })).toBe(4);
      expect(await count("menu_items", orgs.small)).toBe(5);
    },
  );
});
