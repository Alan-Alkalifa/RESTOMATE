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
// The raw token exists in the email only: capture it instead of sending.
const sent: { to: string; token: string }[] = [];
vi.mock("./email", async (original) => ({
  ...(await original<typeof import("./email")>()),
  sendInvitationEmail: async (i: { to: string; token: string }) => {
    sent.push({ to: i.to, token: i.token });
    return { ok: true };
  },
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => jar.set(name, value),
  }),
}));

import { createOrganization, listLocations } from "../organization/actions";
import { acceptInvitation, inviteStaff, listMembers, setMemberLocations } from "./actions";

const run = Math.random().toString(36).slice(2, 8);
const password = `it-${run}-Password!`;
const emails = {
  owner: `it-sa-owner-${run}@example.com`,
  all: `it-sa-all-${run}@example.com`,
  list: `it-sa-list-${run}@example.com`,
};
const userIds: string[] = [];
const sessions: Record<string, unknown> = {};
let orgId = "";
let firstLocation = "";
let secondLocation = "";
let cashierRole = "";
let ref = "";

describe.skipIf(!enabled)("staff all-locations, end to end (local stack)", () => {
  const admin = enabled
    ? createSupabaseClient(URL_!, SERVICE!, { auth: { persistSession: false } })
    : (null as never);

  const actAs = (who: keyof typeof emails) => {
    jar.set(`sb-${ref}-auth-token`, JSON.stringify(sessions[who]));
  };
  const reach = async () => {
    const r = await listLocations({ orgId });
    if (!r.ok) throw new Error(r.error.code);
    return r.data.locations.map((l) => l.id).sort();
  };

  beforeAll(async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", URL_!);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", ANON!);
    vi.stubEnv("ARCJET_KEY", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", SERVICE!);
    ref = new URL(URL_!).hostname.split(".")[0];

    for (const [who, mail] of Object.entries(emails)) {
      const created = await admin.auth.admin.createUser({
        email: mail,
        password,
        email_confirm: true,
      });
      if (created.error) throw new Error(`createUser: ${created.error.code}`);
      userIds.push(created.data.user.id);
      const anon = createSupabaseClient(URL_!, ANON!, { auth: { persistSession: false } });
      const signIn = await anon.auth.signInWithPassword({ email: mail, password });
      if (signIn.error) throw new Error(`signIn: ${signIn.error.code}`);
      sessions[who] = signIn.data.session;
    }
    actAs("owner");
    const org = await createOrganization({ name: "IT SA", slug: `it-sa-${run}` });
    if (!org.ok) throw new Error(`createOrganization: ${org.error.code}`);
    orgId = org.data.orgId;
    const loc = await admin.from("locations").select("id").eq("org_id", orgId).single();
    if (loc.error) throw new Error("location");
    firstLocation = loc.data.id;
    const role = await admin
      .from("roles")
      .select("id")
      .eq("org_id", orgId)
      .eq("system_key", "cashier")
      .single();
    if (role.error) throw new Error("role");
    cashierRole = role.data.id;
    // Room for a second location and three staff, whatever the starting package says.
    const pkg = await admin
      .from("packages")
      .insert({ key: `it_sa_${run}`, name: "IT SA", max_locations: 5, max_staff: 10 })
      .select("id")
      .single();
    if (pkg.error) throw new Error(`package: ${pkg.error.message}`);
    const sub = await admin
      .from("subscriptions")
      .update({ package_id: pkg.data.id })
      .eq("org_id", orgId);
    if (sub.error) throw new Error("subscription");
  }, 90_000);

  afterAll(async () => {
    vi.unstubAllEnvs();
    if (orgId) await admin.from("organizations").delete().eq("id", orgId);
    await admin.from("packages").delete().eq("key", `it_sa_${run}`);
    for (const id of userIds) await admin.auth.admin.deleteUser(id);
  }, 60_000);

  const inviteAndAccept = async (who: "all" | "list", extra: Record<string, unknown>) => {
    actAs("owner");
    const invited = await inviteStaff({ orgId, email: emails[who], roleId: cashierRole, ...extra });
    if (!invited.ok) throw new Error(`invite: ${invited.error.code}`);
    const token = sent.find((s) => s.to === emails[who])!.token;
    actAs(who);
    const accepted = await acceptInvitation({ token });
    if (!accepted.ok) throw new Error(`accept: ${accepted.error.code}`);
  };

  it(
    "an all-locations invitee reaches a location created after they accepted; a list invitee does not",
    { timeout: 120_000 },
    async () => {
      await inviteAndAccept("all", { allLocations: true });
      await inviteAndAccept("list", { locationIds: [firstLocation] });

      actAs("all");
      expect(await reach()).toEqual([firstLocation]);

      // A location created later (the plan has room).
      const created = await admin
        .from("locations")
        .insert({ org_id: orgId, name: "Second" })
        .select("id")
        .single();
      if (created.error) throw new Error(`location: ${created.error.message}`);
      secondLocation = created.data.id;

      expect(await reach()).toEqual([firstLocation, secondLocation].sort());
      actAs("list");
      expect(await reach()).toEqual([firstLocation]);
    },
  );

  it(
    "the member list shows the flag; editing back to a list drops the new location; and back again",
    { timeout: 120_000 },
    async () => {
      actAs("owner");
      const row = async (mail: string) => {
        const r = await listMembers({ orgId });
        if (!r.ok) throw new Error(r.error.code);
        return r.data.members.find((m) => m.email === mail)!;
      };
      expect(await row(emails.all)).toMatchObject({ allLocations: true, locationIds: [] });
      expect(await row(emails.owner)).toMatchObject({ allLocations: true });
      expect(await row(emails.list)).toMatchObject({
        allLocations: false,
        locationIds: [firstLocation],
      });

      const memberId = (await row(emails.all)).memberId;
      // Both at once is refused.
      expect(
        await setMemberLocations({
          orgId,
          memberId,
          allLocations: true,
          locationIds: [firstLocation],
        }),
      ).toMatchObject({ error: { code: "validation" } });

      expect(
        await setMemberLocations({ orgId, memberId, locationIds: [firstLocation] }),
      ).toMatchObject({ ok: true });
      expect(await row(emails.all)).toMatchObject({
        allLocations: false,
        locationIds: [firstLocation],
      });
      actAs("all");
      expect(await reach()).toEqual([firstLocation]);

      actAs("owner");
      expect(await setMemberLocations({ orgId, memberId, allLocations: true })).toMatchObject({
        ok: true,
      });
      expect(await row(emails.all)).toMatchObject({ allLocations: true, locationIds: [] });
      actAs("all");
      expect(await reach()).toEqual([firstLocation, secondLocation].sort());
    },
  );
});
