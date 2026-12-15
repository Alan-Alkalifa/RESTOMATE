// End to end against the local Supabase stack (`pnpm db:start`): the real actions, database
// functions, RLS and access layer. Skipped unless RESTOMATE_IT_SUPABASE_URL, RESTOMATE_IT_ANON_KEY
// and RESTOMATE_IT_SERVICE_ROLE_KEY are set (from `supabase status -o json`). No API role may write
// orders and the POS actions don't exist yet, so orders are seeded with psql in the database
// container (RESTOMATE_IT_DB_CONTAINER).
import { execFileSync } from "node:child_process";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const URL_ = process.env.RESTOMATE_IT_SUPABASE_URL;
const ANON = process.env.RESTOMATE_IT_ANON_KEY;
const SERVICE = process.env.RESTOMATE_IT_SERVICE_ROLE_KEY;
const CONTAINER = process.env.RESTOMATE_IT_DB_CONTAINER ?? "supabase_db_restomate";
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
import { cancelBill, createBill, getBill } from "./actions";

const run = Math.random().toString(36).slice(2, 8);
const email = `it-bill-${run}@example.com`;
const password = `it-${run}-Password!`;
let userId = "";
let orgId = "";
let locationId = "";

const sql = (query: string) =>
  execFileSync(
    "docker",
    ["exec", "-i", CONTAINER, "psql", "-U", "postgres", "-qtA", "-v", "ON_ERROR_STOP=1"],
    { input: query, encoding: "utf8" },
  ).trim();

/** [quantity, unit price, modifier deltas, tax bps] */
type Line = [number, number, number[], number];

/** A sent takeaway order. Returns what createBill takes. */
function seedOrder(org: string, location: string, lines: Line[]) {
  const id = crypto.randomUUID();
  const statements = [
    `insert into public.orders (id, org_id, location_id, channel)
     values ('${id}', '${org}', '${location}', 'takeaway')`,
  ];
  lines.forEach(([qty, price, deltas, taxBps], i) => {
    const item = crypto.randomUUID();
    statements.push(`insert into public.order_items
      (id, org_id, location_id, order_id, menu_item_id, item_name, qty, unit_price, tax_bps,
       sort_order)
      values ('${item}', '${org}', '${location}', '${id}', gen_random_uuid(), 'Item ${i}', ${qty},
       ${price}, ${taxBps}, ${i})`);
    for (const delta of deltas) {
      statements.push(`insert into public.order_item_modifiers
        (org_id, location_id, order_item_id, modifier_id, name, price_delta)
        values ('${org}', '${location}', '${item}', gen_random_uuid(), 'Extra', ${delta})`);
    }
  });
  statements.push(`update public.order_items set sent_at = now() where order_id = '${id}'`);
  sql(`begin;\n${statements.join(";\n")};\ncommit;`);
  return { id, version: 1 };
}

const E1: Line[] = [[2, 25_000, [5000], 1000]];
const E9: Line[] = [
  [1, 40_000, [], 1000],
  [1, 20_000, [], 1100],
];
const PLAIN: Line[] = [[2, 30_000, [], 1000]];

// The examples of docs/contracts/bills.md without discounts (those come with M3-BE-10):
// [name, lines, service bps, tax on service, tax inclusive, service charge, tax, total]
const examples: [string, Line[], number, boolean, boolean, number, number, number][] = [
  ["E1", E1, 500, true, false, 3000, 6300, 69_300],
  ["E2", [[1, 10_010, [], 1000]], 500, true, false, 501, 1051, 11_562],
  ["E3", [[1, 10_005, [], 1000]], 0, true, false, 0, 1001, 11_006],
  ["E9", E9, 500, true, false, 3000, 6510, 69_510],
  ["E11", [[3, 18_000, [3000, 2000], 1000]], 0, true, false, 0, 6900, 75_900],
  ["F1", PLAIN, 500, true, false, 3000, 6300, 69_300],
  ["F2", PLAIN, 500, false, false, 3000, 6000, 69_000],
  ["F3", PLAIN, 500, true, true, 3000, 5727, 63_000],
  ["F4", PLAIN, 500, false, true, 3000, 5455, 63_000],
  ["F5", E9, 500, true, false, 3000, 6510, 69_510],
  ["F6", E9, 500, false, false, 3000, 6200, 69_200],
  ["F7", E9, 500, true, true, 3000, 5899, 63_000],
  ["F8", E9, 500, false, true, 3000, 5618, 63_000],
];

describe.skipIf(!enabled)("bill actions, end to end (local stack)", () => {
  const admin = enabled
    ? createSupabaseClient(URL_!, SERVICE!, { auth: { persistSession: false } })
    : (null as never);

  beforeAll(async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", URL_!);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", ANON!);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", SERVICE!);
    vi.stubEnv("ARCJET_KEY", "");

    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (created.error) throw new Error(`createUser: ${created.error.code}`);
    userId = created.data.user.id;
    const anon = createSupabaseClient(URL_!, ANON!, { auth: { persistSession: false } });
    const signIn = await anon.auth.signInWithPassword({ email, password });
    if (signIn.error) throw new Error(`signIn: ${signIn.error.code}`);
    const ref = new URL(URL_!).hostname.split(".")[0];
    jar.set(`sb-${ref}-auth-token`, JSON.stringify(signIn.data.session));

    const org = await createOrganization({ name: "IT Bills", slug: `it-bill-${run}` });
    if (!org.ok) throw new Error(`createOrganization: ${org.error.code}`);
    orgId = org.data.orgId;
    const location = await admin.from("locations").select("id").eq("org_id", orgId).single();
    if (location.error) throw new Error("location");
    locationId = location.data.id;
  }, 60_000);

  afterAll(async () => {
    vi.unstubAllEnvs();
    if (orgId) await admin.from("organizations").update({ status: "suspended" }).eq("id", orgId);
    if (userId) await admin.auth.admin.deleteUser(userId);
  }, 60_000);

  it.each(examples)(
    "%s is stored as lib/money computes it",
    async (_, lines, sc, onService, inclusive, serviceCharge, tax, total) => {
      // The service role may not update a location's tax columns directly.
      sql(`update public.locations set service_charge_bps = ${sc}, tax_on_service = ${onService},
        tax_inclusive = ${inclusive} where id = '${locationId}'`);
      const order = seedOrder(orgId, locationId, lines);

      const made = await createBill({ orgId, locationId, orders: [order] });
      if (!made.ok) throw new Error(JSON.stringify(made.error));
      const bill = await getBill({ orgId, billId: made.data.id });
      expect(bill).toMatchObject({ ok: true, data: { serviceCharge, tax, total } });
    },
    60_000,
  );

  it("locks the order, refuses a second bill, and frees it on cancel", async () => {
    const order = seedOrder(orgId, locationId, E1);
    const made = await createBill({ orgId, locationId, orders: [order] });
    if (!made.ok) throw new Error(made.error.code);

    const again = await createBill({ orgId, locationId, orders: [order] });
    expect(again).toMatchObject({ error: { fieldErrors: { form: ["bill.order.billed"] } } });
    const found = await getBill({ orgId, orderId: order.id });
    expect(found).toMatchObject({ ok: true, data: { id: made.data.id, orderIds: [order.id] } });

    const cancelled = await cancelBill({ orgId, billId: made.data.id, version: 1 });
    expect(cancelled.ok).toBe(true);
    expect(await getBill({ orgId, orderId: order.id })).toMatchObject({
      error: { code: "not_found" },
    });
    // Locking and unlocking raised the order's version twice.
    const stale = await createBill({ orgId, locationId, orders: [order] });
    expect(stale).toMatchObject({ error: { fieldErrors: { form: ["bill.stale"] } } });
    const rebilled = await createBill({ orgId, locationId, orders: [{ ...order, version: 3 }] });
    expect(rebilled.ok).toBe(true);
  }, 60_000);

  it("refuses another organization's order", async () => {
    const other = sql(`insert into public.organizations (name, slug)
      values ('Other', 'it-bill-other-${run}') returning id`);
    // A location needs a subscription (plan limit).
    sql(`insert into public.subscriptions (org_id, package_id, status)
      select '${other}', package_id, 'active' from public.subscriptions where org_id = '${orgId}'`);
    const where = sql(`insert into public.locations (org_id, name)
      values ('${other}', 'Far') returning id`);
    const order = seedOrder(other, where, E1);

    const made = await createBill({ orgId, locationId, orders: [order] });
    expect(made).toMatchObject({ error: { code: "not_found" } });
    expect(sql(`select locked_for_billing from public.orders where id = '${order.id}'`)).toBe("f");
  }, 60_000);
});
