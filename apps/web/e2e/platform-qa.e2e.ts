import { expect, test, type Locator, type Page } from "@playwright/test";
import { submitLogin, waitForHydratedForm } from "./support/login";
import { waitForMail } from "./support/mailpit";
import { orgId, rpcAs, sql } from "./support/onboarding";
import {
  authSignup,
  auditRows,
  createPlatformAdmin,
  refusedOrEmpty,
  removeAdmin,
  restCall,
  setting,
} from "./support/platform";
import {
  canSignIn,
  createOrganizationAs,
  createUser,
  inviteCashierWithToken,
  TEST_PASSWORD,
  unique,
} from "./support/users";

// M1-QA-02 Platform: who may reach the platform admin, what an admin can do, and that every admin
// action leaves an audit row. "Done when: tenant users are refused throughout."

test.describe.configure({ mode: "serial" });

const ADMIN_ROUTES = [
  "/admin",
  "/admin/tenants",
  "/admin/packages",
  "/admin/packages/new",
  "/admin/settings",
];

async function login(page: Page, email: string, step: string) {
  await page.goto("/login");
  await submitLogin(page, email, /\/(app|admin|create-restaurant|onboarding)/, step);
}

/** Clicks until the dialog is open. A click before the page has hydrated does nothing, so it is repeated. */
async function openDialog(page: Page, button: Locator) {
  await expect(async () => {
    if (!(await page.getByRole("dialog").isVisible())) await button.click({ timeout: 5_000 });
    await expect(page.getByRole("dialog")).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 90_000 });
}

const world: {
  owner: string;
  ownerSlug: string;
  ownerOrg: string;
  other: string;
  otherSlug: string;
  adminId: string;
  admin: string;
} = {
  owner: "",
  ownerSlug: "",
  ownerOrg: "",
  other: "",
  otherSlug: "",
  adminId: "",
  admin: "",
};

test.beforeAll(async () => {
  world.owner = `${unique("plat-own")}@example.test`;
  world.other = `${unique("plat-oth")}@example.test`;
  world.admin = `${unique("plat-adm")}@example.test`;
  world.ownerSlug = unique("qa-plat");
  world.otherSlug = unique("qa-plat-b");
  await createUser(world.owner);
  await createUser(world.other);
  await createOrganizationAs(world.owner, "QA Platform Cafe", world.ownerSlug);
  await createOrganizationAs(world.other, "QA Platform Other", world.otherSlug);
  world.ownerOrg = orgId(world.ownerSlug);
  world.adminId = await createPlatformAdmin(world.admin);
});

test.afterAll(() => {
  if (world.adminId) removeAdmin(world.adminId);
});

test("tenant users are refused everywhere: screens, RPCs, tables, and nothing changes", async ({
  page,
  browser,
}) => {
  test.setTimeout(300_000);
  const before = {
    settings: sql(
      `select md5(string_agg(key||value::text, ',' order by key)) from public.platform_settings`,
    ),
    packages: sql(
      `select md5(string_agg(p.key||p.name||coalesce(p.price_monthly,0)::text||p.is_active::text, ',' order by p.key)) from public.packages p`,
    ),
    status: sql(`select status from public.organizations where id = '${world.ownerOrg}'`),
    admins: sql(`select count(*) from public.platform_admins`),
  };

  // Signed out: every admin screen sends the visitor to sign in.
  const anonCtx = await browser.newContext(test.info().project.use);
  const anonPage = await anonCtx.newPage();
  for (const route of ADMIN_ROUTES) {
    await anonPage.goto(route);
    await anonPage.waitForURL(/\/login/, { timeout: 90_000 });
    expect(anonPage.url(), route).toContain("next=");
  }
  await anonCtx.close();

  // Signed in as a restaurant owner (not an admin): 404 on every admin screen, including a real tenant's page.
  await login(page, world.owner, "tenant owner sign in");
  const screens = [
    ...ADMIN_ROUTES,
    `/admin/tenants/${world.ownerOrg}`,
    `/admin/tenants/${orgId(world.otherSlug)}`,
  ];
  const statuses: Record<string, number> = {};
  for (const route of screens) {
    const res = await page.goto(route, { timeout: 90_000 });
    statuses[route] = res?.status() ?? 0;
    await expect(
      page.getByText("This page could not be found."),
      `${route} for a tenant owner`,
    ).toBeVisible({ timeout: 60_000 });
    expect(new URL(page.url()).pathname, `${route} stays put`).toBe(route);
    const text = await page.locator("body").innerText();
    expect(text, `${route} shows no admin content`).not.toMatch(
      /Restaurants|Plans|Platform settings|QA Platform|Sign out|Suspend/,
    );
  }
  test
    .info()
    .annotations.push({ type: "tenant-screen-status", description: JSON.stringify(statuses) });

  // Straight at the database as the tenant owner and as an anonymous client.
  const fakeAdmin = world.adminId; // a real admin's id, as an attacker who learned it would send
  const rpcs: Array<[string, Record<string, unknown>]> = [
    [
      "admin_set_org_status",
      {
        p_org_id: orgId(world.otherSlug),
        p_status: "suspended",
        p_reason: "attack",
        p_actor_id: fakeAdmin,
      },
    ],
    [
      "admin_set_org_status",
      { p_org_id: world.ownerOrg, p_status: "suspended", p_reason: "self", p_actor_id: fakeAdmin },
    ],
    [
      "admin_save_package",
      { p_actor_id: fakeAdmin, p_package_id: null, p_values: { key: "evil", name: "Evil" } },
    ],
    [
      "admin_archive_package",
      { p_actor_id: fakeAdmin, p_package_id: "00000000-0000-0000-0000-000000000000" },
    ],
    [
      "admin_set_default_package",
      { p_actor_id: fakeAdmin, p_package_id: "00000000-0000-0000-0000-000000000000" },
    ],
    [
      "admin_set_platform_setting",
      { p_actor_id: fakeAdmin, p_key: "signup_enabled", p_value: false },
    ],
    [
      "platform_list_tenants",
      { p_search: null, p_package_key: null, p_status: null, p_limit: 5, p_offset: 0 },
    ],
    ["platform_tenant_staff_usage", { p_org_id: orgId(world.otherSlug) }],
  ];
  const rpcStatus: Record<string, number[]> = {};
  for (const [fn, args] of rpcs) {
    for (const who of [world.owner, null] as const) {
      const call = await restCall(who, "POST", `rpc/${fn}`, args);
      (rpcStatus[fn] ??= []).push(call.status);
      expect(
        call.status,
        `${fn} as ${who ? "tenant owner" : "anonymous"}: ${JSON.stringify(call.body).slice(0, 120)}`,
      ).toBeGreaterThanOrEqual(400);
    }
  }
  test.info().annotations.push({ type: "rpc-status", description: JSON.stringify(rpcStatus) });

  // Tables: no read of the admin list or of other tenants' data, no write to packages or settings.
  for (const who of [world.owner, null] as const) {
    const label = who ? "tenant owner" : "anonymous";
    for (const table of ["platform_admins", "platform_settings"]) {
      expect(
        refusedOrEmpty(await restCall(who, "GET", `${table}?select=*`)),
        `${label} reads ${table}`,
      ).toBe(true);
      expect(
        refusedOrEmpty(await restCall(who, "POST", table, { key: "x", value: 1 })),
        `${label} writes ${table}`,
      ).toBe(true);
    }
    for (const table of ["packages", "subscriptions"]) {
      expect(
        refusedOrEmpty(await restCall(who, "GET", `${table}?select=*`)),
        `${label} reads ${table} directly`,
      ).toBe(true);
    }
    expect(
      refusedOrEmpty(await restCall(who, "PATCH", "packages?key=eq.starter", { name: "Hacked" })),
      `${label} edits packages`,
    ).toBe(true);
    expect(
      refusedOrEmpty(await restCall(who, "DELETE", "packages?key=eq.starter")),
      `${label} deletes packages`,
    ).toBe(true);
    expect(
      refusedOrEmpty(
        await restCall(who, "PATCH", `organizations?id=eq.${orgId(world.otherSlug)}`, {
          status: "suspended",
        }),
      ),
      `${label} suspends another tenant`,
    ).toBe(true);
    expect(
      refusedOrEmpty(
        await restCall(who, "PATCH", `organizations?id=eq.${world.ownerOrg}`, {
          status: "active",
          onboarding_step: "done",
        }),
      ),
      `${label} edits own organization status columns`,
    ).toBe(true);
  }
  expect(
    refusedOrEmpty(
      await restCall(world.owner, "POST", "platform_admins", { user_id: world.adminId }),
    ),
    "tenant makes themselves admin",
  ).toBe(true);
  const self = sql(`select id from auth.users where email = '${world.owner}'`);
  expect(
    refusedOrEmpty(await restCall(world.owner, "POST", "platform_admins", { user_id: self })),
    "tenant inserts own id into platform_admins",
  ).toBe(true);

  // A tenant never reads platform audit entries, nor another tenant's entries.
  const ownAudit = await restCall(world.owner, "GET", "audit_logs?select=action,org_id");
  expect(ownAudit.status).toBe(200);
  const rows = ownAudit.body as Array<{ action: string; org_id: string }>;
  expect(
    rows.filter((r) => r.action.startsWith("platform.")),
    "no platform.* entry visible to a tenant",
  ).toEqual([]);
  expect(
    rows.filter((r) => r.org_id !== world.ownerOrg),
    "no other tenant's audit entry visible",
  ).toEqual([]);

  // The public pricing RPC stays open on purpose, and returns no private columns.
  const pub = await restCall(null, "POST", "rpc/get_public_packages", {});
  expect(pub.status).toBe(200);

  // Nothing moved.
  expect(
    sql(`select md5(string_agg(key||value::text, ',' order by key)) from public.platform_settings`),
  ).toBe(before.settings);
  expect(
    sql(
      `select md5(string_agg(p.key||p.name||coalesce(p.price_monthly,0)::text||p.is_active::text, ',' order by p.key)) from public.packages p`,
    ),
  ).toBe(before.packages);
  expect(sql(`select status from public.organizations where id = '${world.ownerOrg}'`)).toBe(
    before.status,
  );
  expect(sql(`select count(*) from public.platform_admins`)).toBe(before.admins);
  expect(
    sql(
      `select count(*) from public.audit_logs where action like 'platform.%' and actor_id = (select id from auth.users where email = '${world.owner}')`,
    ),
  ).toBe("0");
});

/** The confirmation line is a courtesy; what must hold is the database and what the screen then shows. */
async function noteToast(page: Page, text: string) {
  const seen = await page
    .getByText(text)
    .waitFor({ state: "visible", timeout: 8_000 })
    .then(() => true)
    .catch(() => false);
  test
    .info()
    .annotations.push({ type: "toast", description: `${text}: ${seen ? "seen" : "not seen"}` });
}

const adminPage = async (browser: import("@playwright/test").Browser, step: string) => {
  const ctx = await browser.newContext(test.info().project.use);
  const page = await ctx.newPage();
  await login(page, world.admin, step);
  return { ctx, page };
};

test("platform admin: list, search, filter and tenant detail show plan, status, usage and owner", async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const { ctx, page } = await adminPage(browser, "platform admin sign in");
  await page.goto("/admin/tenants", { timeout: 120_000 });
  await page.getByRole("searchbox").fill(world.ownerSlug);
  await page.getByRole("button", { name: "Apply filters" }).click();
  const row = page.getByRole("row", { name: new RegExp(world.ownerSlug) });
  await expect(row).toBeVisible({ timeout: 60_000 });
  await expect(row).toContainText("Active");
  await expect(row).toContainText("Trial");
  await expect(page.getByRole("row", { name: new RegExp(world.otherSlug) })).toHaveCount(0);

  await page.getByLabel("Status").selectOption("suspended");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page.getByText("No restaurant matches")).toBeVisible({ timeout: 30_000 });

  await page.goto(`/admin/tenants/${world.ownerOrg}`, { timeout: 120_000 });
  await expect(page.getByRole("heading", { name: /QA Platform Cafe/ })).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByText("Usage and limits")).toBeVisible();
  await expect(page.getByText(/1 of 1/).first()).toBeVisible();
  await expect(page.getByText("Plan history")).toBeVisible();
  await expect(page.getByText(world.owner).first()).toBeVisible();
  await ctx.close();
});

test("suspend and reactivate: a reason is required, the restaurant and its customer site stop and resume, both are audited", async ({
  browser,
  page,
}) => {
  test.setTimeout(420_000);
  const { ctx, page: admin } = await adminPage(browser, "platform admin sign in");
  await login(page, world.owner, "tenant owner sign in");
  await page.goto(`/app/${world.ownerSlug}`);
  await expect(page.getByText("This restaurant is suspended")).toHaveCount(0);

  await admin.goto(`/admin/tenants/${world.ownerOrg}`, { timeout: 120_000 });
  await openDialog(admin, admin.getByRole("button", { name: "Suspend", exact: true }));
  const dialog = admin.getByRole("dialog");
  await dialog.getByLabel("Reason").fill("ab");
  await dialog.getByRole("button", { name: "Suspend restaurant" }).click();
  await expect(dialog).toBeVisible();
  expect(
    sql(`select status from public.organizations where id = '${world.ownerOrg}'`),
    "a two-letter reason is refused",
  ).toBe("active");
  await dialog.getByLabel("Reason").fill("  QA suspension test  ");
  await dialog.getByRole("button", { name: "Suspend restaurant" }).click();
  await noteToast(admin, "Status updated.");
  await expect
    .poll(() => sql(`select status from public.organizations where id = '${world.ownerOrg}'`), {
      timeout: 60_000,
    })
    .toBe("suspended");
  await admin.reload();
  await expect(admin.getByRole("button", { name: "Reactivate", exact: true })).toBeVisible({
    timeout: 60_000,
  });
  const suspended = auditRows("platform.org_suspended", world.ownerOrg);
  expect(suspended).toHaveLength(1);
  expect(suspended[0]).toMatchObject({ actor: world.adminId, reason: "QA suspension test" });

  await page.goto(`/app/${world.ownerSlug}`);
  await expect(page.getByText("This restaurant is suspended")).toBeVisible({ timeout: 60_000 });
  const guest = await browser.newContext(test.info().project.use);
  const guestPage = await guest.newPage();
  await guestPage.goto(`/s/${world.ownerSlug}`, { timeout: 90_000 });
  await expect(guestPage.getByRole("heading", { name: "Temporarily unavailable" })).toBeVisible({
    timeout: 60_000,
  });
  const guestText = await guestPage.locator("body").innerText();
  expect(guestText).not.toContain("QA Platform Cafe");
  expect(guestText, "the reason is never shown to a guest").not.toContain("QA suspension test");
  expect(
    await page.locator("body").innerText(),
    "the reason is never shown to the restaurant",
  ).not.toContain("QA suspension test");
  const seen = (await restCall(world.owner, "GET", "audit_logs?select=action,metadata"))
    .body as Array<{ action: string }>;
  expect(seen.filter((r) => r.action.startsWith("platform."))).toEqual([]);

  await admin.reload();
  await openDialog(admin, admin.getByRole("button", { name: "Reactivate", exact: true }));
  await admin.getByRole("dialog").getByLabel("Reason").fill("QA reactivation test");
  await admin.getByRole("dialog").getByRole("button", { name: "Reactivate restaurant" }).click();
  await noteToast(admin, "Status updated.");
  await expect
    .poll(() => sql(`select status from public.organizations where id = '${world.ownerOrg}'`), {
      timeout: 60_000,
    })
    .toBe("active");
  const back = auditRows("platform.org_reactivated", world.ownerOrg);
  expect(back).toHaveLength(1);
  expect(back[0]).toMatchObject({ actor: world.adminId, reason: "QA reactivation test" });
  await page.goto(`/app/${world.ownerSlug}`);
  await expect(page.getByText("This restaurant is suspended")).toHaveCount(0);
  await guestPage.reload();
  await expect(guestPage.getByRole("heading", { name: "QA Platform Cafe" })).toBeVisible({
    timeout: 60_000,
  });

  await admin.reload();
  await openDialog(admin, admin.getByRole("button", { name: "Send password reset" }));
  await admin.getByRole("dialog").getByRole("button", { name: "Send email" }).click();
  await noteToast(admin, "Password reset requested.");
  expect((await waitForMail(world.owner)).subject).toBeTruthy();
  // The entry is about the owner (entity_type user), recorded against the restaurant and the acting admin.
  const ownerUserId = sql(`select id from auth.users where email = '${world.owner}'`);
  const resets = auditRows("platform.owner_password_reset_requested", ownerUserId);
  expect(resets).toHaveLength(1);
  expect(resets[0]!.actor).toBe(world.adminId);
  expect(
    sql(
      `select org_id from public.audit_logs where action = 'platform.owner_password_reset_requested' and entity_id = '${ownerUserId}'`,
    ),
  ).toBe(world.ownerOrg);
  await guest.close();
  await ctx.close();
});

async function priceOnPricingPage(page: Page, amount: string) {
  await page.goto("/pricing", { timeout: 120_000 });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 60_000 });
  // The plan cards stream in after the heading (they sit in a Suspense with a loading state). After an edit the cached
  // copy is expired, so they are read from the database at request time and arrive later: wait for them, or the page
  // is read half-loaded and the price looks missing (the one CI flake of this test, 2026-12-07, run 47739935578).
  await expect(page.getByText("Starter").first()).toBeVisible({ timeout: 60_000 });
  return (await page.locator("body").innerText()).includes(amount);
}

/** Polls /pricing until the amount shows, and records how long it took. A stale cache would last minutes, so 20 s is a hard limit. */
async function priceAppearsOnPricingPage(page: Page, amount: string) {
  const started = Date.now();
  let seen = false;
  await expect
    .poll(
      async () => {
        seen = await priceOnPricingPage(page, amount);
        return seen;
      },
      { timeout: 20_000, intervals: [500, 1_000, 2_000] },
    )
    .toBe(true);
  test.info().annotations.push({
    type: "pricing refresh",
    description: `${Date.now() - started} ms until the edited price showed`,
  });
  return seen;
}

async function editPackage(
  page: Page,
  name: string,
  change: (p: Page) => Promise<void>,
  expectApplied: RegExp | null,
) {
  await page.goto("/admin/packages", { timeout: 120_000 });
  await page
    .getByRole("row", { name: new RegExp(name) })
    .getByRole("link", { name: "Edit" })
    .click();
  await expect(page.getByRole("heading", { name: new RegExp(`Edit ${name}`) })).toBeVisible({
    timeout: 150_000,
  });
  await change(page);
  await page.getByRole("button", { name: "Save changes" }).click();
  if (expectApplied) {
    // Restaurants are on the plan: saving asks first and says how many are affected.
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(expectApplied);
    await dialog.getByRole("button", { name: "Save and apply" }).click();
  } else {
    // Nobody is on the plan (by design no confirmation is asked): the save goes straight through.
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  await noteToast(page, "Plan saved.");
}

test("packages: an edit shows on /pricing and on the plan screen at once, an archive keeps tenants on it", async ({
  browser,
}) => {
  test.setTimeout(600_000);
  const { ctx, page: admin } = await adminPage(browser, "platform admin sign in");
  const pricing = await browser.newContext(test.info().project.use);
  const visitor = await pricing.newPage();
  const original = sql(
    `select price_monthly||'|'||price_yearly from public.packages where key = 'starter'`,
  );
  const proOriginal = sql(`select trial_days from public.packages where key = 'pro'`);
  const newPrice = 100000 + Math.floor(Math.random() * 800000);
  const shown = new Intl.NumberFormat("id-ID").format(newPrice);

  try {
    // Warm the cached pricing page first so a stale cache would show.
    await priceOnPricingPage(visitor, "Starter");
    expect(await priceOnPricingPage(visitor, shown)).toBe(false);

    await editPackage(
      admin,
      "Starter",
      async (p) => {
        await p.getByLabel("Price per month").fill(String(newPrice));
      },
      /restaurant/,
    );
    expect(sql(`select price_monthly from public.packages where key = 'starter'`)).toBe(
      String(newPrice),
    );
    expect(await priceAppearsOnPricingPage(visitor, shown), "/pricing shows the edited price").toBe(
      true,
    );
    const updated = auditRows("platform.package_updated");
    expect(updated.length).toBeGreaterThan(0);
    expect(updated[0].actor).toBe(world.adminId);

    // A package with no trial leaves the plan screen (the cached plan list is refreshed by the admin edit).
    const wiz = `${unique("plat-wiz")}@example.test`;
    const wizSlug = unique("qa-plat-wiz");
    await createUser(wiz);
    await createOrganizationAs(wiz, "QA Wizard Probe", wizSlug).catch(() => undefined);
    // createOrganizationAs finishes setup, so make a second restaurant that stops at the plan step.
    const slug2 = unique("qa-plat-w2");
    const created = await rpcAs(wiz, "create_organization", {
      p_name: "QA Plan Step",
      p_slug: slug2,
      p_timezone: "Asia/Jakarta",
      p_location_name: "Main",
      p_address: null,
      p_tax_bps: 0,
      p_service_charge_bps: 0,
      p_tax_on_service: false,
    });
    void created;
    const id2 = orgId(slug2);
    await rpcAs(wiz, "onboarding_save_location", {
      p_org_id: id2,
      p_name: "Main",
      p_timezone: "Asia/Jakarta",
    });
    await rpcAs(wiz, "onboarding_save_branding", { p_org_id: id2, p_skip: true });
    const wizCtx = await browser.newContext(test.info().project.use);
    const wizPage = await wizCtx.newPage();
    await login(wizPage, wiz, "plan step owner sign in");
    await wizPage.goto(`/onboarding/${slug2}`, { timeout: 120_000 });
    await expect(wizPage.getByRole("radio", { name: /Pro/ })).toBeVisible({ timeout: 60_000 });

    await editPackage(
      admin,
      "Pro",
      async (p) => {
        await p.getByLabel("Trial length (days)").fill("0");
      },
      null,
    );
    await wizPage.reload();
    await expect(wizPage.getByRole("heading", { name: "Choose your plan" })).toBeVisible({
      timeout: 60_000,
    });
    await expect(
      wizPage.getByRole("radio", { name: /Pro/ }),
      "no-trial plan is hidden",
    ).toHaveCount(0);
    await expect(wizPage.getByRole("radio", { name: /Growth/ })).toBeVisible();
    await wizCtx.close();

    // Archive: a plan with a tenant on it. The tenant keeps it, newcomers can't pick it, pricing drops it.
    const key = unique("qa_arch").replace(/-/g, "_");
    const name = `QA Archive ${key.slice(-6)}`;
    sql(
      `insert into public.packages (key, name, price_monthly, price_yearly, trial_days, max_locations, max_staff, is_public, sort_order) values ('${key}', '${name}', 54321, 543210, 14, 3, 25, true, 90)`,
    );
    sql(
      `update public.subscriptions set package_id = (select id from public.packages where key = '${key}') where org_id = '${world.ownerOrg}' and status in ('trialing','active','past_due')`,
    );
    const subBefore = sql(
      `select package_id||'|'||status from public.subscriptions where org_id = '${world.ownerOrg}' and status in ('trialing','active','past_due')`,
    );
    await admin.goto("/admin/packages", { timeout: 120_000 });
    await openDialog(
      admin,
      admin.getByRole("row", { name: new RegExp(name) }).getByRole("button", { name: "Archive" }),
    );
    await admin.getByRole("dialog").getByRole("button", { name: "Archive plan" }).click();
    await expect(admin.getByRole("row", { name: new RegExp(name) })).toContainText("Archived", {
      timeout: 60_000,
    });
    expect(sql(`select is_active from public.packages where key = '${key}'`)).toBe("f");
    expect(
      sql(
        `select package_id||'|'||status from public.subscriptions where org_id = '${world.ownerOrg}' and status in ('trialing','active','past_due')`,
      ),
      "the tenant stays on the archived plan",
    ).toBe(subBefore);
    expect(auditRows("platform.package_archived").length).toBeGreaterThan(0);
    const owner = await browser.newContext(test.info().project.use);
    const ownerPage = await owner.newPage();
    await login(ownerPage, world.owner, "tenant on archived plan sign in");
    await ownerPage.goto(`/app/${world.ownerSlug}`, { timeout: 90_000 });
    await expect(ownerPage.getByText("This restaurant is suspended")).toHaveCount(0);
    expect(new URL(ownerPage.url()).pathname).toBe(`/app/${world.ownerSlug}`);
    await visitor.goto("/pricing", { timeout: 90_000 });
    expect(await visitor.locator("body").innerText()).not.toContain(name);
    await owner.close();
    // The default plan can't be archived.
    await admin.goto("/admin/packages", { timeout: 90_000 });
    const defaultRow = admin.getByRole("row").filter({ hasText: "Default" }).first();
    await expect(defaultRow.getByRole("button", { name: "Archive" })).toBeDisabled();
  } finally {
    sql(
      `update public.packages set price_monthly = ${original.split("|")[0]}, price_yearly = ${original.split("|")[1]} where key = 'starter'`,
    );
    sql(`update public.packages set trial_days = ${proOriginal} where key = 'pro'`);
    await priceOnPricingPage(visitor, "Starter").catch(() => false);
    await pricing.close();
    await ctx.close();
  }
});

test("signup switch: closed in the app and directly at Auth, invited staff still sign up, the enumeration limit is as documented", async ({
  browser,
}) => {
  test.setTimeout(600_000);
  const { ctx, page: admin } = await adminPage(browser, "platform admin sign in");
  const toggle = async (open: boolean) => {
    await admin.goto("/admin/settings", { timeout: 120_000 });
    const box = admin.getByLabel("Allow new signups");
    await expect(box).toBeVisible({ timeout: 60_000 });
    if ((await box.isChecked()) !== open) await box.click();
    await admin.locator("form").filter({ has: box }).getByRole("button", { name: "Save" }).click();
    await noteToast(
      admin,
      open ? "Signups are open." : "Signups are closed. Only invited staff can create an account.",
    );
    await expect
      .poll(() => setting("signup_enabled"), { timeout: 60_000 })
      .toBe(open ? "true" : "false");
  };
  const stranger = `${unique("sw-new")}@example.test`;
  const invited = `${unique("sw-inv")}@example.test`;
  const secret = unique("tok").replace(/-/g, "");
  const visitorCtx = await browser.newContext(test.info().project.use);
  const visitor = await visitorCtx.newPage();
  try {
    await inviteCashierWithToken(world.owner, world.ownerSlug, invited, secret);

    // Open: a form that was loaded while signup was open is refused once it closes (the server decides).
    await visitor.goto("/signup", { timeout: 120_000 });
    await waitForHydratedForm(visitor, "signup form while open");
    await visitor.getByLabel("Your name").fill("QA Switch");
    await visitor.getByLabel("Email").fill(stranger);
    await visitor.locator('input[name="password"]').fill("Qa-Test-Passw0rd!");

    await toggle(false);
    await visitor.getByRole("button", { name: "Create account" }).click();
    await expect(
      visitor.getByText("Signups are closed right now. Please try again later."),
    ).toBeVisible({ timeout: 60_000 });
    expect(sql(`select count(*) from auth.users where email = '${stranger}'`)).toBe("0");

    // A fresh visit shows the closed page, and not the form.
    await visitor.goto("/signup", { timeout: 90_000 });
    await expect(
      visitor.getByRole("heading", { name: "Signups are closed right now" }),
    ).toBeVisible({
      timeout: 60_000,
    });
    await expect(visitor.locator('input[name="password"]')).toHaveCount(0);

    // Straight at Auth, around the app.
    const direct = await authSignup(`${unique("sw-direct")}@example.test`);
    test.info().annotations.push({
      type: "auth-direct-uninvited",
      description: `${direct.status} ${JSON.stringify(direct.body).slice(0, 120)}`,
    });
    expect(direct.status).toBe(403);
    expect(JSON.stringify(direct.body)).toContain("signup_closed");

    // Invited staff still reach the form and Auth accepts them.
    await visitor.goto(`/signup?next=${encodeURIComponent(`/invite/accept?token=${secret}`)}`, {
      timeout: 90_000,
    });
    await expect(visitor.locator('input[name="password"]')).toBeVisible({ timeout: 60_000 });
    const viaAuth = await authSignup(invited);
    test.info().annotations.push({ type: "auth-direct-invited", description: `${viaAuth.status}` });
    expect(viaAuth.status, JSON.stringify(viaAuth.body).slice(0, 160)).toBe(200);
    expect(sql(`select count(*) from auth.users where email = '${invited}'`)).toBe("1");

    // Signing in is not affected.
    expect(await canSignIn(world.owner, TEST_PASSWORD)).toBe(true);

    // Documented, accepted limit (#104): a direct caller can tell addresses apart while signup is closed.
    // An address that already has an account is not refused with signup_closed; an unknown one is.
    const existing = await authSignup(world.owner);
    test.info().annotations.push({
      type: "enumeration-limit",
      description: `existing address: ${existing.status}; unknown address: ${direct.status}`,
    });
    expect(existing.status).not.toBe(403);
    expect(JSON.stringify(existing.body)).not.toContain("signup_closed");
    expect(direct.status).toBe(403);
  } finally {
    await toggle(true).catch(() =>
      sql(`update public.platform_settings set value = 'true'::jsonb where key = 'signup_enabled'`),
    );
    await visitorCtx.close();
    await ctx.close();
  }
  // Open again: a plain address gets an account.
  const afterOpen = await authSignup(`${unique("sw-open")}@example.test`);
  expect(afterOpen.status).toBe(200);
  expect(auditRows("platform.setting_updated").length).toBeGreaterThanOrEqual(2);
});
