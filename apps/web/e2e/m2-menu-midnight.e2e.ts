import { expect, test, type Page } from "@playwright/test";
import { go, restaurant, seedItems } from "./support/menu";
import { sql } from "./support/onboarding";

// M2-QA-03 (MVA-T28): sold out ends at the location's own midnight.

const AHEAD = "Pacific/Kiritimati"; // UTC+14
const BEHIND = "Pacific/Pago_Pago"; // UTC-11, always a calendar day or more behind AHEAD

const today = (zone: string) => new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format();

/** Seconds until the next midnight in `zone`. */
function toMidnight(zone: string) {
  const [h, m, s] = new Intl.DateTimeFormat("en-GB", { timeZone: zone, timeStyle: "medium" })
    .format()
    .split(":")
    .map(Number);
  return 86_400 - (h! * 3600 + m! * 60 + s!);
}

async function twoLocations(page: Page, first: string, second: string) {
  const r = await restaurant(page);
  seedItems(r.orgId, "Food", ["Soto Ayam"]);
  sql(`update public.locations set timezone = '${first}' where id = '${r.main}'`);
  sql(
    `insert into public.locations (org_id, name, timezone, currency) values ('${r.orgId}', 'Harbour', '${second}', 'IDR')`,
  );
  const harbour = sql(
    `select id from public.locations where org_id = '${r.orgId}' and name = 'Harbour'`,
  );
  const open = async (on: Page, location: string) =>
    go(on, `/app/${r.slug}/menu/availability?location=${location}`, "Prices and sold out");
  return { ...r, harbour, open };
}

const soldOut = (page: Page) => page.getByText("Sold out today", { exact: true });
// The toggle's accessible name is "Sold out today: <item>"; its visible text says what it will do.
const toggle = (page: Page) => page.getByRole("button", { name: /^Sold out today:/ });

test("a stored sold-out date counts on the location's own calendar", async ({ page }) => {
  test.setTimeout(420_000);
  const r = await twoLocations(page, AHEAD, BEHIND);
  // The same date at both: today at the location ahead, a later or earlier day elsewhere.
  for (const location of [r.main, r.harbour])
    sql(
      `insert into public.location_menu_overrides (org_id, location_id, item_id, sold_out_on)
       select org_id, '${location}', id, '${today(AHEAD)}' from public.menu_items where org_id = '${r.orgId}'`,
    );
  await r.open(page, r.main);
  await expect(soldOut(page)).toHaveCount(1);
  await r.open(page, r.harbour);
  await expect(toggle(page)).toHaveText("Mark sold out");
  await expect(soldOut(page)).toHaveCount(0);
});

test("an open screen puts the item back on sale at the location's midnight, not before", async ({
  page,
  context,
}) => {
  const wait = Number(process.env.E2E_MIDNIGHT_WAIT_MIN ?? "6") * 60;
  const zone = Intl.supportedValuesOf("timeZone")
    .map((z) => ({ z, left: toMidnight(z) }))
    .filter(({ left }) => left > 100 && left < wait)
    .sort((a, b) => a.left - b.left)[0]?.z;
  test.skip(!zone, `no timezone reaches midnight within ${wait / 60} minutes of now`);
  test.setTimeout((wait + 600) * 1000);

  const other = toMidnight(BEHIND) > wait + 600 ? BEHIND : AHEAD;
  const r = await twoLocations(page, zone!, other);
  const harbour = await context.newPage();
  for (const [on, location] of [
    [page, r.main],
    [harbour, r.harbour],
  ] as const) {
    await r.open(on, location);
    await expect(async () => {
      if ((await toggle(on).getAttribute("aria-pressed")) === "false")
        await toggle(on).click({ timeout: 5_000 });
      await expect(soldOut(on)).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 90_000 });
  }
  const stored = () =>
    sql(
      `select string_agg(sold_out_on::text, ',' order by location_id) from public.location_menu_overrides where org_id = '${r.orgId}'`,
    );
  const before = stored();

  const midnight = Date.now() + toMidnight(zone!) * 1000;
  console.log(`zone ${zone}, midnight at ${new Date(midnight).toISOString()}`);
  await page.waitForTimeout(midnight - Date.now() - 5_000);
  await expect(soldOut(page), "5 s before midnight it is still sold out").toBeVisible();

  // Nobody touches the page: the screen's own timer must do it.
  await expect(soldOut(page)).toHaveCount(0, { timeout: 60_000 });
  const late = Date.now() - midnight;
  console.log(`back on sale ${late} ms after local midnight`);
  expect(late).toBeGreaterThan(-1_000);
  await expect(toggle(page)).toHaveText("Mark sold out");
  await expect(soldOut(harbour), "the other location keeps its own day").toBeVisible();
  expect(stored(), "nothing was written to do it").toBe(before);
});
