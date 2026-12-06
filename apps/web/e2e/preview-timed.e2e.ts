import { expect, test, type Page } from "@playwright/test";
import { waitForHydratedForm } from "./support/login";
import { pngBytes } from "./support/onboarding";
import { TEST_PASSWORD, unique } from "./support/users";

// SKIPPED BY DEFAULT. Arcjet bot protection refuses automated clients on previews by design, so this cannot pass
// today. It waits for the open PLAN §14 item "A sanctioned preview path for automated live tests" (M6 production
// readiness), the same item that keeps live-rate-limit.e2e.ts skipped. Arcjet is not to be bypassed to run it.
//
// M1-QA-02: the timed onboarding run (PLAN 5.2.1) on a Vercel preview, with the hosted staging Supabase behind it.
//
// Run only on purpose:
//   E2E_PREVIEW=1 E2E_BASE_URL=https://<preview host> pnpm exec playwright test preview-timed --project=desktop
// with VERCEL_AUTOMATION_BYPASS_SECRET and the hosted NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY and
// SUPABASE_SERVICE_ROLE_KEY in the environment (never printed, never written to a file).
//
// What differs from `onboarding-qa` "timed run", and why:
//  - The hosted project sends real mail through Resend and there is no inbox to read. So the sign-up form is filled
//    but NOT submitted (a submit would mail a made-up address), and the confirmation link is made by the Auth admin
//    API (`generate_link`, which sends nothing) and opened in the browser, so the real `/auth/confirm` route runs.
//    The clock covers the sign-up form fill, the confirm link, and the whole wizard. It does not cover mail delivery
//    or the Auth sign-up call.
//  - There is no Docker `psql` for a hosted project: the result is read back over REST with the service-role key.
//  - Tracing is off: a trace would record the bypass header.

const FIVE_MINUTES = 5 * 60_000;

test.skip(!process.env.E2E_PREVIEW, "preview-only run: set E2E_PREVIEW=1");
test.use({ trace: "off" });

const supabase = () => (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
const serviceKey = () => process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

async function bypassOnPreviewOnly(page: Page) {
  const secret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET ?? "";
  const previewHost = new URL(process.env.E2E_BASE_URL ?? "http://invalid.test").host;
  await page.route(
    (u) => u.host === previewHost,
    (route) =>
      route.continue({
        headers: {
          ...route.request().headers(),
          "x-vercel-protection-bypass": secret,
          "x-vercel-set-bypass-cookie": "true",
        },
      }),
  );
}

async function rest(path: string) {
  const res = await fetch(`${supabase()}/rest/v1/${path}`, {
    headers: { apikey: serviceKey(), authorization: `Bearer ${serviceKey()}` },
  });
  expect(res.ok, `REST ${path.split("?")[0]} answered ${res.status}`).toBe(true);
  return (await res.json()) as Array<Record<string, unknown>>;
}

test("timed run on the preview: sign-up form to a working restaurant in under 5 minutes", async ({
  page,
}) => {
  test.setTimeout(FIVE_MINUTES + 180_000);
  expect(process.env.E2E_BASE_URL, "E2E_BASE_URL").toMatch(/^https:\/\/.+\.vercel\.app/);
  await bypassOnPreviewOnly(page);

  const email = `${unique("prev-timed")}@example.test`;
  const slug = unique("qa-prev");

  // The confirmation link, made without sending any mail.
  const gen = await fetch(`${supabase()}/auth/v1/admin/generate_link`, {
    method: "POST",
    headers: {
      apikey: serviceKey(),
      authorization: `Bearer ${serviceKey()}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ type: "signup", email, password: TEST_PASSWORD }),
  });
  expect(gen.ok, `generate_link answered ${gen.status}`).toBe(true);
  const tokenHash = String(((await gen.json()) as { hashed_token?: string }).hashed_token ?? "");
  expect(tokenHash.length).toBeGreaterThan(10);

  const heading = (name: string) =>
    expect(page.getByRole("heading", { name })).toBeVisible({ timeout: 60_000 });
  const marks: Record<string, number> = {};
  const started = Date.now();
  const mark = (name: string) => (marks[name] = Math.round((Date.now() - started) / 1000));

  await page.goto("/signup");
  await waitForHydratedForm(page, "signup form");
  await page.getByLabel("Your name").fill("QA Preview Timed");
  await page.getByLabel("Email").fill(email);
  await page.locator('input[name="password"]').fill(TEST_PASSWORD);
  mark("signup form filled");

  await page.goto(`/auth/confirm?token_hash=${encodeURIComponent(tokenHash)}&type=signup`);
  await heading("Set up your restaurant");
  mark("confirmed, on create-restaurant");

  await waitForHydratedForm(page, "create-restaurant form");
  await page.locator('input[name="name"]').fill("QA Preview Cafe");
  await page.locator('input[name="slug"]').fill(slug);
  await expect(page.getByText(/This address is available/i)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Create restaurant" }).click();
  await page.waitForURL(new RegExp(`/onboarding/${slug}`), { timeout: 60_000 });
  mark("restaurant created");

  await heading("Your first location");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await heading("Logo and colours");
  mark("location saved");
  await page.locator('input[name="brandPrimary"]').fill("#1A7F5A");
  await page.locator('input[name="brandAccent"]').fill("#F5A623");
  await page
    .locator('input[name="logo"]')
    .setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: pngBytes() });
  await page.getByRole("button", { name: "Save and continue" }).click();
  await heading("Choose your plan");
  mark("branding saved");
  await page.getByRole("radio", { name: /Growth/ }).check();
  await page.getByRole("button", { name: "Finish setup" }).click();
  await page.waitForURL(new RegExp(`/app/${slug}`), { timeout: 60_000 });
  mark("on /app");

  const elapsed = Date.now() - started;
  test.info().annotations.push({
    type: "timed-run-preview",
    description: `${Math.round(elapsed / 1000)} s; marks (s): ${JSON.stringify(marks)}`,
  });
  console.log(`PREVIEW TIMED RUN: ${Math.round(elapsed / 1000)} s ${JSON.stringify(marks)} slug=${slug}`);
  expect(elapsed, `took ${Math.round(elapsed / 1000)} s`).toBeLessThan(FIVE_MINUTES);

  // The restaurant is whole, read back over REST.
  const [org] = await rest(
    `organizations?slug=eq.${slug}&select=id,status,onboarding_step,onboarding_completed_at,brand_primary,logo_path`,
  );
  expect(org).toMatchObject({
    status: "active",
    onboarding_step: "done",
    brand_primary: "#1A7F5A",
  });
  expect(org!.onboarding_completed_at).toBeTruthy();
  expect(String(org!.logo_path)).toMatch(/\.png$/);
  const subs = await rest(
    `subscriptions?org_id=eq.${org!.id}&select=status,packages(key)`,
  );
  expect(subs).toHaveLength(1);
  expect(subs[0]).toMatchObject({ status: "trialing", packages: { key: "growth" } });
  const members = await rest(`organization_members?org_id=eq.${org!.id}&select=status`);
  expect(members).toHaveLength(1);
  expect(members[0]).toMatchObject({ status: "active" });
});
