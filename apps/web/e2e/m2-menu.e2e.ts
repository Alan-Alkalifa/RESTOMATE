import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { drag, go, openDialog, restaurant, seedItems, signIn } from "./support/menu";
import { sql } from "./support/onboarding";
import { acceptInvitationAs, createUser, inviteCashierToLocations, unique } from "./support/users";

// M2-QA-03 (MVA-T28). The menu through its screens on the desktop and 1280x800 tablet projects:
// authoring and images, location prices and roles, order and publishing, live updates (timed), and the
// sample-data quick start. The database rules have their own pgTAP files; midnight is in
// m2-menu-midnight.e2e.ts.

const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==",
  "base64",
);
const WEBP_1PX = Buffer.from("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA", "base64");
const file = (name: string, mimeType: string, buffer: Buffer) => ({ name, mimeType, buffer });

const publicUrl = (path: string) =>
  `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/menu-images/${path}`;

async function save(page: Page) {
  await page.getByRole("button", { name: "Save item" }).click();
}

test("authoring: category, item with tax, tags, variants, a modifier group and an image", async ({
  page,
}) => {
  test.setTimeout(600_000);
  const r = await restaurant(page);
  const item = () =>
    sql(
      `select concat_ws('|', price, tax_bps, array_to_string(dietary_tags, ','), is_published) from public.menu_items where org_id = '${r.orgId}'`,
    );
  const imagePath = () =>
    sql(`select coalesce(image_path, '') from public.menu_items where org_id = '${r.orgId}'`);
  const objects = () =>
    sql(
      `select count(*) from storage.objects where bucket_id = 'menu-images' and name like '${r.orgId}/%'`,
    );

  await go(page, `/app/${r.slug}/menu`, "Menu");
  let dialog = await openDialog(
    page,
    page.getByRole("button", { name: "Add your first category" }),
  );
  await dialog.getByLabel("Name", { exact: true }).fill("Food");
  await dialog.getByRole("button", { name: "Save category" }).click();
  await expect(page.getByText("Category added.")).toBeVisible({ timeout: 60_000 });

  await page.getByRole("link", { name: "Add item" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "New item" })).toBeVisible({
    timeout: 90_000,
  });
  await expect(async () => {
    await page.getByLabel("Name", { exact: true }).fill("Soto Ayam");
    await page.getByRole("button", { name: "Add variant" }).click({ timeout: 5_000 });
    await expect(page.getByLabel("Variant 1 name")).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 90_000 });
  await page.getByLabel("Price", { exact: true }).fill("20000");
  await page.getByLabel("Custom rate").check();
  await page.getByLabel("Tax rate").fill("10");
  await page.getByLabel("Halal").check();
  await page.getByLabel("Spicy").check();
  await page.getByLabel("Variant 1 name").fill("Regular");
  await page.getByLabel("Variant 1 price").fill("20000");
  await page.getByRole("button", { name: "Add variant" }).click();
  await page.getByLabel("Variant 2 name").fill("Large");
  await page.getByLabel("Variant 2 price").fill("27000");
  await page.getByLabel("Default").nth(1).check();

  // A modifier group: a maximum under the minimum is refused, then a required single choice.
  dialog = await openDialog(page, page.getByRole("button", { name: "New group" }));
  await dialog.getByLabel("Group name").fill("Spice level");
  await dialog.getByLabel("Choice 1 name").fill("Mild");
  await dialog.getByLabel("Fewest choices").fill("2");
  await dialog.getByLabel("Most choices").fill("1");
  await dialog.getByRole("button", { name: "Create and attach" }).click();
  await expect(dialog).toContainText("The most choices can't be fewer than the least");
  expect(sql(`select count(*) from public.modifier_groups where org_id = '${r.orgId}'`)).toBe("0");
  await dialog.getByLabel("Fewest choices").fill("1");
  await dialog.getByRole("button", { name: "Create and attach" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByText("Guests choose exactly 1.")).toBeVisible({ timeout: 60_000 });

  // Refused in the browser: the wrong type, and over 2 MB.
  const chooser = page.getByLabel("Choose an image").filter({ visible: true });
  await chooser.setInputFiles(file("a.gif", "image/gif", Buffer.from("GIF89a")));
  await expect(page.getByText("Use a JPEG, PNG or WebP image.")).toBeVisible();
  const big = Buffer.concat([PNG_1PX, Buffer.alloc(2 * 1024 * 1024)]);
  await chooser.setInputFiles(file("big.png", "image/png", big));
  await expect(page.getByText("The image is over 2 MB.")).toBeVisible();

  // Refused by the server: text that calls itself a PNG. The item itself is saved.
  await chooser.setInputFiles(file("fake.png", "image/png", Buffer.from("<svg></svg>")));
  await page.getByLabel("Published").check();
  await save(page);
  await expect(page.getByText("The item was saved, but not the image.").first()).toBeVisible({
    timeout: 90_000,
  });
  expect(item()).toBe("20000|1000|halal,spicy|t");
  expect(imagePath()).toBe("");
  expect(objects()).toBe("0");

  await chooser.setInputFiles(file("soto.png", "image/png", PNG_1PX));
  await save(page);
  await page.waitForURL(new RegExp(`/app/${r.slug}/menu$`), { timeout: 90_000 });
  expect(
    sql(
      `select string_agg(name || ':' || price || ':' || is_default, ',' order by sort_order) from public.item_variants where org_id = '${r.orgId}'`,
    ),
  ).toBe("Regular:20000:false,Large:27000:true");
  expect(
    sql(
      `select min_select || '/' || max_select from public.modifier_groups where org_id = '${r.orgId}'`,
    ),
  ).toBe("1/1");
  const itemId = sql(`select id from public.menu_items where org_id = '${r.orgId}'`);
  const first = imagePath();
  expect(first).toMatch(new RegExp(`^${r.orgId}/${itemId}/[0-9a-f]{32}\\.png$`));
  const served = await page.request.get(publicUrl(first));
  expect(served.status()).toBe(200);
  expect(served.headers()["content-type"]).toBe("image/png");
  const thumbnail = page.locator(`img[src$="${first}"]`);
  await expect(thumbnail).toBeVisible({ timeout: 60_000 });
  await expect
    .poll(() => thumbnail.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);

  // Replace, then remove: one object at most for the item.
  await page.getByRole("link", { name: "Edit Soto Ayam" }).click();
  await expect(page.getByAltText("Item image").filter({ visible: true })).toBeVisible({
    timeout: 90_000,
  });
  await expect(async () => {
    await chooser.setInputFiles(file("soto.webp", "image/webp", WEBP_1PX));
    await expect(page.getByText("soto.webp")).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
  await save(page);
  await page.waitForURL(new RegExp(`/app/${r.slug}/menu$`), { timeout: 90_000 });
  expect(imagePath()).toMatch(/\.webp$/);
  expect(objects()).toBe("1");

  await page.getByRole("link", { name: "Edit Soto Ayam" }).click();
  await expect(async () => {
    await page.getByRole("button", { name: "Remove image" }).click({ timeout: 5_000 });
    await expect(page.getByAltText("Item image").filter({ visible: true })).toHaveCount(0, {
      timeout: 3_000,
    });
  }).toPass({ timeout: 90_000 });
  await save(page);
  await page.waitForURL(new RegExp(`/app/${r.slug}/menu$`), { timeout: 90_000 });
  expect(imagePath()).toBe("");
  expect(objects()).toBe("0");
});

test("adding a second item starts from an empty form", async ({ page }) => {
  test.setTimeout(420_000);
  const r = await restaurant(page);
  sql(
    `insert into public.menu_categories (org_id, name, sort_order) values ('${r.orgId}', 'Food', 0)`,
  );
  const items = () =>
    sql(
      `select string_agg(name || ':' || price, ',' order by created_at) from public.menu_items where org_id = '${r.orgId}'`,
    );
  await go(page, `/app/${r.slug}/menu`, "Menu");
  const name = page.getByLabel("Name", { exact: true }).filter({ visible: true });
  const price = page.getByLabel("Price", { exact: true }).filter({ visible: true });
  for (const [dish, amount, stored] of [
    ["Soto", "20000", "Soto:20000"],
    ["Rawon", "30000", "Soto:20000,Rawon:30000"],
  ] as const) {
    await page.getByRole("link", { name: "Add item" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "New item" })).toBeVisible({
      timeout: 90_000,
    });
    await expect.soft(name, `the form for ${dish} starts empty`).toHaveValue("");
    await expect.soft(price).toHaveValue("");
    await expect(async () => {
      await name.fill(dish);
      await price.fill(amount);
      await page.getByRole("button", { name: "Save item" }).click({ timeout: 5_000 });
      await page.waitForURL(new RegExp(`/app/${r.slug}/menu$`), { timeout: 15_000 });
    }).toPass({ timeout: 90_000 });
    await expect.soft.poll(items, { timeout: 15_000 }).toBe(stored);
  }
});

test("reopening an item shows what is stored now (BUG-020)", async ({ page }) => {
  test.setTimeout(420_000);
  const r = await restaurant(page);
  seedItems(r.orgId, "Food", ["Soto"]);
  const price = () => sql(`select price from public.menu_items where org_id = '${r.orgId}'`);
  const field = page.getByLabel("Price", { exact: true }).filter({ visible: true });
  const openEditor = async () => {
    await expect(async () => {
      if (!(await page.getByRole("link", { name: "Edit Soto" }).isVisible()))
        await page.getByRole("button", { name: "Expand all" }).click({ timeout: 5_000 });
      await page.getByRole("link", { name: "Edit Soto" }).click({ timeout: 5_000 });
      await expect(field).toBeVisible({ timeout: 10_000 });
    }).toPass({ timeout: 90_000 });
  };
  await go(page, `/app/${r.slug}/menu`, "Menu");
  await openEditor();
  await expect(field).toHaveValue("20000");
  await page.getByRole("link", { name: "Back to menu" }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Menu" })).toBeVisible({
    timeout: 60_000,
  });
  sql(`update public.menu_items set price = 55000 where org_id = '${r.orgId}'`); // a colleague
  await openEditor();
  await expect.soft(field, "the newer price is shown").toHaveValue("55000");
  await page.getByRole("button", { name: "Save item" }).click();
  await page.waitForURL(/\/menu$/, { timeout: 60_000 });
  expect(price(), "saving does not undo it").toBe("55000");
});

test("location prices and hiding inherit from the menu; a cashier only marks sold out", async ({
  page,
  browser,
}) => {
  test.setTimeout(600_000);
  const r = await restaurant(page);
  seedItems(r.orgId, "Food", ["Soto Ayam", "Rawon"]);
  sql(
    `update public.menu_items set is_published = false where org_id = '${r.orgId}' and name = 'Rawon'`,
  );
  sql(
    `insert into public.locations (org_id, name, timezone, currency) select org_id, 'Harbour', timezone, currency from public.locations where id = '${r.main}'`,
  );
  const harbour = sql(
    `select id from public.locations where org_id = '${r.orgId}' and name = 'Harbour'`,
  );
  const row = (name: string) =>
    page
      .getByRole("list", { name: "Items of Food" })
      .getByRole("listitem")
      .filter({ hasText: name });
  const at = (location: string) =>
    go(page, `/app/${r.slug}/menu/availability?location=${location}`, "Prices and sold out");

  await at(r.main);
  await expect(row("Rawon")).toContainText("Draft: guests don't see it at any location.");
  await expect(row("Rawon"), "a draft is not hidden by this location").not.toContainText(
    "Hidden here",
  );

  let dialog = await openDialog(page, page.getByRole("button", { name: "Change Soto Ayam here" }));
  await dialog.getByLabel("Price here").fill("31000");
  await dialog.getByRole("button", { name: "Save for this location" }).click();
  await expect(row("Soto Ayam")).toContainText("Changed here", { timeout: 60_000 });
  await expect(row("Soto Ayam")).toContainText("31.000");

  dialog = await openDialog(page, page.getByRole("button", { name: "Change Rawon here" }));
  await dialog.getByLabel("Show at this location").uncheck();
  await dialog.getByRole("button", { name: "Save for this location" }).click();
  await expect(row("Rawon")).toContainText("Hidden here", { timeout: 60_000 });

  sql(
    `update public.menu_items set price = 25000 where org_id = '${r.orgId}' and name = 'Soto Ayam'`,
  );
  await at(harbour);
  await expect(row("Soto Ayam"), "the other location follows the menu").toContainText("25.000");
  await expect(row("Soto Ayam")).toContainText("Price from the menu");
  await expect(row("Rawon")).not.toContainText("Hidden here");
  await at(r.main);
  await expect(row("Soto Ayam"), "the override stays").toContainText("31.000");

  dialog = await openDialog(page, page.getByRole("button", { name: "Change Soto Ayam here" }));
  await dialog.getByRole("button", { name: "Reset to the menu" }).click();
  await expect(row("Soto Ayam")).toContainText("Price from the menu", { timeout: 60_000 });
  await expect(row("Soto Ayam")).toContainText("25.000");

  // A cashier of Main: sells out and back, changes nothing else.
  const cashier = `${unique("m2menu-cashier")}@example.test`;
  const secret = randomBytes(32).toString("base64url");
  await createUser(cashier);
  await inviteCashierToLocations(r.email, r.slug, cashier, secret, [r.main]);
  await acceptInvitationAs(cashier, secret);
  const context = await browser.newContext();
  const till = await context.newPage();
  await signIn(till, cashier);
  await go(till, `/app/${r.slug}/menu/availability`, "Prices and sold out");
  const toggle = till.getByRole("button", { name: "Sold out today: Soto Ayam" });
  await expect(async () => {
    if ((await toggle.getAttribute("aria-pressed")) === "false")
      await toggle.click({ timeout: 5_000 });
    await expect(toggle).toHaveAttribute("aria-pressed", "true", { timeout: 5_000 });
  }).toPass({ timeout: 90_000 });
  await expect(till.getByRole("button", { name: /^Change .* here$/ })).toHaveCount(0);
  await go(till, `/app/${r.slug}/menu`, "Menu");
  await expect(till.getByRole("link", { name: "Add item" })).toHaveCount(0);
  await expect(
    till.getByRole("button", { name: /^(Publish|Unpublish|Archive|Move) / }),
  ).toHaveCount(0);
  await context.close();
});

test("order by keyboard and by drag, publish, archive and restore", async ({ page }, testInfo) => {
  test.setTimeout(600_000);
  const touch = Boolean(testInfo.project.use.hasTouch);
  const r = await restaurant(page);
  seedItems(r.orgId, "Food", ["Soto", "Rawon", "Bakso"], 0);
  seedItems(r.orgId, "Drinks", ["Teh"], 1);
  const order = (table: string, where = "true") =>
    sql(
      `select string_agg(name, ',' order by sort_order) from public.${table} where org_id = '${r.orgId}' and ${where}`,
    );
  const food = () => order("menu_items", "name <> 'Teh'");

  await go(page, `/app/${r.slug}/menu`, "Menu");
  await expect(async () => {
    if (!(await page.getByText("Soto", { exact: true }).isVisible()))
      await page.getByRole("button", { name: "Expand all" }).click({ timeout: 5_000 });
    await expect(page.getByText("Soto", { exact: true })).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 90_000 });

  // Keyboard only: focus the button and press Enter.
  await page.getByRole("button", { name: "Move Drinks up" }).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => order("menu_categories"), { timeout: 60_000 }).toBe("Drinks,Food");
  await page.getByRole("button", { name: "Move Soto down" }).focus();
  await page.keyboard.press("Enter");
  await expect.poll(food, { timeout: 60_000 }).toBe("Rawon,Soto,Bakso");
  await expect(page.getByRole("button", { name: "Move Soto down" }), "focus stays").toBeFocused();

  // Drag from the grip.
  await drag(
    page,
    page.getByTitle("Drag to move Bakso"),
    page.getByTitle("Drag to move Rawon"),
    touch,
  );
  await expect.poll(food, { timeout: 60_000 }).toBe("Bakso,Rawon,Soto");
  await page.getByRole("button", { name: "Collapse all" }).click();
  await drag(
    page,
    page.getByTitle("Drag to move Food"),
    page.getByTitle("Drag to move Drinks"),
    touch,
  );
  await expect.poll(() => order("menu_categories"), { timeout: 60_000 }).toBe("Food,Drinks");
  await page.reload();
  await expect(async () => {
    if (!(await page.getByText("Soto", { exact: true }).isVisible()))
      await page.getByRole("button", { name: "Expand all" }).click({ timeout: 5_000 });
    await expect(page.getByText("Soto", { exact: true })).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 90_000 });
  await expect(page.getByTitle(/^Drag to move (Bakso|Rawon|Soto)$/)).toHaveCount(3);
  expect(
    await page
      .getByTitle(/^Drag to move (Bakso|Rawon|Soto)$/)
      .evaluateAll((all) => all.map((el) => el.getAttribute("title")!.split(" ").pop())),
  ).toEqual(["Bakso", "Rawon", "Soto"]);

  const state = () =>
    sql(
      `select is_published || '/' || (archived_at is not null) from public.menu_items where org_id = '${r.orgId}' and name = 'Soto'`,
    );
  await page.getByRole("button", { name: "Unpublish Soto" }).click();
  await expect.poll(state, { timeout: 60_000 }).toBe("false/false");
  await page.getByRole("button", { name: "Publish Soto", exact: true }).click();
  await expect.poll(state, { timeout: 60_000 }).toBe("true/false");
  const dialog = await openDialog(page, page.getByRole("button", { name: "Archive Soto" }));
  await dialog.getByRole("button", { name: "Archive item" }).click();
  await expect.poll(state, { timeout: 60_000 }).toBe("false/true");
  await page.getByLabel("Show").selectOption({ label: "Archived" });
  await page.getByRole("button", { name: "Restore Soto" }).click();
  await expect.poll(state, { timeout: 60_000 }).toBe("false/false");
});

test("another open screen is told of a change within 2 seconds (M2-BE-10)", async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(600_000);
  const r = await restaurant(page);
  seedItems(r.orgId, "Food", ["Soto Ayam"]);
  const context = await browser.newContext();
  const watcher = await context.newPage();
  // When the other screen is told, apart from when it has repainted.
  let told = 0;
  // The first re-read sent after the message, so an unrelated request is never counted.
  let asked = 0;
  let answered = 0;
  let reread: unknown;
  watcher.on("request", (request) => {
    if (!told || asked || !request.headers().rsc) return;
    asked = Date.now();
    reread = request;
  });
  watcher.on("requestfinished", (request) => {
    if (request === reread) answered ||= Date.now();
  });
  watcher.on("websocket", (socket) =>
    socket.on("framereceived", ({ payload }) => {
      if (String(payload).includes("menu_changed")) told ||= Date.now();
    }),
  );
  await signIn(watcher, r.email);
  const path = `/app/${r.slug}/menu/availability`;
  await go(page, path, "Prices and sold out");
  await go(watcher, path, "Prices and sold out");

  const mine = page.getByRole("button", { name: "Sold out today: Soto Ayam" });
  const theirs = watcher.getByRole("button", { name: "Sold out today: Soto Ayam" });
  // Warm up, unmeasured: the channel joins and the dev server compiles the action.
  await expect(async () => {
    const want = (await mine.getAttribute("aria-pressed")) === "true" ? "false" : "true";
    await mine.click({ timeout: 5_000 });
    await expect(mine).toHaveAttribute("aria-pressed", want, { timeout: 5_000 });
    await expect(theirs).toHaveAttribute("aria-pressed", want, { timeout: 5_000 });
  }).toPass({ timeout: 120_000 });

  /** From the click here to the message and to the change on the other screen, in ms. */
  const timed = async (act: () => Promise<unknown>, seen: () => Promise<unknown>) => {
    const done = seen().then(() => Date.now());
    told = 0;
    asked = 0;
    answered = 0;
    const start = Date.now();
    await act();
    const shown = (await done) - start;
    return {
      shown,
      message: told ? told - start : -1,
      asked: asked ? asked - start : -1,
      answered: answered ? answered - start : -1,
    };
  };
  const times: Awaited<ReturnType<typeof timed>>[] = [];
  let pressed = (await mine.getAttribute("aria-pressed")) === "true";
  for (let i = 0; i < 6; i += 1) {
    // Both screens settled on the same state before each toggle.
    await expect(mine).toHaveAttribute("aria-pressed", String(pressed), { timeout: 30_000 });
    await expect(theirs).toHaveAttribute("aria-pressed", String(pressed), { timeout: 30_000 });
    await page.waitForTimeout(2_000);
    pressed = !pressed;
    times.push(
      await timed(
        () => mine.click(),
        () =>
          watcher.waitForFunction(
            (want) =>
              document
                .querySelector('[aria-label="Sold out today: Soto Ayam"]')
                ?.getAttribute("aria-pressed") === want,
            String(pressed),
            { polling: 20, timeout: 20_000 },
          ),
      ),
    );
  }

  // A location price, then the shared menu (publish) on the other screen.
  const dialog = await openDialog(
    page,
    page.getByRole("button", { name: "Change Soto Ayam here" }),
  );
  await dialog.getByLabel("Price here").fill("42000");
  const price = await timed(
    () => dialog.getByRole("button", { name: "Save for this location" }).click(),
    () => watcher.getByText("42.000").waitFor({ timeout: 20_000 }),
  );
  await go(page, `/app/${r.slug}/menu`, "Menu");
  await go(watcher, `/app/${r.slug}/menu`, "Menu");
  for (const screen of [page, watcher])
    await expect(async () => {
      const show = screen.getByRole("button", { name: "Unpublish Soto Ayam" });
      const hide = screen.getByRole("button", { name: "Publish Soto Ayam", exact: true });
      if (!(await show.or(hide).isVisible()))
        await screen.getByRole("button", { name: "Expand all" }).click({ timeout: 5_000 });
      await expect(show.or(hide)).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 90_000 });
  await watcher.waitForTimeout(3_000);
  const publish = await timed(
    () => page.getByRole("button", { name: "Unpublish Soto Ayam" }).click(),
    () =>
      watcher
        .getByRole("button", { name: "Publish Soto Ayam", exact: true })
        .waitFor({ timeout: 20_000 }),
  );

  const all = [...times, price, publish];
  const line = (t: (typeof all)[number]) => `${t.message}/${t.asked}/${t.answered}/${t.shown}`;
  const report = `message/re-read sent/answered/on screen ms: sold out ${times.map(line).join(", ")}; price ${line(price)}; unpublish ${line(publish)}`;
  console.log(`[${testInfo.project.name}] live updates: ${report}`);
  testInfo.annotations.push({ type: "live updates", description: report });
  // M2-BE-10 is about the subscriber being told. The repaint re-reads the whole page and is slower: a
  // known limit, recorded above (PLAN 4.1.3 is an M4 line, on the POS and customer screens).
  const messages = all.map((t) => t.message).filter((ms) => ms >= 0);
  expect(messages.length, report).toBeGreaterThanOrEqual(6);
  for (const ms of messages) expect.soft(ms, report).toBeLessThanOrEqual(2_000);
  await context.close();
});

test("sample data: added once, and only as many tables as the plan allows", async ({
  page,
  context,
}) => {
  test.setTimeout(600_000);
  const made = (orgId: string) =>
    sql(
      `select (select count(*) from public.menu_items where org_id = '${orgId}') || '/' || (select count(*) from public.tables where org_id = '${orgId}') || '/' || (select count(*) from public.sample_data_runs where org_id = '${orgId}')`,
    );
  const r = await restaurant(page);
  const welcome = "Welcome to QA Menu Cafe";
  await go(page, `/app/${r.slug}`, welcome);
  const stale = await context.newPage();
  await go(stale, `/app/${r.slug}`, welcome);
  const accept = page.getByRole("button", { name: "Add samples" });
  await expect(async () => {
    if (await accept.isVisible()) await accept.click({ timeout: 5_000 });
    await expect(page.getByRole("status").filter({ hasText: "Sample menu added" })).toBeVisible({
      timeout: 15_000,
    });
  }).toPass({ timeout: 120_000 });
  await expect(page.getByText("Sample menu added, with 6 tables.")).toBeVisible();
  expect(made(r.orgId)).toBe("5/6/1");
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: welcome })).toBeVisible({
    timeout: 90_000,
  });
  await expect(page.getByRole("button", { name: "Add samples" })).toHaveCount(0);
  console.log(
    `checklist after samples: ${(await page.getByRole("main").innerText()).replace(/\s+/g, " ")}`,
  );

  // The offer still open in another tab adds nothing.
  await stale.getByRole("button", { name: "Add samples" }).click();
  await expect(stale.getByText("The samples were added before, so nothing changed.")).toBeVisible({
    timeout: 60_000,
  });
  expect(made(r.orgId)).toBe("5/6/1");

  // Room for four more tables only.
  await context.clearCookies();
  const small = await restaurant(page);
  const room = Number(sql(`select max_tables from public.packages where key = 'growth'`));
  sql(
    `insert into public.areas (org_id, location_id, name, sort_order) values ('${small.orgId}', '${small.main}', 'Hall', 0)`,
  );
  sql(
    `insert into public.tables (org_id, location_id, area_id, label, capacity)
     select '${small.orgId}', '${small.main}', (select id from public.areas where org_id = '${small.orgId}'), 'H' || n, 2
     from generate_series(1, ${room - 4}) n`,
  );
  await go(page, `/app/${small.slug}`, welcome);
  await expect(async () => {
    const button = page.getByRole("button", { name: "Add samples" });
    if (await button.isVisible()) await button.click({ timeout: 5_000 });
    await expect(
      page.getByText("Sample menu added. Your plan's table limit left room for 4 of 6 tables."),
    ).toBeVisible({ timeout: 15_000 });
  }).toPass({ timeout: 120_000 });
  expect(made(small.orgId)).toBe(`5/${room}/1`);
});
