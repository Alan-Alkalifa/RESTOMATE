// End to end against the local Supabase stack (`pnpm db:start`): the real create and invite actions,
// database and access layer. Skipped unless RESTOMATE_IT_SUPABASE_URL, RESTOMATE_IT_ANON_KEY and
// RESTOMATE_IT_SERVICE_ROLE_KEY are set. Only Next's request APIs are stubbed.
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
import { inviteStaff, revokeInvitation } from "../staff/actions";
import { createArea, createTable } from "../venue/actions";
import { getSetupProgress } from "./setup-progress";

const run = Math.random().toString(36).slice(2, 8);
const password = `it-${run}-Password!`;
const users: string[] = [];
const orgs: string[] = [];

describe.skipIf(!enabled)("setup progress, end to end (local stack)", () => {
  const admin = enabled
    ? createSupabaseClient(URL_!, SERVICE!, { auth: { persistSession: false } })
    : (null as never);

  /** A new user with a restaurant, left signed in. */
  async function owner(name: string) {
    const email = `it-setup-${name}-${run}@example.com`;
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (created.error) throw new Error(`createUser: ${created.error.code}`);
    users.push(created.data.user.id);
    const anon = createSupabaseClient(URL_!, ANON!, { auth: { persistSession: false } });
    const signIn = await anon.auth.signInWithPassword({ email, password });
    if (signIn.error) throw new Error(`signIn: ${signIn.error.code}`);
    jar.clear();
    const ref = new URL(URL_!).hostname.split(".")[0];
    jar.set(`sb-${ref}-auth-token`, JSON.stringify(signIn.data.session));
    const org = await createOrganization({ name, slug: `it-setup-${name}-${run}` });
    if (!org.ok) throw new Error(`createOrganization: ${org.error.code}`);
    orgs.push(org.data.orgId);
    return org.data.orgId;
  }

  beforeAll(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", URL_!);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", ANON!);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", SERVICE!);
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://app.localhost:3000");
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "localhost:3000");
    vi.stubEnv("EMAIL_DELIVERY", "log");
    vi.stubEnv("EMAIL_FROM", "Restomate <no-reply@example.com>");
    vi.stubEnv("ARCJET_KEY", "");
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    for (const id of orgs) await admin.from("organizations").delete().eq("id", id);
    for (const id of users) await admin.auth.admin.deleteUser(id);
  }, 60_000);

  it(
    "a sellable item and an active table mark menu, tables and QR codes done, for that org only",
    { timeout: 120_000 },
    async () => {
      const other = await owner("venue-other");
      const otherJar = [...jar];
      const mine = await owner("venue");
      const mineJar = [...jar];
      const read = async (orgId: string) => {
        const result = await getSetupProgress(orgId);
        if (!result.ok) throw new Error(result.error.code);
        return result.data;
      };
      const done = async (orgId: string) =>
        (await read(orgId)).items.filter((i) => i.done).map((i) => i.key);

      expect((await read(mine)).items.map((i) => [i.key, i.available, i.done])).toEqual([
        ["menu", true, false],
        ["tables", true, false],
        ["qr_codes", true, false],
        ["invite_staff", true, false],
        ["test_order", false, false],
      ]);

      const insert = async (table: string, row: object) => {
        const { data, error } = await admin.from(table).insert(row).select("id").single();
        if (error) throw new Error(`${table}: ${error.code}`);
        return data.id as string;
      };
      const categoryId = await insert("menu_categories", {
        org_id: mine,
        name: "Mains",
        is_active: false,
      });
      const item = { org_id: mine, category_id: categoryId, price: 1000 };
      await insert("menu_items", { ...item, name: "Draft", is_published: false });
      await insert("menu_items", { ...item, name: "Published", is_published: true });
      expect(await done(mine)).toEqual([]); // the category is inactive
      const activated = await admin
        .from("menu_categories")
        .update({ is_active: true })
        .eq("id", categoryId);
      expect(activated.error).toBeNull();
      expect(await done(mine)).toEqual(["menu"]);

      // Tables are written through their functions only, as the signed-in owner.
      const { data: location } = await admin
        .from("locations")
        .select("id")
        .eq("org_id", mine)
        .single();
      const venue = { orgId: mine, locationId: location!.id };
      const area = await createArea({ ...venue, name: "Hall" });
      if (!area.ok) throw new Error(`createArea: ${area.error.code}`);
      const table = await createTable({
        ...venue,
        areaId: area.data.areaId,
        label: "1",
        capacity: 2,
      });
      if (!table.ok) throw new Error(`createTable: ${table.error.code}`);
      expect(await done(mine)).toEqual(["menu", "tables", "qr_codes"]);

      const { data: role } = await admin
        .from("roles")
        .select("id")
        .eq("org_id", mine)
        .eq("system_key", "cashier")
        .single();
      const invitation = await inviteStaff({
        orgId: mine,
        email: `it-setup-venue-cashier-${run}@example.com`,
        roleId: role!.id,
        allLocations: true,
      });
      if (!invitation.ok) throw new Error(`inviteStaff: ${invitation.error.code}`);
      expect((await read(mine)).complete).toBe(true);

      jar.clear();
      for (const [name, value] of otherJar) jar.set(name, value);
      expect(await done(other)).toEqual([]);
      jar.clear();
      for (const [name, value] of mineJar) jar.set(name, value);
    },
  );

  it(
    "an invitation marks the item done, a revoke undoes it, another org is refused",
    { timeout: 120_000 },
    async () => {
      const other = await owner("other");
      const mine = await owner("mine");
      const invited = async () => {
        const result = await getSetupProgress(mine);
        if (!result.ok) throw new Error(result.error.code);
        return result.data.items.find((i) => i.key === "invite_staff")?.done;
      };
      expect(await invited()).toBe(false);

      const { data: role } = await admin
        .from("roles")
        .select("id")
        .eq("org_id", mine)
        .eq("system_key", "cashier")
        .single();
      const invitation = await inviteStaff({
        orgId: mine,
        email: `it-setup-cashier-${run}@example.com`,
        roleId: role!.id,
        allLocations: true,
      });
      if (!invitation.ok) throw new Error(`inviteStaff: ${invitation.error.code}`);
      expect(await invited()).toBe(true);

      await revokeInvitation({ orgId: mine, invitationId: invitation.data.invitationId });
      expect(await invited()).toBe(false);

      expect(await getSetupProgress(other)).toEqual({
        ok: false,
        error: { code: "no_membership" },
      });
    },
  );
});
