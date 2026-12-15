import { expect, type Locator, type Page } from "@playwright/test";
import { submitLogin } from "./login";
import { sql } from "./onboarding";
import { createOrganizationAs, createUser, unique } from "./users";

// Shared by the M2 menu tests (MVA-T28).

/** A restaurant on the growth plan, with the owner signed in on `page`. */
export async function restaurant(page: Page) {
  const email = `${unique("m2menu")}@example.test`;
  const slug = unique("qa-menu");
  await createUser(email);
  await createOrganizationAs(email, "QA Menu Cafe", slug);
  const orgId = sql(`select id from public.organizations where slug = '${slug}'`);
  sql(
    `update public.subscriptions set package_id = (select id from public.packages where key = 'growth') where org_id = '${orgId}'`,
  );
  const main = sql(`select id from public.locations where org_id = '${orgId}'`);
  await signIn(page, email);
  return { email, slug, orgId, main };
}

export async function signIn(page: Page, email: string) {
  await page.goto("/login", { timeout: 120_000 });
  await submitLogin(page, email, /\/app/, "owner sign in");
}

/** A category with published items, written directly: the screens have their own test. */
export function seedItems(orgId: string, category: string, names: string[], order = 0) {
  sql(
    `insert into public.menu_categories (org_id, name, sort_order) values ('${orgId}', '${category}', ${order})`,
  );
  names.forEach((name, i) => {
    sql(
      `insert into public.menu_items (org_id, category_id, name, price, is_published, sort_order)
       select '${orgId}', id, '${name}', ${20_000 + i * 1000}, true, ${i}
       from public.menu_categories where org_id = '${orgId}' and name = '${category}'`,
    );
  });
}

export async function go(page: Page, path: string, heading: string) {
  await page.goto(path, { timeout: 120_000 });
  await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible({
    timeout: 90_000,
  });
}

/** Clicks until the dialog is up: the first click can land before the button is hydrated. */
export async function openDialog(page: Page, button: Locator) {
  await expect(async () => {
    if (!(await page.getByRole("dialog").isVisible())) await button.click({ timeout: 5_000 });
    await expect(page.getByRole("dialog")).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 90_000 });
  return page.getByRole("dialog");
}

/** A drag by finger on a touch project, by mouse otherwise, from `from` to the middle of `to`. */
export async function drag(page: Page, from: Locator, to: Locator, touch: boolean) {
  await to.scrollIntoViewIfNeeded();
  await from.scrollIntoViewIfNeeded();
  const centre = async (l: Locator) => {
    const box = (await l.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const a = await centre(from);
  const over = await centre(to);
  // Past the middle of the target: a row changes places only once the drag crosses it.
  const b = { x: over.x, y: over.y + (over.y > a.y ? 25 : -25) };
  const at = (i: number) => ({ x: a.x + ((b.x - a.x) * i) / 10, y: a.y + ((b.y - a.y) * i) / 10 });
  if (!touch) {
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    for (let i = 1; i <= 10; i += 1) await page.mouse.move(at(i).x, at(i).y);
    await page.mouse.up();
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", p?: { x: number; y: number }) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: p ? [p] : [] });
  await send("touchStart", a);
  for (let i = 1; i <= 10; i += 1) await send("touchMove", at(i));
  await send("touchEnd");
  await cdp.detach();
}
