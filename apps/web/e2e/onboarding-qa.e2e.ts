import { expect, test, type Page } from "@playwright/test";
import { submitLogin, waitForHydratedForm } from "./support/login";
import { findLink, waitForMailWith } from "./support/mailpit";
import {
  footprintOf,
  orgId,
  partialTenantProblems,
  pngBytes,
  pngOfSize,
  publicLogo,
  refusal,
  rpcAs,
  shapeOf,
  sql,
  storageUpload,
} from "./support/onboarding";
import { createOrganizationAs, createUser, TEST_PASSWORD, unique } from "./support/users";

// M1-QA-01 Onboarding: a timed run, interrupted steps, a duplicate slug, a double submit, and what the
// wizard's author could not run against a live backend (logo upload, plan limits). Every test ends by
// asking the database whether the restaurant is whole: one active Owner, the five built-in roles, a
// location, one running subscription, a step that agrees with its completion time.

const FIVE_MINUTES = 5 * 60_000;

async function login(page: Page, email: string, step: string) {
  await page.goto("/login");
  await submitLogin(page, email, /\/(app|create-restaurant|onboarding)/, step);
}

/** The create form: name, then address (typing the address last keeps it from being rewritten), then submit. */
async function fillCreateForm(page: Page, name: string, slug: string) {
  await waitForHydratedForm(page, "create-restaurant form");
  await page.locator('input[name="name"]').fill(name);
  await page.locator('input[name="slug"]').fill(slug);
  return page;
}

async function createRestaurantUi(page: Page, name: string, slug: string) {
  await page.goto("/create-restaurant");
  await fillCreateForm(page, name, slug);
  await expect(page.getByText(/This address is available/i)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Create restaurant" }).click();
  await page.waitForURL(new RegExp(`/onboarding/${slug}`), { timeout: 60_000 });
}

const heading = (page: Page, name: string) =>
  expect(page.getByRole("heading", { name })).toBeVisible({ timeout: 30_000 });
const saveAndContinue = (page: Page) =>
  page.getByRole("button", { name: "Save and continue" }).click();

async function setLogo(page: Page, name: string, mimeType: string, buffer: Buffer) {
  await page.locator('input[name="logo"]').setInputFiles({ name, mimeType, buffer });
}

test.describe.configure({ mode: "serial" });

test("timed run: signup to a working restaurant in under 5 minutes, with nothing partial", async ({
  page,
}) => {
  test.setTimeout(FIVE_MINUTES + 120_000);
  const email = `${unique("timed")}@example.test`;
  const slug = unique("qa-timed");
  const started = Date.now();

  await page.goto("/signup");
  await waitForHydratedForm(page, "signup form");
  await page.getByLabel("Your name").fill("QA Timed");
  await page.getByLabel("Email").fill(email);
  await page.locator('input[name="password"]').fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await heading(page, "Check your email");
  const mail = await waitForMailWith(email, "/auth/confirm");
  await page.goto(findLink(mail.html + mail.text, "/auth/confirm"));
  await heading(page, "Set up your restaurant");

  await fillCreateForm(page, "QA Timed Cafe", slug);
  await expect(page.getByText(/This address is available/i)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Create restaurant" }).click();
  await page.waitForURL(new RegExp(`/onboarding/${slug}`), { timeout: 60_000 });

  await heading(page, "Your first location");
  await saveAndContinue(page);
  await heading(page, "Logo and colours");
  await page.locator('input[name="brandPrimary"]').fill("#1A7F5A");
  await page.locator('input[name="brandAccent"]').fill("#F5A623");
  await setLogo(page, "logo.png", "image/png", pngBytes());
  await saveAndContinue(page);
  await heading(page, "Choose your plan");
  await page.getByRole("radio", { name: /Growth/ }).check();
  await page.getByRole("button", { name: "Finish setup" }).click();
  await page.waitForURL(new RegExp(`/app/${slug}`), { timeout: 60_000 });

  const elapsed = Date.now() - started;
  test.info().annotations.push({
    type: "timed-run",
    description: `${Math.round(elapsed / 1000)} s from /signup to /app/<slug>`,
  });
  expect(elapsed, `signup to /app took ${Math.round(elapsed / 1000)} s`).toBeLessThan(FIVE_MINUTES);

  expect(partialTenantProblems(slug, "done")).toEqual([]);
  const row = sql(
    `select brand_primary||'|'||brand_accent||'|'||coalesce(logo_path,'') from public.organizations where slug = '${slug}'`,
  ).split("|");
  expect(row.slice(0, 2)).toEqual(["#1A7F5A", "#F5A623"]);
  expect(row[2]).toMatch(new RegExp(`^${orgId(slug)}/[A-Za-z0-9_-]+\\.png$`));
  expect(await publicLogo(row[2])).toMatchObject({
    status: 200,
    type: expect.stringContaining("image/png"),
  });
  expect(
    sql(
      `select p.key from public.subscriptions s join public.packages p on p.id = s.package_id join public.organizations o on o.id = s.org_id where o.slug = '${slug}' and s.status = 'trialing'`,
    ),
  ).toBe("growth");
});

test("interrupted steps: every step resumes where it stopped, out-of-order calls are refused, nothing is lost", async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const email = `${unique("resume")}@example.test`;
  const slug = unique("qa-resume");
  await createUser(email);

  // A fresh browser for every "interruption": a new context holds nothing but the account.
  const visit = async (fn: (page: Page) => Promise<void>) => {
    const context = await browser.newContext(test.info().project.use);
    const page = await context.newPage();
    try {
      await login(page, email, "sign in to resume");
      await fn(page);
    } finally {
      await context.close();
    }
  };

  // Stop right after "Create restaurant": the wizard is waiting at Location.
  await visit(async (page) => {
    await createRestaurantUi(page, "QA Resume Cafe", slug);
    await heading(page, "Your first location");
  });
  expect(partialTenantProblems(slug, "location")).toEqual([]);

  // Out of order, before the location is saved: branding and the plan are refused and nothing moves.
  const orgUuid = orgId(slug);
  expect(
    refusal(await rpcAs(email, "onboarding_save_branding", { p_org_id: orgUuid, p_skip: true })),
  ).toMatch(/ONBOARDING_STEP|not_ready/i);
  expect(refusal(await rpcAs(email, "onboarding_complete", { p_org_id: orgUuid }))).toMatch(
    /ONBOARDING_STEP/,
  );
  expect(shapeOf(slug).step).toBe("location");

  // Come back: /app/<slug> sends the owner to the wizard, which opens on Location; save a changed name.
  await visit(async (page) => {
    await page.goto(`/app/${slug}`);
    await page.waitForURL(new RegExp(`/onboarding/${slug}`), { timeout: 60_000 });
    await heading(page, "Your first location");
    await waitForHydratedForm(page, "location form");
    await page.locator('input[name="name"]').fill("Resume Branch");
    await saveAndContinue(page);
    await heading(page, "Logo and colours");
  });
  expect(partialTenantProblems(slug, "branding")).toEqual([]);

  // Typed a colour but never saved it, then closed the browser: back on Branding, the saved location is kept.
  await visit(async (page) => {
    await page.goto(`/onboarding/${slug}`);
    await heading(page, "Logo and colours");
    await waitForHydratedForm(page, "branding form");
    await page.locator('input[name="brandPrimary"]').fill("#112233");
    // closed here without saving
  });
  expect(
    sql(`select coalesce(brand_primary,'none') from public.organizations where slug = '${slug}'`),
  ).toBe("none");
  await visit(async (page) => {
    await page.goto(`/onboarding/${slug}`);
    await heading(page, "Logo and colours");
    await waitForHydratedForm(page, "branding form");
    await page.getByRole("button", { name: "Back" }).click();
    await expect(page.locator('input[name="name"]')).toHaveValue("Resume Branch");
    await saveAndContinue(page);
    await heading(page, "Logo and colours");
    await page.getByRole("button", { name: "Skip for now" }).click();
    await heading(page, "Choose your plan");
  });
  expect(partialTenantProblems(slug, "plan")).toEqual([]);
  expect(
    sql(
      `select l.name from public.locations l join public.organizations o on o.id = l.org_id where o.slug = '${slug}' order by l.created_at limit 1`,
    ),
  ).toBe("Resume Branch");

  // Stopped on the plan screen: resume there, then finish.
  await visit(async (page) => {
    await page.goto(`/onboarding/${slug}`);
    await heading(page, "Choose your plan");
    await waitForHydratedForm(page, "plan form");
    await page.getByRole("button", { name: "Finish setup" }).click();
    await page.waitForURL(new RegExp(`/app/${slug}`), { timeout: 60_000 });
  });
  expect(partialTenantProblems(slug, "done")).toEqual([]);
  expect(shapeOf(slug).locations).toBe(1);
});

test("duplicate slug: the second restaurant is refused everywhere and leaves nothing behind", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const first = `${unique("dup-a")}@example.test`;
  const second = `${unique("dup-b")}@example.test`;
  const slug = unique("qa-dup");
  await createUser(first);
  await createUser(second);
  await createOrganizationAs(first, "QA Dup First", slug);

  // Through the screen: the address is flagged as taken, and forcing the submit still creates nothing.
  await login(page, second, "sign in as the second owner");
  await page.goto("/create-restaurant");
  await fillCreateForm(page, "QA Dup Second", slug);
  await expect(page.getByText("This address is already taken. Choose another.")).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole("button", { name: "Create restaurant" }).click();
  await page.waitForTimeout(3_000);
  expect(new URL(page.url()).pathname).toBe("/create-restaurant");
  expect(footprintOf(second)).toEqual({ memberships: 0, orgs: 0 });

  // Straight to the RPC, in every spelling that must not get through.
  const create = (s: string) =>
    rpcAs(second, "create_organization", {
      p_name: "QA Dup Second",
      p_slug: s,
      p_timezone: "Asia/Jakarta",
      p_location_name: "Main",
      p_address: null,
      p_tax_bps: 0,
      p_service_charge_bps: 0,
      p_tax_on_service: false,
    });
  expect(refusal(await create(slug))).toContain("SLUG_TAKEN");
  expect(refusal(await create(slug.toUpperCase()))).toMatch(/SLUG_TAKEN|SLUG_INVALID/);
  expect(refusal(await create(` ${slug} `))).toMatch(/SLUG_TAKEN|SLUG_INVALID/);
  expect(refusal(await create("admin"))).toContain("SLUG_RESERVED");
  expect(refusal(await create("-bad-"))).toContain("SLUG_INVALID");
  expect(footprintOf(second)).toEqual({ memberships: 0, orgs: 0 });
  expect(sql(`select count(*) from public.organizations where slug = '${slug}'`)).toBe("1");
  expect(partialTenantProblems(slug)).toEqual([]);

  // And the second owner can still create a restaurant with a free address afterwards.
  const free = unique("qa-dup-free");
  expect((await create(free)).ok).toBe(true);
  expect(footprintOf(second)).toEqual({ memberships: 1, orgs: 1 });
  expect(partialTenantProblems(free, "location")).toEqual([]);
});

test("double submit: one restaurant, one completion, one plan change, however often it is sent", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const email = `${unique("dbl")}@example.test`;
  const slug = unique("qa-dbl");
  await createUser(email);
  await login(page, email, "sign in for the double submit");

  // Double click on Create restaurant.
  await page.goto("/create-restaurant");
  await fillCreateForm(page, "QA Double Cafe", slug);
  await expect(page.getByText(/This address is available/i)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Create restaurant" }).dblclick();
  await page.waitForURL(new RegExp(`/onboarding/${slug}`), { timeout: 60_000 });
  expect(footprintOf(email)).toEqual({ memberships: 1, orgs: 1 });
  expect(partialTenantProblems(slug, "location")).toEqual([]);

  // Double click on each wizard step.
  await heading(page, "Your first location");
  await waitForHydratedForm(page, "location form");
  await page.getByRole("button", { name: "Save and continue" }).dblclick();
  await heading(page, "Logo and colours");
  await page.getByRole("button", { name: "Skip for now" }).dblclick();
  await heading(page, "Choose your plan");
  await page.getByRole("radio", { name: /Starter/ }).check();
  await page.getByRole("button", { name: "Finish setup" }).dblclick();
  await page.waitForURL(new RegExp(`/app/${slug}`), { timeout: 60_000 });
  const done = shapeOf(slug);
  expect(partialTenantProblems(slug, "done")).toEqual([]);
  expect(done.audit["organization.onboarding_completed"]).toBe(1);
  expect(done.audit["subscription.plan_chosen"]).toBe(1);
  expect(done.locations).toBe(1);

  // Six simultaneous calls for each step, straight to the database, on a second restaurant.
  const slug3 = unique("qa-dbl-race");
  const race = await Promise.all(
    Array.from({ length: 6 }, () =>
      rpcAs(email, "create_organization", {
        p_name: "QA Race",
        p_slug: slug3,
        p_timezone: "Asia/Jakarta",
        p_location_name: "Main",
        p_address: null,
        p_tax_bps: 0,
        p_service_charge_bps: 0,
        p_tax_on_service: false,
      }),
    ),
  );
  expect(
    race.filter((r) => r.ok),
    "exactly one of six simultaneous creates succeeds",
  ).toHaveLength(1);
  expect(
    race
      .filter((r) => !r.ok)
      .map(refusal)
      .every((m) => /SLUG_TAKEN|ORG_CAP/.test(m)),
  ).toBe(true);
  expect(partialTenantProblems(slug3, "location")).toEqual([]);
  const id3 = orgId(slug3);
  const loc = await Promise.all(
    Array.from({ length: 6 }, () =>
      rpcAs(email, "onboarding_save_location", {
        p_org_id: id3,
        p_name: "Race Main",
        p_timezone: "Asia/Jakarta",
      }),
    ),
  );
  expect(loc.every((r) => r.ok)).toBe(true);
  expect(shapeOf(slug3).locations).toBe(1);
  await rpcAs(email, "onboarding_save_branding", { p_org_id: id3, p_skip: true });
  const fin = await Promise.all(
    Array.from({ length: 6 }, () => rpcAs(email, "onboarding_complete", { p_org_id: id3 })),
  );
  expect(
    fin.every((r) => r.ok),
    JSON.stringify(fin.filter((r) => !r.ok)),
  ).toBe(true);
  const stamps = new Set(fin.map((r) => JSON.stringify((r.body as unknown[])[0] ?? r.body)));
  expect(stamps.size, "all six answers are the same result").toBe(1);
  const raced = shapeOf(slug3);
  expect(raced.audit["organization.onboarding_completed"]).toBe(1);
  expect(partialTenantProblems(slug3, "done")).toEqual([]);

  // After completion another plan is refused, the same choice is accepted.
  expect(
    refusal(await rpcAs(email, "onboarding_complete", { p_org_id: id3, p_package_key: "growth" })),
  ).toContain("ONBOARDING_COMPLETE");
  expect((await rpcAs(email, "onboarding_complete", { p_org_id: id3 })).ok).toBe(true);
  expect(shapeOf(slug3).audit["organization.onboarding_completed"]).toBe(1);
});

test("logo upload: only a real PNG, JPEG or WebP up to 1 MB gets through, and a refusal changes nothing", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const email = `${unique("logo")}@example.test`;
  const slug = unique("qa-logo");
  await createUser(email);
  await login(page, email, "sign in for the logo run");
  await createRestaurantUi(page, "QA Logo Cafe", slug);
  await heading(page, "Your first location");
  await waitForHydratedForm(page, "location form");
  await saveAndContinue(page);
  await heading(page, "Logo and colours");
  await waitForHydratedForm(page, "branding form");
  const id = orgId(slug);
  const untouched = () => {
    expect(
      sql(
        `select coalesce(logo_path,'none')||'|'||onboarding_step from public.organizations where id = '${id}'`,
      ),
    ).toBe("none|branding");
    expect(
      sql(
        `select count(*) from storage.objects where bucket_id = 'org-logos' and name like '${id}/%'`,
      ),
    ).toBe("0");
  };

  const posts: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") posts.push(r.url());
  });
  const tooBig = "The logo is larger than 1 MB. Choose a smaller file.";
  const wrongType = "Use a PNG, JPEG or WebP image.";

  // Refused in the form, before anything is sent.
  for (const [label, name, mime, data, message] of [
    ["a text file", "notes.txt", "text/plain", Buffer.from("hello"), wrongType],
    [
      "an SVG",
      "logo.svg",
      "image/svg+xml",
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
      wrongType,
    ],
    ["a 1.2 MB PNG", "big.png", "image/png", pngOfSize(1_258_291), tooBig],
    [
      "a 3 MB PNG (over what Next accepts in one request)",
      "huge.png",
      "image/png",
      pngOfSize(3_145_728),
      tooBig,
    ],
    [
      "an empty file",
      "empty.png",
      "image/png",
      Buffer.alloc(0),
      "We couldn't read this file. Choose another.",
    ],
  ] as const) {
    posts.length = 0;
    await setLogo(page, name, mime, Buffer.from(data));
    await saveAndContinue(page);
    await expect(page.getByText(message).first(), label).toBeVisible({ timeout: 15_000 });
    expect(posts, `${label}: nothing is sent to the server`).toEqual([]);
    untouched();
  }

  // Passes the form (right label) but the server reads the content: not an image.
  await setLogo(
    page,
    "fake.png",
    "image/png",
    Buffer.from("this is not an image, only named like one"),
  );
  await saveAndContinue(page);
  await expect(page.getByText(wrongType).first()).toBeVisible({ timeout: 30_000 });
  untouched();

  // A good one goes through and is served.
  await setLogo(page, "logo.png", "image/png", pngBytes());
  await saveAndContinue(page);
  await heading(page, "Choose your plan");
  const first = sql(`select logo_path from public.organizations where id = '${id}'`);
  expect(first).toMatch(new RegExp(`^${id}/[A-Za-z0-9_-]+\\.png$`));
  expect(await publicLogo(first)).toMatchObject({
    status: 200,
    type: expect.stringContaining("image/png"),
  });

  // Replacing it removes the old object: one logo remains.
  await page.getByRole("button", { name: "Back" }).click();
  await heading(page, "Logo and colours");
  await setLogo(page, "logo2.png", "image/png", pngBytes("second"));
  await saveAndContinue(page);
  await heading(page, "Choose your plan");
  const second = sql(`select logo_path from public.organizations where id = '${id}'`);
  expect(second).not.toBe(first);
  // Storage answers a missing public object with a 4xx (400 here), so check that and the object list.
  expect((await publicLogo(first)).status, "the replaced logo is gone").toBeGreaterThanOrEqual(400);
  expect(
    sql(`select count(*) from storage.objects where bucket_id = 'org-logos' and name = '${first}'`),
    "the replaced logo is deleted from Storage",
  ).toBe("0");
  expect((await publicLogo(second)).status).toBe(200);
  expect(
    sql(
      `select count(*) from storage.objects where bucket_id = 'org-logos' and name like '${id}/%'`,
    ),
  ).toBe("1");

  // Straight to Storage, around the app: wrong type, too big, someone else's folder, signed out.
  const other = unique("qa-logo-other");
  const otherOwner = `${unique("logo-o")}@example.test`;
  await createUser(otherOwner);
  await createOrganizationAs(otherOwner, "QA Logo Other", other);
  const otherId = orgId(other);
  const results = {
    svgToOwnFolder: await storageUpload(
      email,
      `${id}/evil.svg`,
      Buffer.from("<svg/>"),
      "image/svg+xml",
    ),
    bigToOwnFolder: await storageUpload(email, `${id}/big.png`, pngOfSize(1_258_291), "image/png"),
    pngToOtherFolder: await storageUpload(email, `${otherId}/x.png`, pngBytes(), "image/png"),
    pngSignedOut: await storageUpload(null, `${id}/anon.png`, pngBytes(), "image/png"),
  };
  test.info().annotations.push({
    type: "storage-direct",
    description: JSON.stringify(
      Object.fromEntries(Object.entries(results).map(([k, v]) => [k, v.status])),
    ),
  });
  for (const [what, r] of Object.entries(results))
    expect(r.status, `${what}: ${r.message}`).toBeGreaterThanOrEqual(400);
  expect(
    sql(
      `select count(*) from storage.objects where bucket_id = 'org-logos' and name like '${otherId}/%'`,
    ),
  ).toBe("0");

  await page.getByRole("button", { name: "Finish setup" }).click();
  await page.waitForURL(new RegExp(`/app/${slug}`), { timeout: 60_000 });
  expect(partialTenantProblems(slug, "done")).toEqual([]);
});

test("plan limits: a plan too small for the restaurant is refused with nothing changed, the rest of the rules hold", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const email = `${unique("plan")}@example.test`;
  const slug = unique("qa-plan");
  await createUser(email);
  await login(page, email, "sign in for the plan run");
  await createRestaurantUi(page, "QA Plan Cafe", slug);
  await heading(page, "Your first location");
  await waitForHydratedForm(page, "location form");
  await saveAndContinue(page);
  await heading(page, "Logo and colours");
  await page.getByRole("button", { name: "Skip for now" }).click();
  await heading(page, "Choose your plan");
  const id = orgId(slug);
  const current = () =>
    sql(
      `select p.key||'|'||s.status||'|'||coalesce(s.trial_ends_at::text,'') from public.subscriptions s join public.packages p on p.id = s.package_id where s.org_id = '${id}' and s.status in ('trialing','active','past_due')`,
    );
  const before = current();

  const starterLocations = sql(`select max_locations from public.packages where key = 'starter'`);
  const [proTrial, proActive] = sql(
    `select trial_days||'|'||is_active from public.packages where key = 'pro'`,
  ).split("|");
  test.info().annotations.push({
    type: "packages-before",
    description: `starter max_locations=${starterLocations}; pro trial_days=${proTrial} is_active=${proActive}`,
  });
  try {
    // Starter allows 0 locations for this test; the restaurant has one.
    sql(`update public.packages set max_locations = 0 where key = 'starter'`);
    await page.getByRole("radio", { name: /Starter/ }).check();
    await page.getByRole("button", { name: "Finish setup" }).click();
    await expect(page.getByText("Your plan has reached its limit of locations.")).toBeVisible({
      timeout: 30_000,
    });
    expect(new URL(page.url()).pathname).toBe(`/onboarding/${slug}`);
    expect(current()).toBe(before);
    expect(shapeOf(slug).step).toBe("plan");
    expect(shapeOf(slug).audit["subscription.plan_chosen"]).toBeUndefined();
    expect(
      refusal(
        await rpcAs(email, "onboarding_complete", { p_org_id: id, p_package_key: "starter" }),
      ),
    ).toContain("PLAN_LIMIT:locations");

    // A plan with no trial: the database refuses it if asked. Whether the screen hides it is not checked
    // here: the public plan list is cached and a direct SQL edit does not refresh it (the app's own package
    // edit does; M1-QA-02 checks that path).
    sql(`update public.packages set trial_days = 0 where key = 'pro'`);
    expect(
      refusal(await rpcAs(email, "onboarding_complete", { p_org_id: id, p_package_key: "pro" })),
    ).toContain("PACKAGE_NO_TRIAL");

    // An archived plan is refused too; an unknown one as well.
    sql(`update public.packages set trial_days = ${proTrial}, is_active = false where key = 'pro'`);
    expect(
      refusal(await rpcAs(email, "onboarding_complete", { p_org_id: id, p_package_key: "pro" })),
    ).toContain("PACKAGE_UNAVAILABLE");
    expect(
      refusal(
        await rpcAs(email, "onboarding_complete", { p_org_id: id, p_package_key: "no-such-plan" }),
      ),
    ).toContain("PACKAGE_UNAVAILABLE");
    expect(current()).toBe(before);
    expect(shapeOf(slug).step).toBe("plan");
  } finally {
    sql(`update public.packages set max_locations = ${starterLocations} where key = 'starter'`);
    sql(
      `update public.packages set trial_days = ${proTrial}, is_active = ${proActive} where key = 'pro'`,
    );
  }

  // With the limits restored, the same restaurant can choose that plan and finish.
  await page.reload();
  await heading(page, "Choose your plan");
  await waitForHydratedForm(page, "plan form");
  await page.getByRole("radio", { name: /Starter/ }).check();
  await page.getByRole("button", { name: "Finish setup" }).click();
  await page.waitForURL(new RegExp(`/app/${slug}`), { timeout: 60_000 });
  expect(current().startsWith("starter|trialing|")).toBe(true);
  expect(partialTenantProblems(slug, "done")).toEqual([]);
  expect(
    sql(
      `select max_locations||'|'||trial_days||'|'||is_active from public.packages where key in ('starter','pro') order by key desc limit 1`,
    ),
  ).toBeTruthy();
});
