import { spawn } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { submitLogin } from "./support/login";
import { pngBytes, sql } from "./support/onboarding";
import { accessToken, createOrganizationAs, createUser, unique } from "./support/users";

// M2-QA-01 (MVA-T26). What pgTAP cannot show: two real database sessions racing for the same venue, the
// Storage API of the menu-images bucket, and another restaurant's venue and menu pages.

const url = () => process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
const anon = () =>
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
  "";

type Venue = {
  email: string;
  userId: string;
  slug: string;
  orgId: string;
  main: string;
  second: string;
  areas: string[];
  itemId: string;
};

/** A restaurant on the growth plan with two locations; `tag` names everything that must not leak. */
async function venue(tag: string): Promise<Venue> {
  const email = `${unique("m2iso")}@example.test`;
  const slug = unique("qa-m2iso");
  const { id: userId } = await createUser(email);
  await createOrganizationAs(email, `${tag} Cafe`, slug);
  const orgId = sql(`select id from public.organizations where slug = '${slug}'`);
  sql(
    `update public.subscriptions set package_id = (select id from public.packages where key = 'growth') where org_id = '${orgId}'`,
  );
  const main = sql(`select id from public.locations where org_id = '${orgId}'`);
  const second = sql(
    `with l as (insert into public.locations (org_id, name) values ('${orgId}', '${tag} Annex') returning id) select id from l`,
  ).split("\n")[0];
  const areas = [0, 1, 2].map(
    (n) =>
      sql(
        `insert into public.areas (org_id, location_id, name, sort_order) values ('${orgId}', '${main}', '${tag} hall ${n}', ${n}) returning id`,
      ).split("\n")[0],
  );
  sql(
    `insert into public.areas (org_id, location_id, name, sort_order) values ('${orgId}', '${second}', '${tag} annex hall', 0)`,
  );
  const category = sql(
    `insert into public.menu_categories (org_id, name) values ('${orgId}', '${tag} mains') returning id`,
  ).split("\n")[0];
  const itemId = sql(
    `insert into public.menu_items (org_id, category_id, name, price) values ('${orgId}', '${category}', '${tag} secret dish', 1000) returning id`,
  ).split("\n")[0];
  return { email, userId, slug, orgId, main, second, areas, itemId };
}

/** One psql process: its own database session, signed in as `userId`, running `body` in one transaction. */
function session(userId: string, body: string) {
  const child = spawn("docker", [
    "exec",
    "-i",
    "supabase_db_restomate",
    "psql",
    "-U",
    "postgres",
    "-At",
    "-v",
    "ON_ERROR_STOP=1",
  ]);
  let out = "";
  let markHeld: () => void = () => {};
  const held = new Promise<void>((resolve) => (markHeld = resolve));
  const collect = (chunk: Buffer) => {
    out += chunk.toString();
    if (out.includes("HELD")) markHeld();
  };
  child.stdout.on("data", collect);
  child.stderr.on("data", collect);
  const done = new Promise<{ code: number | null; out: string; ms: number }>((resolve) => {
    const start = Date.now();
    child.on("close", (code) => {
      markHeld();
      resolve({ code, out, ms: Date.now() - start });
    });
  });
  child.stdin.end(
    `begin;
select set_config('request.jwt.claims', '{"sub":"${userId}","role":"authenticated"}', true);
set local role authenticated;
${body}
commit;
`,
  );
  return { held, done };
}

/**
 * The first session runs `first` and keeps its transaction open for 3 s; the second then runs `second`. The
 * second one's duration shows that it really waited for the first, so the two did overlap.
 */
async function race(userId: string, first: string, second: string) {
  const a = session(userId, `${first}\n\\echo HELD\nselect pg_sleep(3);`);
  await a.held;
  const b = session(userId, second);
  const [ra, rb] = await Promise.all([a.done, b.done]);
  expect(ra.code, ra.out).toBe(0);
  expect(rb.ms, `the second session did not wait for the first: ${rb.out}`).toBeGreaterThan(1500);
  return rb;
}

const areaOrder = (location: string) =>
  sql(
    `select string_agg(id::text || ':' || sort_order, ',' order by sort_order) from public.areas where location_id = '${location}'`,
  );
const activeTables = (org: string) =>
  Number(sql(`select count(*) from public.tables where org_id = '${org}' and is_active`));

test("two reorder_areas calls at once leave a gap-free, duplicate-free order", async () => {
  const v = await venue("Race");
  const [a, b, c] = v.areas;
  const reorder = (ids: string[]) =>
    `select public.reorder_areas('${v.main}', array['${ids.join("','")}']::uuid[]);`;
  const second = await race(v.userId, reorder([c, b, a]), reorder([b, a, c]));
  expect(second.code, second.out).toBe(0);
  expect(areaOrder(v.main), "the later call wins, whole").toBe(`${b}:0,${a}:1,${c}:2`);
});

test("a new area added while another session reorders does not break the order", async () => {
  const v = await venue("Grow");
  const [a, b, c] = v.areas;
  const second = await race(
    v.userId,
    `select public.reorder_areas('${v.main}', array['${c}','${b}','${a}']::uuid[]);`,
    `select public.create_area('${v.main}', 'Late');`,
  );
  expect(second.code, second.out).toBe(0);
  expect(
    sql(
      `select string_agg(sort_order::text, ',' order by sort_order) from public.areas where location_id = '${v.main}'`,
    ),
  ).toBe("0,1,2,3");
});

test("two table inserts at the max_tables edge leave the count at the limit", async () => {
  const v = await venue("Edge");
  const annex = sql(`select id from public.areas where location_id = '${v.second}'`);
  const limit = Number(sql(`select max_tables from public.packages where key = 'growth'`));
  expect(limit, "the growth plan limits tables").toBeGreaterThan(1);
  // Fill to one below the limit.
  sql(
    `insert into public.tables (org_id, location_id, area_id, label, capacity) select '${v.orgId}', '${v.main}', '${v.areas[0]}', 'T' || n, 2 from generate_series(1, ${limit - 1}) n`,
  );
  // Different locations, so only the organization-wide lock can serialize them.
  const second = await race(
    v.userId,
    `select public.create_table('${v.main}', '${v.areas[0]}', 'A', 2);`,
    `select public.create_table('${v.second}', '${annex}', 'B', 2);`,
  );
  expect(second.code, second.out).not.toBe(0);
  expect(second.out).toContain("PLAN_LIMIT:tables");
  expect(activeTables(v.orgId)).toBe(limit);

  // The same edge through reactivation: free one slot, then reactivate against a create.
  const spare = sql(
    `update public.tables set is_active = false where org_id = '${v.orgId}' and label = 'T1' returning id`,
  ).split("\n")[0];
  sql(
    `update public.tables set is_active = false where org_id = '${v.orgId}' and label = 'T2' returning id`,
  );
  sql(
    `insert into public.tables (org_id, location_id, area_id, label, capacity) values ('${v.orgId}', '${v.main}', '${v.areas[0]}', 'C', 2)`,
  );
  const third = await race(
    v.userId,
    `select public.set_table_active('${v.main}', '${spare}', true);`,
    `select public.create_table('${v.second}', '${annex}', 'D', 2);`,
  );
  expect(third.out).toContain("PLAN_LIMIT:tables");
  expect(activeTables(v.orgId)).toBe(limit);
});

test("two new locations at the max_locations edge leave the count at the limit", async () => {
  const v = await venue("Sites");
  const limit = Number(sql(`select max_locations from public.packages where key = 'growth'`));
  const count = () =>
    Number(sql(`select count(*) from public.locations where org_id = '${v.orgId}' and is_active`));
  for (let n = count(); n < limit - 1; n += 1) {
    sql(`insert into public.locations (org_id, name) values ('${v.orgId}', 'Extra ${n}')`);
  }
  const second = await race(
    v.userId,
    `select public.create_location('${v.orgId}', 'Last one');`,
    `select public.create_location('${v.orgId}', 'One too many');`,
  );
  expect(second.out).toContain("PLAN_LIMIT:locations");
  expect(count()).toBe(limit);
});

test("menu-images over the Storage API: another restaurant cannot add, replace or remove a file", async () => {
  const a = await venue("Mine");
  const b = await venue("Theirs");
  const [ta, tb] = [await accessToken(a.email), await accessToken(b.email)];
  const call = (token: string, method: string, path: string, body?: Uint8Array<ArrayBuffer>) =>
    fetch(`${url()}/storage/v1/object/${path}`, {
      method,
      headers: {
        apikey: anon(),
        authorization: `Bearer ${token}`,
        ...(body ? { "content-type": "image/png", "x-upsert": "true" } : {}),
      },
      body,
    });
  const theirs = `menu-images/${b.orgId}/${b.itemId}/dish.png`;
  const png = new Uint8Array(pngBytes("theirs"));
  expect((await call(tb, "POST", theirs, png)).status, "control: B uploads its own").toBe(200);

  for (const [what, token] of [
    ["restaurant A", ta],
    ["anonymous", anon()],
  ] as const) {
    const add = `menu-images/${b.orgId}/${b.itemId}/intruder.png`;
    expect((await call(token, "POST", add, new Uint8Array(pngBytes()))).ok, `${what} adds`).toBe(
      false,
    );
    expect(
      (await call(token, "POST", theirs, new Uint8Array(pngBytes("x")))).ok,
      `${what} replaces`,
    ).toBe(false);
    expect(
      (await call(token, "PUT", theirs, new Uint8Array(pngBytes("x")))).ok,
      `${what} updates`,
    ).toBe(false);
    await call(token, "DELETE", theirs);
  }
  // A's own folder with B's item: the item is not A's.
  const crossed = `menu-images/${a.orgId}/${b.itemId}/dish.png`;
  expect((await call(ta, "POST", crossed, png)).ok, "A uploads for B's item").toBe(false);

  expect(
    sql(
      `select string_agg(name, ',') from storage.objects where bucket_id = 'menu-images' and name like '${b.orgId}/%'`,
    ),
  ).toBe(`${b.orgId}/${b.itemId}/dish.png`);
  const stored = await fetch(`${url()}/storage/v1/object/public/${theirs}`);
  expect(
    Buffer.from(await stored.arrayBuffer()).equals(Buffer.from(png)),
    "B's file is untouched",
  ).toBe(true);
});

/** Opens `path` and returns the page's visible text once the screen has settled. */
async function shown(page: Page, path: string): Promise<string> {
  await page.goto(path, { timeout: 90_000 });
  await expect(page.locator("h1, main h2").first()).toBeVisible({ timeout: 90_000 }); // not-found has no main
  await page.waitForLoadState("networkidle");
  return page.locator("body").innerText();
}

const VENUE_PAGES = [
  "venue",
  "venue/floor",
  "venue/qr",
  "venue/stations",
  "menu",
  "menu/availability",
];

test("another restaurant's venue and menu never show, by its address or by its ids in ours", async ({
  page,
}) => {
  test.setTimeout(360_000);
  const mine = await venue("Ours");
  const theirs = await venue("Secret");
  await page.goto("/login");
  await submitLogin(page, mine.email, /\/app/, "sign in");

  for (const path of [...VENUE_PAGES, `menu/items/${theirs.itemId}`]) {
    const text = await shown(page, `/app/${theirs.slug}/${path}`);
    expect(text, `/app/<theirs>/${path}`).not.toContain("Secret");
  }
  for (const path of VENUE_PAGES) {
    const text = await shown(page, `/app/${mine.slug}/${path}?location=${theirs.main}`);
    expect(text, `their location id on our ${path}`).not.toContain("Secret");
  }
  const editor = await shown(page, `/app/${mine.slug}/menu/items/${theirs.itemId}`);
  expect(editor, "their item id in our editor").not.toContain("Secret");
  // Control: the same screens do show our own names.
  expect(await shown(page, `/app/${mine.slug}/venue`)).toContain("Ours hall 0");
});

test("a member of one location sees nothing of the other one's venue", async ({ page }) => {
  test.setTimeout(360_000);
  const v = await venue("Split");
  const email = `${unique("m2lead")}@example.test`;
  const { id } = await createUser(email);
  sql(`insert into public.roles (org_id, name) values ('${v.orgId}', 'Venue lead')`);
  sql(
    `insert into public.role_permissions (org_id, role_id, permission_key) select r.org_id, r.id, p.key from public.roles r, public.permissions p where r.org_id = '${v.orgId}' and r.name = 'Venue lead' and p.key in ('menu.manage','tables.manage','tables.view','kitchen.view')`,
  );
  sql(
    `insert into public.organization_members (org_id, user_id, role_id) select org_id, '${id}', id from public.roles where org_id = '${v.orgId}' and name = 'Venue lead'`,
  );
  sql(
    `insert into public.location_staff (member_id, location_id, org_id) select id, '${v.main}', org_id from public.organization_members where user_id = '${id}'`,
  );
  await page.goto("/login");
  await submitLogin(page, email, /\/app/, "sign in");

  expect(await shown(page, `/app/${v.slug}/venue`), "control: own location").toContain(
    "Split hall 0",
  );
  for (const path of VENUE_PAGES) {
    const text = await shown(page, `/app/${v.slug}/${path}?location=${v.second}`);
    expect(text, `${path}?location=<the other one>`).not.toMatch(/Split annex hall|Split Annex/);
  }
});
