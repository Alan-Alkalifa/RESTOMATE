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
