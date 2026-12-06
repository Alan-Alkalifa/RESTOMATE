import { expect, type Page } from "@playwright/test";
import { TEST_PASSWORD } from "./users";

/**
 * Waits until React has attached to the form. A server-rendered form is on screen before its handlers
 * are: a click then does nothing, and typed text can be wiped when hydration finishes. React marks an
 * element it owns with a `__reactProps$…` key, which is a real signal, unlike waiting a fixed time.
 */
export async function waitForHydratedForm(page: Page, step: string): Promise<void> {
  await expect
    .poll(
      () =>
        page
          .locator("form")
          .first()
          .evaluate((el) => Object.keys(el).some((key) => key.startsWith("__reactProps$"))),
      { timeout: 30_000, message: `${step}: the form never hydrated` },
    )
    .toBe(true);
}

/**
 * Signs in on the login page the browser is already on, and waits for `landing`. Every wait has a short
 * limit and a message that names the step. `waitForURL` without a timeout would use Playwright's
 * navigation timeout, which is unlimited: a login that went nowhere then only ended when the whole test
 * timed out, minutes later.
 */
export async function submitLogin(
  page: Page,
  email: string,
  landing: RegExp,
  step: string,
): Promise<void> {
  await waitForHydratedForm(page, step);
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  try {
    await page.waitForURL(landing, { timeout: 45_000 });
  } catch {
    const alert = (
      await page
        .getByRole("alert")
        .allInnerTexts()
        .catch(() => [])
    ).join(" | ");
    throw new Error(
      `${step}: still on ${new URL(page.url()).pathname} after sign-in (wanted ${landing}); alert text: ${alert || "none"}`,
    );
  }
}
