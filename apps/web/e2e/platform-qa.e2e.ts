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

    // Other specs leave restaurants on Pro (this file too, further down), so ask: the editor confirms
    // a save only when there are some.
    const onPro = sql(
      `select count(*) from public.subscriptions s join public.packages p on p.id = s.package_id where p.key = 'pro' and s.status in ('trialing','active','past_due')`,
    );
    await editPackage(
      admin,
      "Pro",
      async (p) => {
        await p.getByLabel("Trial length (days)").fill("0");
      },
      onPro === "0" ? null : /restaurant/,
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

test("tenant list: locations count and last activity, with no activity said in words (5.1.1)", async ({
  browser,
}) => {
  test.setTimeout(300_000);
  // Its own restaurants, so no other test signs these owners in and moves the time.
  const tag = unique("qa-act");
  const busySlug = `${tag}-busy`;
  const idleSlug = `${tag}-idle`;
  const owner = `${unique("plat-act")}@example.test`;
  await createUser(owner);
  await createOrganizationAs(owner, "QA Activity Busy", busySlug);
  const busy = orgId(busySlug);
  const originalPackage = sql(
    `select package_id from public.subscriptions where org_id = '${busy}' and status in ('trialing','active','past_due')`,
  );
  // The trial plan allows one location, so the restaurant goes on a plan that allows a second one.
  sql(
    `update public.subscriptions set package_id = (select id from public.packages where key = 'pro') where org_id = '${busy}'`,
  );
  sql(`insert into public.locations (org_id, name) values ('${busy}', 'Second')`);
  // No member and no audit entry: nothing has happened here.
  sql(`insert into public.organizations (name, slug) values ('QA Activity Idle', '${idleSlug}')`);

  const { ctx, page } = await adminPage(browser, "platform admin sign in");
  const cells = async (slug: string) => {
    await page.goto(`/admin/tenants?q=${slug}`, { timeout: 120_000 });
    await page.getByRole("searchbox").fill(slug);
    await page.getByRole("button", { name: "Apply filters" }).click();
    const row = page.getByRole("row", { name: new RegExp(slug) });
    await expect(row).toBeVisible({ timeout: 60_000 });
    const headers = await page.getByRole("columnheader").allTextContents();
    const cell = (name: string) => {
      const index = headers.indexOf(name);
      expect(index, `column ${name} in ${headers.join(", ")}`).toBeGreaterThanOrEqual(0);
      return row.getByRole("cell").nth(index);
    };
    return { locations: cell("Locations"), activity: cell("Last activity") };
  };

  try {
    // A fixed time later than anything the setup wrote, so the latest entry is known exactly.
    sql(
      `update auth.users set last_sign_in_at = '2031-02-03 04:05:00+07' where email = '${owner}'`,
    );
    let row = await cells(busySlug);
    await expect(row.locations).toHaveText(/^2$/, { useInnerText: true });
    await expect(row.activity, "a member's sign-in counts").toHaveText(/^3 Feb 2031.+04:05$/, {
      useInnerText: true,
    });

    // A later entry by the restaurant wins; a later one by the platform is not the tenant's activity.
    sql(
      `insert into public.audit_logs (org_id, action, created_at) values ('${busy}', 'qa.tenant_action', '2031-03-04 05:06:00+07'), ('${busy}', 'platform.qa_action', '2031-04-05 06:07:00+07')`,
    );
    row = await cells(busySlug);
    await expect(row.activity).toHaveText(/^4 Mar 2031.+05:06$/, { useInnerText: true });

    const idle = await cells(idleSlug);
    await expect(idle.locations).toHaveText(/^0$/, { useInnerText: true });
    await expect(idle.activity).toHaveText("No activity", { useInnerText: true });
  } finally {
    sql(`delete from public.organizations where slug = '${idleSlug}'`);
    // Back off the Pro plan: the package test expects nobody on it, also on its second (tablet) run.
    sql(
      `update public.subscriptions set package_id = '${originalPackage}' where org_id = '${busy}'`,
    );
    await ctx.close();
  }
});

// The plans these tests make are public while they run. One left on /pricing widens the page for public-qa's
// reflow checks (B1-T26), so whatever is still public is archived through the screen after every test, also
// after a failed or timed-out one. Deleting by SQL alone would leave the cached public plan list stale.
test.afterEach(async ({ browser }) => {
  const leftovers = sql(
    `select name from public.packages where key like 'qa\\_%' and is_active and is_public`,
  )
    .split("\n")
    .filter(Boolean);
  if (leftovers.length > 0) {
    const { ctx, page: admin } = await adminPage(browser, "platform admin sign in, clean-up");
    for (const name of leftovers) {
      await admin.goto("/admin/packages", { timeout: 120_000 });
      const row = admin.getByRole("row", { name: new RegExp(name) });
      await expect(row, `clean-up: ${name} must be listed to be archived`).toBeVisible({
        timeout: 60_000,
      });
      await openDialog(admin, row.getByRole("button", { name: "Archive" }));
      await admin.getByRole("dialog").getByRole("button", { name: "Archive plan" }).click();
      await expect(row, `clean-up: ${name} is archived`).toContainText("Archived", {
        timeout: 60_000,
      });
    }
    await admin.goto("/pricing", { timeout: 120_000 });
    await expect(admin.getByRole("heading", { level: 2 }).first()).toBeVisible({ timeout: 60_000 });
    for (const name of leftovers) {
      await expect(admin.getByRole("heading", { name }), `${name} left /pricing`).toHaveCount(0);
    }
    await ctx.close();
  }
  // The plan editor test's plan has no restaurant on it once the test has put its own back.
  sql(
    `delete from public.packages p where p.key like 'qa\\_edit\\_%' and not exists (select 1 from public.subscriptions s where s.package_id = p.id)`,
  );
});

test("plan editor: limits, features and currency changes show in the tenant detail and on /pricing (5.1.4)", async ({
  browser,
}) => {
  test.setTimeout(600_000);
  const slug = unique("qa-edit");
  const owner = `${unique("plat-edit")}@example.test`;
  await createUser(owner);
  await createOrganizationAs(owner, "QA Plan Edit", slug);
  const org = orgId(slug);
  const current = `from public.subscriptions where org_id = '${org}' and status in ('trialing','active','past_due')`;
  const originalPackage = sql(`select package_id ${current}`);
  const key = unique("qa_edit").replace(/-/g, "_");
  const name = `QA Limits ${key.slice(-6)}`; // not "Edit": the row's link is found by that word

  const { ctx, page: admin } = await adminPage(browser, "platform admin sign in");
  const pricing = await browser.newContext(test.info().project.use);
  const visitor = await pricing.newPage();
  const field = (n: string) => admin.locator(`input[name="${n}"]`);
  // The three "No limit" boxes follow the order of the fields: locations, staff, tables.
  const noLimit = (n: number) => admin.getByRole("checkbox", { name: "No limit" }).nth(n);
  const feature = (label: string) => admin.getByRole("checkbox", { name: label, exact: true });

  /** What /pricing says about this plan: its card, and its column of the comparison table. */
  const onPricing = async () => {
    await visitor.goto("/pricing", { timeout: 120_000 });
    const card = visitor
      .getByRole("listitem")
      .filter({ has: visitor.getByRole("heading", { level: 2, name }) });
    // The cards stream in after the heading; after an edit the cached copy is read again.
    await expect(card).toBeVisible({ timeout: 60_000 });
    const headers = await visitor.getByRole("columnheader").allTextContents();
    const column = headers.indexOf(name) - 1; // the first column holds the row headers
    const compare = (row: string) =>
      visitor
        .getByRole("row")
        .filter({ has: visitor.getByRole("rowheader", { name: row, exact: true }) })
        .getByRole("cell")
        .nth(column);
    return { card, compare };
  };

  try {
    // Create: limits of 2, unlimited and 10, one feature, in rupiah.
    await admin.goto("/admin/packages/new", { timeout: 120_000 });
    await waitForHydratedForm(admin, "new plan form");
    await field("key").fill(key);
    await field("name").fill(name);
    await admin.getByRole("switch", { name: "Show on the pricing page" }).check();
    await field("sortOrder").fill("95");
    await field("priceMonthly").fill("25000");
    await field("priceYearly").fill("250000");
    await field("maxLocations").fill("2");
    await noLimit(1).check();
    await field("maxTables").fill("10");
    await feature("Reservations").check();
    await admin.getByRole("button", { name: "Create plan" }).click();
    await expect
      .poll(() => sql(`select count(*) from public.packages where key = '${key}'`), {
        timeout: 60_000,
      })
      .toBe("1");

    // Put the restaurant on it, as test data: no screen moves a restaurant to another plan yet.
    sql(
      `update public.subscriptions set package_id = (select id from public.packages where key = '${key}') where org_id = '${org}' and status in ('trialing','active','past_due')`,
    );

    // Warm the public page with the old values, so a stale cache would show.
    let plan = await onPricing();
    await expect(plan.card).toContainText("Rp 25.000 per month");
    await expect(plan.card).toContainText("Locations: 2");
    await expect(plan.card).toContainText("Staff members: Unlimited");

    // Edit: every limit, two features (one on, one off) and the currency.
    await editPackage(
      admin,
      name,
      async (p) => {
        await waitForHydratedForm(p, "edit plan form");
        await field("currency").fill("USD");
        await field("priceMonthly").fill("12");
        await field("priceYearly").fill("120");
        await field("maxLocations").fill("7");
        await noLimit(1).uncheck();
        await field("maxStaff").fill("9");
        await noLimit(2).check();
        await feature("Reservations").uncheck();
        await feature("Loyalty").check();
      },
      /1 restaurant/,
    );
    await expect
      .poll(
        () =>
          sql(
            `select concat_ws('|', currency, price_monthly, price_yearly, max_locations, max_staff, coalesce(max_tables::text, 'none'), feature_reservations::text, feature_loyalty::text) from public.packages where key = '${key}'`,
          ),
        { timeout: 60_000 },
      )
      .toBe("USD|12|120|7|9|none|false|true");

    // The editor shows the saved values again after a reload.
    await admin.reload();
    await expect(field("currency")).toHaveValue("USD", { timeout: 60_000 });
    await expect(field("maxStaff")).toHaveValue("9");
    await expect(noLimit(2)).toBeChecked();
    await expect(feature("Loyalty")).toBeChecked();
    await expect(feature("Reservations")).not.toBeChecked();

    // Tenant detail: usage is shown against the new limits.
    await admin.goto(`/admin/tenants/${org}`, { timeout: 120_000 });
    const usage = admin.getByRole("region", { name: "Usage and limits" });
    await expect(usage).toContainText("1 of 7", { timeout: 60_000 });
    await expect(usage).toContainText("1 of 9");
    await expect(usage).toContainText("0 (no limit)");
    await expect(admin.getByRole("row", { name: new RegExp(name) })).toBeVisible();

    // The public page follows at once.
    plan = await onPricing();
    await expect(plan.card).toContainText("USD 12 per month", { timeout: 20_000 });
    await expect(plan.card).toContainText("USD 120 per year");
    await expect(plan.card).toContainText("Locations: 7");
    await expect(plan.card).toContainText("Staff members: 9");
    await expect(plan.card).toContainText("Tables: Unlimited");
    await expect(plan.compare("Reservations")).toContainText("Not included");
    await expect(plan.compare("Loyalty")).toHaveText(/^✓Included$/);
  } finally {
    sql(
      `update public.subscriptions set package_id = '${originalPackage}' where org_id = '${org}'`,
    );
    await pricing.close();
    await ctx.close();
  }
});

/** The next Server Action's reply: by then it has saved and refreshed its cache tags. */
const actionAnswered = (page: Page) =>
  page.waitForResponse(
    (r) => r.request().method() === "POST" && !!r.request().headers()["next-action"],
    { timeout: 60_000 },
  );

test("a long plan name wraps on /pricing and /id/pricing at 320 px (B1-T27)", async ({
  browser,
}) => {
  test.setTimeout(420_000);
  // The longest a name may be (80), as one unbreakable word: the worst case for the cards and the table.
  const key = unique("qa_edit_long").replace(/-/g, "_");
  const name = `QA${key.slice(-6)}${"W".repeat(72)}`;
  const { ctx, page: admin } = await adminPage(browser, "platform admin sign in");
  const phone = await browser.newContext({ viewport: { width: 320, height: 700 } });
  const visitor = await phone.newPage();
  try {
    // Through the screen, so the cached public plan list is refreshed.
    await admin.goto("/admin/packages/new", { timeout: 120_000 });
    await waitForHydratedForm(admin, "new plan form");
    await admin.locator('input[name="key"]').fill(key);
    await admin.locator('input[name="name"]').fill(name);
    await admin.getByRole("switch", { name: "Show on the pricing page" }).check();
    await admin.locator('input[name="sortOrder"]').fill("99");
    await admin.locator('input[name="priceMonthly"]').fill("25000");
    await admin.locator('input[name="priceYearly"]').fill("250000");
    const created = actionAnswered(admin);
    await admin.getByRole("button", { name: "Create plan" }).click();
    await created;
    await expect
      .poll(() => sql(`select count(*) from public.packages where key = '${key}'`), {
        timeout: 60_000,
      })
      .toBe("1");

    for (const path of ["/pricing", "/id/pricing"]) {
      await visitor.goto(path, { timeout: 120_000 });
      await expect(visitor.getByRole("heading", { level: 2, name })).toBeVisible({
        timeout: 60_000,
      });
      await expect(visitor.getByRole("columnheader", { name })).toBeAttached();
      const width = await visitor.evaluate(() => document.documentElement.scrollWidth);
      expect(width, `${path} is as wide as the window`).toBeLessThanOrEqual(321);
      const button = visitor.getByRole("link", { name: new RegExp(name) });
      expect(
        await button.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        `${path}: the plan's button shows its whole text`,
      ).toBe(true);
    }
  } finally {
    // The plan must not stay public for later tests. Hidden through the screen first, because only
    // that refreshes the cached public plan list; then the row is removed.
    const id = sql(`select id from public.packages where key = '${key}'`);
    if (id) {
      await admin.goto(`/admin/packages/${id}`, { timeout: 120_000 });
      await waitForHydratedForm(admin, "plan editor");
      await admin.getByRole("switch", { name: "Show on the pricing page" }).uncheck();
      // Not "Plan saved.": a save that changes a value shows it only for a moment (BUG-026).
      const hidden = actionAnswered(admin);
      await admin.getByRole("button", { name: "Save changes" }).click();
      await hidden;
      expect(sql(`select is_public from public.packages where id = '${id}'`)).toBe("f");
      sql(`delete from public.packages where key = '${key}'`);
      await visitor.goto("/pricing", { timeout: 120_000 });
      await expect(visitor.getByRole("heading", { level: 2, name })).toHaveCount(0);
    }
    await phone.close();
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
