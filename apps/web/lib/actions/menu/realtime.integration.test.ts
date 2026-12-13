// End to end against the local Supabase stack (`pnpm db:start`): the real actions, database
// functions, RLS and access layer. Skipped unless RESTOMATE_IT_SUPABASE_URL, RESTOMATE_IT_ANON_KEY
// and RESTOMATE_IT_SERVICE_ROLE_KEY are set (from `supabase status -o json`). Only Next's request
// APIs are stubbed: the signed-in user's session is the cookie.
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const URL_ = process.env.RESTOMATE_IT_SUPABASE_URL;
const ANON = process.env.RESTOMATE_IT_ANON_KEY;
const SERVICE = process.env.RESTOMATE_IT_SERVICE_ROLE_KEY;
const enabled = Boolean(URL_ && ANON && SERVICE);

vi.mock("server-only", () => ({}));
const updated: string[] = [];
vi.mock("next/cache", () => ({
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
  updateTag: (tag: string) => updated.push(tag),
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

import { createOrganization } from "../organization/actions";
import { subscribeToMenu, type MenuChange } from "../../supabase/menu-realtime";
import { saveCategory, saveMenuItem, setMenuOverride, setMenuSoldOut } from "./actions";

const run = Math.random().toString(36).slice(2, 8);
const email = `it-rt-${run}@example.com`;
const outEmail = `it-rt-out-${run}@example.com`;
const password = `it-${run}-Password!`;
let userId = "";
let outsiderId = "";
let orgId = "";
let locationId = "";
let itemId = "";

describe.skipIf(!enabled)("menu realtime, end to end (local stack)", () => {
  const admin = enabled
    ? createSupabaseClient(URL_!, SERVICE!, { auth: { persistSession: false } })
    : (null as never);
  const clients: { removeAllChannels: () => Promise<unknown> }[] = [];
  const signedIn = async (mail: string) => {
    const c = createSupabaseClient(URL_!, ANON!, { auth: { persistSession: false } });
    const r = await c.auth.signInWithPassword({ email: mail, password });
    if (r.error) throw new Error(`signIn: ${r.error.code}`);
    clients.push(c);
    return { client: c, session: r.data.session };
  };

  /** Resolves with the first change matching `want`, and how long it took. */
  const waitFor = (changes: { at: number; change: MenuChange }[], kind: string, since: number) =>
    new Promise<number>((resolve, reject) => {
      const t0 = Date.now();
      const tick = setInterval(() => {
        const hit = changes.find((c) => c.change.kind === kind && c.at >= since);
        if (hit) {
          clearInterval(tick);
          resolve(hit.at - since);
        } else if (Date.now() - t0 > 5000) {
          clearInterval(tick);
          reject(new Error(`no ${kind} change within 5s`));
        }
      }, 25);
    });

  beforeAll(async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", URL_!);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", ANON!);
    vi.stubEnv("ARCJET_KEY", "");

    for (const mail of [email, outEmail]) {
      const created = await admin.auth.admin.createUser({
        email: mail,
        password,
        email_confirm: true,
      });
      if (created.error) throw new Error(`createUser: ${created.error.code}`);
      if (mail === email) userId = created.data.user.id;
      else outsiderId = created.data.user.id;
    }
    const { session } = await signedIn(email);
    const ref = new URL(URL_!).hostname.split(".")[0];
    jar.set(`sb-${ref}-auth-token`, JSON.stringify(session));

    const org = await createOrganization({ name: "IT RT", slug: `it-rt-${run}` });
    if (!org.ok) throw new Error(`createOrganization: ${org.error.code}`);
    orgId = org.data.orgId;
    const location = await admin.from("locations").select("id").eq("org_id", orgId).single();
    if (location.error) throw new Error("location");
    locationId = location.data.id;

    const category = await saveCategory({ orgId, name: "Mains" });
    if (!category.ok) throw new Error(category.error.code);
    const item = await saveMenuItem({
      orgId,
      categoryId: category.data.id,
      name: "Satay",
      price: 20000,
      isPublished: true,
      variants: [{ name: "Regular", price: 20000, isDefault: true }],
    });
    if (!item.ok) throw new Error(item.error.code);
    itemId = item.data.id;
  }, 60_000);

  afterAll(async () => {
    vi.unstubAllEnvs();
    for (const c of clients) await c.removeAllChannels();
    if (orgId) await admin.from("organizations").delete().eq("id", orgId);
    for (const id of [userId, outsiderId]) if (id) await admin.auth.admin.deleteUser(id);
  }, 60_000);

  it(
    "a member sees a sold-out toggle and a price override within 2 seconds",
    { timeout: 60_000 },
    async () => {
      const { client } = await signedIn(email);
      const changes: { at: number; change: MenuChange }[] = [];
      const statuses: string[] = [];
      const sub = await subscribeToMenu(
        client,
        locationId,
        (change) => changes.push({ at: Date.now(), change }),
        (s) => statuses.push(s),
      );
      await vi.waitFor(() => expect(statuses).toContain("connected"), { timeout: 10_000 });

      const t1 = Date.now();
      expect(await setMenuSoldOut({ orgId, locationId, itemId })).toMatchObject({ ok: true });
      const soldOutMs = await waitFor(changes, "override", t1);
      expect(soldOutMs).toBeLessThan(2000);
      expect(changes.find((c) => c.at >= t1)?.change).toEqual({ kind: "override", id: itemId });

      const t2 = Date.now();
      expect(
        await setMenuOverride({ orgId, locationId, itemId, priceOverride: 22000 }),
      ).toMatchObject({ ok: true });
      const priceMs = await waitFor(changes, "override", t2);
      expect(priceMs).toBeLessThan(2000);

      // The payload is ids and a kind only.
      for (const c of changes) expect(Object.keys(c.change).sort()).toEqual(["id", "kind"]);
      console.info(`menu realtime latency: sold-out ${soldOutMs} ms, price ${priceMs} ms`);
      await sub.unsubscribe();
    },
  );

  it("a member of another organization cannot join the channel", { timeout: 60_000 }, async () => {
    const { client } = await signedIn(outEmail);
    const changes: MenuChange[] = [];
    const statuses: string[] = [];
    const sub = await subscribeToMenu(
      client,
      locationId,
      (c) => changes.push(c),
      (s) => statuses.push(s),
    );
    await vi.waitFor(() => expect(statuses.length).toBeGreaterThan(0), { timeout: 10_000 });
    expect(statuses).not.toContain("connected");

    await setMenuSoldOut({ orgId, locationId, itemId, soldOut: false });
    await new Promise((r) => setTimeout(r, 1500));
    expect(changes).toEqual([]);
    await sub.unsubscribe();
  });
});
