import { expect, test, type Page } from "@playwright/test";
import { submitLogin } from "./support/login";
import { sql } from "./support/onboarding";
import { createPlatformAdmin, removeAdmin, setting } from "./support/platform";
import { unique } from "./support/users";

// M1-QA-03 regression for MSA-T34: the maintenance banner is read when a page is requested, not while it is built.
// It must show when it is on, in the visitor's language (marketing pages and /login), and be gone when it is off.
//
// The banner is switched through the real settings screen: that is what refreshes the cache, as in production. A
// direct database write would leave the cached copy in place for minutes.
//
// NOT here: "the setting cannot be read". With a warm cache a failed refresh keeps the last good copy (accepted), so
// the meaningful case is an EMPTY cache plus an unreadable table, which needs a freshly started server. It is run by
// hand, with these steps (see docs/qa/M1-public-pages-report.md for the result):
//   1. set the banner on in the database, then revoke select on public.platform_settings from service_role;
//   2. start a fresh `next dev` and request /, /id, /pricing, /id/pricing and /login: each answers 200 with its
//      heading and no banner text in the HTML;
//   3. grant select back: the banner shows at once on the next request (the failure was not cached).

const MESSAGE = { en: "QA banner: maintenance tonight", id: "QA banner: pemeliharaan malam ini" };
const PAGES = [
  { path: "/", lang: "en" },
  { path: "/pricing", lang: "en" },
  { path: "/id", lang: "id" },
  { path: "/id/pricing", lang: "id" },
  { path: "/login", lang: "en" },
] as const;

const BANNER_KEY = "maintenance_banner";
let adminId = "";
let adminEmail = "";
let original = "";

test.beforeAll(async () => {
  adminEmail = `${unique("banner-adm")}@example.test`;
  adminId = await createPlatformAdmin(adminEmail);
  original = setting(BANNER_KEY);
});

test.afterAll(() => {
  // Always leave the database as it was found: the banner setting as it was.
  if (original) {
    sql(
      `update public.platform_settings set value = '${original.replace(/'/g, "''")}'::jsonb where key = '${BANNER_KEY}'`,
    );
  }
  if (adminId) removeAdmin(adminId);
});

async function saveBanner(page: Page, on: boolean, text: { en: string; id: string }) {
  await page.goto("/admin/settings", { timeout: 180_000 });
  const card = page.getByRole("region", { name: "Maintenance banner" });
  const toggle = card.getByRole("switch", { name: "Show the banner" });
  await expect(toggle).toBeVisible({ timeout: 90_000 });
  await expect(async () => {
    if ((await toggle.isChecked()) !== on) await toggle.click({ timeout: 5_000 });
    await card.getByLabel("Message in English").fill(text.en);
    await card.getByLabel("Message in Bahasa Indonesia").fill(text.id);
    await card.getByRole("button", { name: "Save" }).click({ timeout: 5_000 });
    // The save is a server action: give it time to land before deciding the click did nothing.
    await expect
      .poll(
        () => {
          const stored = JSON.parse(setting(BANNER_KEY)) as {
            enabled: boolean;
            message: { en: string };
          };
          return stored.enabled === on && (!on || stored.message.en === text.en);
        },
        { timeout: 20_000 },
      )
      .toBe(true);
  }).toPass({ timeout: 90_000, intervals: [1_000, 2_000, 4_000] });
}

async function expectBanner(page: Page, shown: boolean, text: { en: string; id: string }) {
  for (const { path, lang } of PAGES) {
    const res = await page.goto(path, { timeout: 180_000 });
    expect(res?.status(), `${path} status`).toBe(200);
    // The page itself is there either way: a banner outage must never take a page down.
    await expect(page.getByRole("heading", { level: 1 }).first(), `${path} heading`).toBeVisible({
      timeout: 60_000,
    });
    // The banner streams in after the heading: let the page finish before saying something is absent.
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(1_500);
    const banner = page.getByText(text[lang], { exact: false });
    if (shown) await expect(banner, `${path} shows the ${lang} banner`).toBeVisible();
    else {
      const found = await banner.allInnerTexts();
      expect(found, `${path} has no banner (found: ${JSON.stringify(found)})`).toEqual([]);
    }
    // Never the other language's text.
    const other = lang === "en" ? text.id : text.en;
    await expect(page.getByText(other, { exact: false }), `${path} other language`).toHaveCount(0);
  }
}

test("the maintenance banner: on in each visitor language, replaced, off", async ({ browser }) => {
  test.setTimeout(900_000);
  const adminCtx = await browser.newContext(test.info().project.use);
  const admin = await adminCtx.newPage();
  const visitorCtx = await browser.newContext(test.info().project.use);
  const visitor = await visitorCtx.newPage();
  try {
    await admin.goto("/login", { timeout: 180_000 });
    await submitLogin(
      admin,
      adminEmail,
      /\/(app|admin|create-restaurant|onboarding)/,
      "banner admin",
    );

    // On: every page shows its own language's text.
    const first = MESSAGE;
    await saveBanner(admin, true, first);
    await expectBanner(visitor, true, first);

    // A second text replaces the first (the cached copy is refreshed by the save) on every page.
    const second = { en: `${MESSAGE.en} (2)`, id: `${MESSAGE.id} (2)` };
    await saveBanner(admin, true, second);
    await expectBanner(visitor, true, second);

    // Off: gone everywhere.
    await saveBanner(admin, false, second);
    await expectBanner(visitor, false, second);
  } finally {
    await adminCtx.close();
    await visitorCtx.close();
  }
});
