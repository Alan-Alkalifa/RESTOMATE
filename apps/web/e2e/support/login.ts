import { expect, type Page } from "@playwright/test";
import { TEST_PASSWORD } from "./users";

/**
 * The one place that reads React's hydration marker. React puts a `__reactProps$<random>` key on every DOM
 * element it owns once it has hydrated it. That key is a React INTERNAL, not a public API: a React upgrade
 * can rename it, and this check would then never succeed. If it ever fails with the "marker not found"
 * message below, check the React version first, then update the prefix here (and nowhere else).
 */
const REACT_MARKER = "__reactProps$";
/** Any of React's own keys (props, fiber, events, container), to tell "no marker anywhere" from "not hydrated yet". */
const ANY_REACT_KEY = "__react";

/**
 * Waits until React has attached to the form. A server-rendered form is on screen before its handlers
 * are: a click then does nothing useful (see BUG-009), and typed text can be wiped when hydration
 * finishes. The marker is a real signal, unlike waiting a fixed time.
 *
 * If the form never shows the marker, this says which of two things happened: no element in the whole page
 * carries any React key (the marker's name probably changed, or React never ran), or React is on the page
 * but this form is not hydrated.
 */
export async function waitForHydratedForm(page: Page, step: string): Promise<void> {
  const hydrated = () =>
    page
      .locator("form")
      .first()
      .evaluate(
        (el, marker) => Object.keys(el).some((key) => key.startsWith(marker)),
        REACT_MARKER,
      );
  try {
    await expect.poll(hydrated, { timeout: 30_000 }).toBe(true);
  } catch {
    const anywhere = await page.evaluate(
      (prefix) =>
        [...document.querySelectorAll("*")].some((el) =>
          Object.keys(el).some((key) => key.startsWith(prefix)),
        ),
      ANY_REACT_KEY,
    );
    throw new Error(
      anywhere
        ? `${step}: React is on the page but the form never hydrated`
        : `${step}: hydration marker not found (no element has a "${REACT_MARKER}" or any other React key). Check the React version: the marker's name may have changed, see support/login.ts. If the version is unchanged, the page's JavaScript never ran.`,
    );
  }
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
