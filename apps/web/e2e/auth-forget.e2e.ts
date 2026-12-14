import { expect, test, type Page } from "@playwright/test";
import { submitLogin, waitForHydratedForm } from "./support/login";
import { createOrganizationAs, createUser, TEST_PASSWORD, unique } from "./support/users";

/**
 * BUG-021: Next keeps a page you leave, hidden, with its state. On a shared device the next person
 * must find neither what was typed nor the signed-in person's password, on screen or behind it.
 */

/** Every input value in the document, the hidden pages included. */
const values = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll("input")].map((input) => input.value));

const email = (page: Page) => page.getByRole("textbox", { name: /email/i });
const password = (page: Page) => page.locator('input[type="password"]:visible');

async function expectEmptyLogin(page: Page) {
  await expect(page).toHaveURL(/\/login/);
  await expect(email(page)).toHaveValue("");
  await expect(password(page)).toHaveValue("");
}

test("after signing out, the login page holds nothing and signs nobody in", async ({ page }) => {
  const address = `${unique("forget")}@example.test`;
  const slug = unique("forget");
  await createUser(address);
  await createOrganizationAs(address, "Forget Me", slug);

  await page.goto("/login");
  await submitLogin(page, address, /\/app/, "sign in");
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  // Signed in: the password is nowhere in the document any more.
  await expect.poll(() => values(page)).not.toContain(TEST_PASSWORD);

  await page.getByRole("button", { name: "Sign out" }).click();
  await expectEmptyLogin(page);
  expect(await values(page)).not.toContain(TEST_PASSWORD);
  expect(await values(page)).not.toContain(address);

  await waitForHydratedForm(page, "after sign out");
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expectEmptyLogin(page);

  // Back and forward restore kept pages without asking the server.
  await page.goBack();
  await page.goForward();
  await expectEmptyLogin(page);
  await page.goBack();
  await expect.poll(() => values(page)).not.toContain(TEST_PASSWORD);
});

test("typed but unsent details are gone after leaving the page", async ({ page }) => {
  await page.goto("/login");
  await waitForHydratedForm(page, "login");
  await email(page).fill("someone@example.test");
  await password(page).fill(TEST_PASSWORD);

  await page.getByRole("link", { name: "Create an account" }).click();
  await expect(page).toHaveURL(/\/signup/);
  await expect.poll(() => values(page)).not.toContain(TEST_PASSWORD);
  await waitForHydratedForm(page, "signup");
  await email(page).fill("someone@example.test");
  await password(page).fill(TEST_PASSWORD);

  await page.getByRole("link", { name: "Log in" }).click();
  await expectEmptyLogin(page);
  await expect.poll(() => values(page)).not.toContain(TEST_PASSWORD);
  await page.goBack();
  await expect(page).toHaveURL(/\/signup/);
  await expect(email(page)).toHaveValue("");
  await expect(password(page)).toHaveValue("");
});
