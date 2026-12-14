import { expect, test, type Page } from "@playwright/test";
import { submitLogin } from "./support/login";
import { sql } from "./support/onboarding";
import { createPlatformAdmin, removeAdmin } from "./support/platform";
import { unique } from "./support/users";

/**
 * BUG-022: browser back and forward show a kept page without asking the server. The plan editor and
 * the platform settings must still show, and save, what the server holds now.
 */

// A private plan and the text of a switched-off banner: no other test reads either.
const key = unique("fresh").replace(/-/g, "_").slice(0, 30);
let admin = "";
let adminId = "";
let planId = "";
let banner = "";

const price = () => sql(`select price_monthly from public.packages where key = '${key}'`);
const setPrice = (value: number) =>
  sql(`update public.packages set price_monthly = ${value} where key = '${key}'`);
const bannerText = () =>
  sql(
    `select value->'message'->>'en' from public.platform_settings where key = 'maintenance_banner'`,
  );
const setBannerText = (text: string) =>
  sql(
    `update public.platform_settings set value = jsonb_set(value, '{message,en}', '"${text}"') where key = 'maintenance_banner'`,
  );

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  admin = `${unique("fresh-adm")}@example.test`;
  adminId = await createPlatformAdmin(admin);
  sql(
    `insert into public.packages (key, name, price_monthly, price_yearly, trial_days, is_public, sort_order) values ('${key}', '${key}', 10000, 100000, 0, false, 99)`,
  );
  planId = sql(`select id from public.packages where key = '${key}'`);
  banner = sql(`select value::text from public.platform_settings where key = 'maintenance_banner'`);
});

test.afterAll(() => {
  sql(`delete from public.packages where key = '${key}'`);
  sql(
    `update public.platform_settings set value = '${banner.replace(/'/g, "''")}' where key = 'maintenance_banner'`,
  );
  removeAdmin(adminId);
});

async function signIn(page: Page) {
  await page.goto("/login");
  await submitLogin(page, admin, /\/(app|admin|create-restaurant)/, "admin sign in");
}

const link = (page: Page, href: string) => page.locator(`a[href="${href}"]:visible`).first();

test("the plan editor shows the current price after back, forward and a link", async ({ page }) => {
  const editor = `/admin/packages/${planId}`;
  const field = page.locator('[name="priceMonthly"]:visible');
  await signIn(page);
  await page.goto("/admin/packages");
  await link(page, editor).click();
  await expect(field).toHaveValue("10000");

  await page.goBack();
  await expect(link(page, editor)).toBeVisible();
  setPrice(20000);
  await page.goForward();
  await expect(field).toHaveValue("20000");

  await link(page, "/admin/packages").click();
  await expect(link(page, editor)).toBeVisible();
  setPrice(30000);
  await page.goBack();
  await expect(field).toHaveValue("30000");

  await page.goBack();
  await expect(link(page, editor)).toBeVisible();
  setPrice(40000);
  await link(page, editor).click();
  await expect(field).toHaveValue("40000");

  // Saving without a change keeps it, and a real edit still saves.
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Plan saved.")).toBeVisible();
  expect(price()).toBe("40000");
  await field.fill("45000");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect.poll(price).toBe("45000");
});

test("the platform settings show the current value after back and forward", async ({ page }) => {
  const field = page.locator('[name="messageEn"]:visible');
  const form = page.locator("form:visible").filter({ has: page.locator('[name="messageEn"]') });
  setBannerText("first");
  await signIn(page);
  await page.goto("/admin/packages");
  await link(page, "/admin/settings").click();
  await expect(field).toHaveValue("first");

  await page.goBack();
  await expect(link(page, "/admin/settings")).toBeVisible();
  setBannerText("second");
  await page.goForward();
  await expect(field).toHaveValue("second");

  await link(page, "/admin/packages").click();
  await expect(link(page, "/admin/settings")).toBeVisible();
  setBannerText("third");
  await page.goBack();
  await expect(field).toHaveValue("third");

  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByText("Saved.")).toBeVisible();
  expect(bannerText()).toBe("third");
});
