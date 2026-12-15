import { expect, test } from "@playwright/test";
import en from "../messages/en.json";
import id from "../messages/id.json";
import { signIn } from "./support/menu";
import { sql } from "./support/onboarding";
import { createUser, unique } from "./support/users";

for (const [locale, m] of [
  ["en", en],
  ["id", id],
] as const) {
  test(`SMS-T38 tax on service starts checked, edit shows stored (${locale})`, async ({
    page,
    context,
    baseURL,
  }) => {
    test.setTimeout(240_000);
    const email = `${unique("sms38")}@example.test`;
    const slug = unique("qa-sms38");
    await createUser(email);
    await signIn(page, email);
    const slugInput = page.locator('input[name="slug"]');
    await expect(async () => {
      await slugInput.fill(slug);
      await expect(page.getByText(/available/i).first()).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 60_000 });
    await page.locator('input[name="name"]').fill("QA Tax Cafe");
    await context.addCookies([{ name: "restomate-locale", value: locale, url: baseURL! }]);
    await page.getByRole("button", { name: "Create restaurant" }).click();
    await page.waitForURL(new RegExp(`/onboarding/${slug}`), { timeout: 90_000 });
    const orgId = sql(`select id from public.organizations where slug = '${slug}'`).trim();
    const stored = (name?: string) =>
      sql(
        `select tax_on_service from public.locations where org_id = '${orgId}' ${name ? `and name = '${name}'` : "order by created_at limit 1"}`,
      ).trim();
    const box = page.getByLabel(m["onboarding.field.tax_on_service"]).filter({ visible: true });
    const h = (name: string) => page.getByRole("heading", { name });

    // Onboarding: the stored flag is still off, the unsaved step starts checked.
    await page.reload();
    await expect(h(m["onboarding.location.title"])).toBeVisible({ timeout: 60_000 });
    expect(stored()).toBe("f");
    await expect(box).toBeChecked();
    // Unchecking and saving stores off, and it stays off on return and after a reload.
    await box.uncheck();
    await page.getByRole("button", { name: m["onboarding.continue"] }).click();
    await expect(h(m["onboarding.branding.title"])).toBeVisible({ timeout: 60_000 });
    expect(stored()).toBe("f");
    await page.getByRole("button", { name: m["onboarding.back"] }).click();
    await expect(box).not.toBeChecked();
    await page.reload();
    await expect(h(m["onboarding.branding.title"])).toBeVisible({ timeout: 60_000 });
    await page.getByRole("button", { name: m["onboarding.back"] }).click();
    await expect(box).not.toBeChecked();
    // Checking it again is stored too.
    await box.check();
    await page.getByRole("button", { name: m["onboarding.continue"] }).click();
    await expect(h(m["onboarding.branding.title"])).toBeVisible({ timeout: 60_000 });
    expect(stored()).toBe("t");

    sql(
      `update public.subscriptions set package_id = (select id from public.packages where key = 'growth') where org_id = '${orgId}'`,
    );
    // Locations: new starts checked, also after an abandoned uncheck; edit shows the stored value.
    await page.goto(`/app/${slug}/locations`);
    const dialog = page.getByRole("dialog").filter({ visible: true });
    const openNew = async () => {
      await expect(async () => {
        if (!(await dialog.count()))
          await page
            .getByRole("button", { name: m["locations.screen.add"] })
            .filter({ visible: true })
            .first()
            .click({ timeout: 5_000 });
        await expect(dialog).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: 60_000 });
    };
    await openNew();
    await expect(box).toBeChecked();
    await box.uncheck();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    for (const [name, on] of [
      ["Alpha Taxed", true],
      ["Beta Plain", false],
    ] as const) {
      await openNew();
      await expect(box).toBeChecked();
      await dialog.getByLabel(m["onboarding.field.location_name"]).fill(name);
      if (!on) await box.uncheck();
      await dialog.getByRole("button", { name: m["locations.screen.create.submit"] }).click();
      await expect(dialog).toHaveCount(0, { timeout: 30_000 });
      expect(stored(name)).toBe(on ? "t" : "f");
    }
    for (const [name, on] of [
      ["Alpha Taxed", true],
      ["Beta Plain", false],
    ] as const) {
      await page.reload();
      const row = page.locator("tr, li").filter({ hasText: name }).filter({ visible: true }).last();
      await expect(async () => {
        if (!(await dialog.count()))
          await row
            .getByRole("button", { name: new RegExp(m["locations.screen.edit"] ?? "Edit|Ubah") })
            .click({ timeout: 5_000 });
        await expect(dialog).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: 60_000 });
      await expect(dialog.getByLabel(m["onboarding.field.location_name"])).toHaveValue(name);
      await expect(box).toBeChecked({ checked: on });
      await dialog.getByRole("button", { name: m["locations.screen.edit.submit"] }).click();
      await expect(dialog).toHaveCount(0, { timeout: 30_000 });
      expect(stored(name)).toBe(on ? "t" : "f");
    }
    await page.screenshot({ path: test.info().outputPath("locations.png"), fullPage: true });
  });
}
