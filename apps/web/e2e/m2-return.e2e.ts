import { expect, test, type Browser, type Page } from "@playwright/test";
import { sql } from "./support/onboarding";
import { openDialog, restaurant, seedItems, signIn } from "./support/menu";

// MVA-T28, BUG-020 retest (MVA-T38): every M2 create and edit screen. Next keeps a left page alive,
// so on return (by link, Back or Forward) each must show what is stored, and a second "add" must
// start empty. One test per screen. The colleague works in a second signed-in browser, through the
// screens: a write straight to the database would not clear the server's cache tags.

type How = "link" | "back" | "forward";
const HOWS: How[] = ["link", "back", "forward"];

const settle = (page: Page) => page.waitForTimeout(2_500);
const shownLink = (page: Page, href: string) =>
  page.locator(`a[href="${href}"]`).filter({ visible: true }).first();
const dialogs = (page: Page) => page.getByRole("dialog").filter({ visible: true });
const at = (page: Page) => new URL(page.url()).pathname;

async function follow(page: Page, href: string) {
  await expect(async () => {
    if (at(page) !== href) await shownLink(page, href).click({ timeout: 5_000 });
    await page.waitForURL((u) => u.pathname === href, { timeout: 15_000 });
  }).toPass({ timeout: 60_000 });
  await settle(page);
}

/**
 * From the screen, goes to the dashboard, runs `change` (a colleague, straight in the database) and
 * comes back the given way. `routes` are the links from the dashboard to the screen.
 */
async function away(
  page: Page,
  slug: string,
  routes: string[],
  how: How,
  change: () => Promise<void>,
) {
  const home = `/app/${slug}`;
  const screen = routes.at(-1)!;
  const walk = async () => {
    for (const href of routes) await follow(page, href);
  };
  await follow(page, home);
  if (how === "link") {
    await change();
    await walk();
  } else if (how === "back") {
    await change();
    await page.goBack();
  } else {
    await walk();
    await page.goBack();
    await settle(page);
    await change();
    await page.goForward();
  }
  await page.waitForURL((u) => u.pathname === screen);
  await settle(page);
}

async function open(page: Page, slug: string, routes: string[]) {
  await page.goto(`/app/${slug}`);
  await settle(page);
  for (const href of routes) await follow(page, href);
}

const value = (query: string) => sql(query);

/** The same owner on another device. `edit` opens a screen, runs one change and waits for it. */
async function colleague(browser: Browser, email: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, email);
  return page;
}
async function edit(
  page: Page,
  path: string,
  button: () => ReturnType<Page["getByRole"]>,
  fill: [string, string][],
  submit: string,
) {
  await page.goto(path);
  await settle(page);
  await openDialog(page, button());
  for (const [label, text] of fill) await field(page, label).fill(text);
  await dialogs(page).getByRole("button", { name: submit }).click();
  await expect(dialogs(page)).toHaveCount(0, { timeout: 30_000 });
}
const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name }).filter({ visible: true }).first();
const field = (page: Page, label: string) =>
  dialogs(page).getByLabel(label, { exact: false }).first();

/** Submits the open dialog without touching it. */
async function saveAsIs(page: Page, button: string) {
  await dialogs(page).getByRole("button", { name: button }).click();
  await expect(dialogs(page)).toHaveCount(0, { timeout: 30_000 });
}

/** A dialog left open when the page is left is not there on return. */
async function leftOpen(page: Page, slug: string, routes: string[]) {
  await page.goBack();
  await settle(page);
  await page.goForward();
  await page.waitForURL((u) => u.pathname === routes.at(-1));
  await settle(page);
  await expect.soft(dialogs(page), "a dialog left open is closed on return").toHaveCount(0);
}

test("locations: a second add starts empty, returns show stored values", async ({
  page,
  browser,
}) => {
  test.setTimeout(600_000);
  const r = await restaurant(page);
  const b = await colleague(browser, r.email);
  sql(
    `update public.subscriptions set package_id=(select id from public.packages order by max_locations desc nulls first limit 1) where org_id='${r.orgId}'`,
  );
  const routes = [`/app/${r.slug}/locations`];
  await open(page, r.slug, routes);
  const add = () =>
    page.getByRole("button", { name: "Add location" }).filter({ visible: true }).first();
  for (const name of ["Harbour", "Uptown"]) {
    await openDialog(page, add());
    await expect.soft(field(page, "Location name"), `form for ${name} is empty`).toHaveValue("");
    await field(page, "Location name").fill(name);
    await dialogs(page).getByRole("button", { name: "Add location" }).click();
    await expect(dialogs(page)).toHaveCount(0, { timeout: 30_000 });
  }
  const names = () =>
    value(
      `select string_agg(name, ',' order by name) from public.locations where org_id='${r.orgId}' and id<>'${r.main}'`,
    );
  expect(names()).toBe("Harbour,Uptown");
  let current = "Harbour";
  const tax = value(
    `select tax_bps from public.locations where org_id='${r.orgId}' and name='Harbour'`,
  );
  for (const how of HOWS) {
    const next = `Harbour ${how}`;
    await away(page, r.slug, routes, how, () =>
      edit(
        b,
        routes[0],
        () =>
          b
            .getByRole("row")
            .filter({ hasText: current, visible: true })
            .getByRole("button", { name: /Edit/ }),
        [["Location name", next]],
        "Save changes",
      ),
    );
    const row = page.getByRole("row").filter({ hasText: next, visible: true });
    await expect.soft(row, `${how}: the list shows the new name`).toHaveCount(1);
    await openDialog(page, row.getByRole("button", { name: /Edit/ }));
    await expect.soft(field(page, "Location name"), how).toHaveValue(next);
    await saveAsIs(page, "Save changes");
    expect
      .soft(
        value(
          `select name||':'||tax_bps from public.locations where org_id='${r.orgId}' and name like 'Harbour%'`,
        ),
        `${how}: save unchanged`,
      )
      .toBe(`${next}:${tax}`);
    current = next;
  }
  await openDialog(page, add());
  await field(page, "Location name").fill("typed, not saved");
  await leftOpen(page, r.slug, routes);
  await openDialog(page, add());
  await expect.soft(field(page, "Location name"), "after leaving, add is empty").toHaveValue("");
});

test("areas: a second add starts empty, returns show stored values", async ({ page, browser }) => {
  test.setTimeout(600_000);
  const r = await restaurant(page);
  const b = await colleague(browser, r.email);
  const routes = [`/app/${r.slug}/venue`];
  await open(page, r.slug, routes);
  const input = page.getByLabel("New area name").filter({ visible: true });
  for (const name of ["Indoor", "Terrace"]) {
    await expect.soft(input, `field for ${name} is empty`).toHaveValue("");
    await input.fill(name);
    await page.getByRole("button", { name: "Add area" }).filter({ visible: true }).click();
    await expect(page.getByRole("button", { name: `Move ${name} up` })).toBeVisible({
      timeout: 30_000,
    });
  }
  const names = () =>
    value(
      `select string_agg(name, ',' order by sort_order) from public.areas where org_id='${r.orgId}'`,
    );
  expect(names()).toBe("Indoor,Terrace");
  const rename = (p: Page, name: string) =>
    p
      .getByRole("listitem")
      .filter({ hasText: name, visible: true })
      .getByRole("button", { name: "Rename" });
  let current = "Indoor";
  for (const how of HOWS) {
    const next = `Indoor ${how}`;
    await away(page, r.slug, routes, how, () =>
      edit(b, routes[0], () => rename(b, current), [["Area name", next]], "Save name"),
    );
    await openDialog(page, rename(page, next));
    await expect.soft(field(page, "Area name"), how).toHaveValue(next);
    await saveAsIs(page, "Save name");
    expect.soft(names(), `${how}: save unchanged`).toBe(`${next},Terrace`);
    current = next;
  }
  await input.fill("typed, not saved");
  await page.goBack();
  await settle(page);
  await page.goForward();
  await settle(page);
  console.log(`areas: unsent add text after leaving and returning = "${await input.inputValue()}"`);
  await openDialog(page, rename(page, current));
  await leftOpen(page, r.slug, routes);
});

// BUG-025: the add form and the list had the same key, so each change could leave another form.
const LISTS = [
  {
    screen: "areas",
    path: "venue",
    table: "areas",
    newLabel: "New area name",
    add: "Add area",
    nameLabel: "Area name",
    rename: (page: Page, name: string) =>
      page
        .getByRole("listitem")
        .filter({ has: page.getByRole("button", { name: `Move ${name} up`, exact: true }) })
        .getByRole("button", { name: "Rename" }),
  },
  {
    screen: "stations",
    path: "venue/stations",
    table: "kitchen_stations",
    newLabel: "New station",
    add: "Add station",
    nameLabel: "Station name",
    rename: (page: Page, name: string) =>
      page.getByRole("button", { name: `Rename ${name}`, exact: true }),
  },
];

for (const list of LISTS) {
  test(`${list.screen}: one add form through five rounds of add, rename and move (BUG-025)`, async ({
    page,
    hasTouch,
  }) => {
    test.setTimeout(600_000);
    const r = await restaurant(page);
    await open(page, r.slug, [`/app/${r.slug}/venue`]);
    if (list.path !== "venue") await follow(page, `/app/${r.slug}/${list.path}`);
    const shown = (l: ReturnType<Page["getByRole"]>) => l.filter({ visible: true });
    const press = (l: ReturnType<Page["getByRole"]>) => (hasTouch ? l.tap() : l.click());
    const names: string[] = [];
    const check = async (step: string) => {
      await settle(page);
      await expect.soft(shown(page.getByLabel(list.newLabel)), `${step}: add forms`).toHaveCount(1);
      await expect
        .soft(
          shown(page.getByRole("button", { name: /^Move .+ up$/ })),
          `${step}: each row is listed once`,
        )
        .toHaveCount(names.length);
      expect
        .soft(
          value(
            `select string_agg(name, ',' order by sort_order) from public.${list.table} where org_id='${r.orgId}' and name like 'QA%'`,
          ),
          `${step}: stored order`,
        )
        .toBe(names.join(","));
    };
    const add = async (name: string) => {
      const field = shown(page.getByLabel(list.newLabel)).last();
      await expect.soft(field, `field for ${name} is empty`).toHaveValue("");
      await field.fill(name);
      await press(shown(page.getByRole("button", { name: list.add })).last());
      await expect(page.getByRole("button", { name: `Move ${name} up` })).toBeVisible({
        timeout: 30_000,
      });
      names.push(name);
    };

    await add("QA base");
    await check("first add");
    for (let round = 1; round <= 5; round += 1) {
      await add(`QA ${round}`);
      await check(`round ${round}, add`);

      const next = `QA ${round} renamed`;
      await openDialog(page, shown(list.rename(page, `QA ${round}`)));
      await field(page, list.nameLabel).fill(next);
      await press(dialogs(page).getByRole("button", { name: "Save name" }));
      await expect(dialogs(page)).toHaveCount(0, { timeout: 30_000 });
      names[names.length - 1] = next;
      await check(`round ${round}, rename`);

      await press(shown(page.getByRole("button", { name: `Move ${next} up`, exact: true })));
      names.splice(names.length - 2, 2, next, names[names.length - 2]!);
      await check(`round ${round}, move`);
    }
  });
}

test("tables: a second add starts empty, returns show stored values", async ({ page, browser }) => {
  test.setTimeout(600_000);
  const r = await restaurant(page);
  const b = await colleague(browser, r.email);
  sql(
    `insert into public.areas (org_id, location_id, name, sort_order) values ('${r.orgId}', '${r.main}', 'Indoor', 0)`,
  );
  const routes = [`/app/${r.slug}/venue`, `/app/${r.slug}/venue/floor`];
  await open(page, r.slug, routes);
  const add = () =>
    page.getByRole("button", { name: "Add table" }).filter({ visible: true }).first();
  const labels = () =>
    value(
      `select string_agg(label||':'||capacity, ',' order by label) from public.tables where org_id='${r.orgId}'`,
    );
  for (const [label, seats] of [
    ["T1", "2"],
    ["T2", "6"],
  ] as const) {
    await openDialog(page, add());
    await expect
      .soft(field(page, "Table label"), `label for ${label} is not the last one`)
      .not.toHaveValue("T1");
    await field(page, "Table label").fill(label);
    await field(page, "Seats").fill(seats);
    await dialogs(page).getByRole("button", { name: "Add table" }).click();
    await expect(dialogs(page)).toHaveCount(0, { timeout: 30_000 });
  }
  expect(labels()).toBe("T1:2,T2:6");
  let current = "T1";
  for (const how of HOWS) {
    const next = `T1-${how}`;
    const seats = 3 + HOWS.indexOf(how);
    const old = `${current}, ${how === "link" ? 2 : seats - 1} seats`;
    await away(page, r.slug, routes, how, async () => {
      await b.goto(routes[1]);
      await settle(b);
      await button(b, old).click();
      await openDialog(b, button(b, "Edit table"));
      await field(b, "Table label").fill(next);
      await field(b, "Seats").fill(String(seats));
      await dialogs(b).getByRole("button", { name: "Save table" }).click();
      await expect(dialogs(b)).toHaveCount(0, { timeout: 30_000 });
    });
    const table = page
      .getByRole("button", { name: `${next}, ${seats} seats` })
      .filter({ visible: true });
    await expect.soft(table, `${how}: the plan shows the new table`).toHaveCount(1);
    await table.click();
    await openDialog(
      page,
      page.getByRole("button", { name: "Edit table" }).filter({ visible: true }),
    );
    await expect.soft(field(page, "Table label"), how).toHaveValue(next);
    await expect.soft(field(page, "Seats"), how).toHaveValue(String(seats));
    await saveAsIs(page, "Save table");
    expect.soft(labels(), `${how}: save unchanged`).toBe(`${next}:${seats},T2:6`);
    current = next;
  }
  await openDialog(page, add());
  await field(page, "Table label").fill("typed");
  await leftOpen(page, r.slug, routes);
  await openDialog(page, add());
  await expect
    .soft(field(page, "Table label"), "after leaving, add has no old text")
    .not.toHaveValue("typed");
});

test("QR codes: returns show the current code, and a rotate starts from the question", async ({
  page,
  browser,
}) => {
  test.setTimeout(600_000);
  const r = await restaurant(page);
  const b = await colleague(browser, r.email);
  sql(
    `insert into public.areas (org_id, location_id, name, sort_order) values ('${r.orgId}', '${r.main}', 'Indoor', 0)`,
  );
  sql(
    `insert into public.tables (org_id, location_id, area_id, label, capacity) select '${r.orgId}', '${r.main}', id, 'T1', 2 from public.areas where org_id='${r.orgId}'`,
  );
  const routes = [`/app/${r.slug}/venue`, `/app/${r.slug}/venue/qr`];
  await open(page, r.slug, routes);
  const card = () =>
    page.locator("li").filter({
      has: page.getByRole("button", { name: "Regenerate the code of table T1" }),
      visible: true,
    });
  const drawing = async () => card().locator("svg").first().innerHTML();
  const token = () => value(`select qr_token from public.tables where org_id='${r.orgId}'`);
  const rotate = () =>
    page.getByRole("button", { name: "Regenerate the code of table T1" }).filter({ visible: true });

  for (const how of HOWS) {
    const before = await drawing();
    await away(page, r.slug, routes, how, async () => {
      const old = token();
      await b.goto(routes[1]);
      await settle(b);
      await openDialog(b, button(b, "Regenerate the code of table T1"));
      await dialogs(b).getByRole("button", { name: "Regenerate code" }).click();
      await expect.poll(token, { timeout: 20_000 }).not.toBe(old);
    });
    expect.soft(await drawing(), `${how}: the code is redrawn`).not.toBe(before);
    const shown = await drawing();
    await page.reload();
    await settle(page);
    expect.soft(shown, `${how}: it is the same code a fresh load draws`).toBe(await drawing());
    await open(page, r.slug, routes);
  }
  // Rotate twice: the second starts from the question, not from the first one's result.
  for (const round of [1, 2]) {
    const before = token();
    await openDialog(page, rotate());
    await expect
      .soft(
        dialogs(page).getByRole("button", { name: "Regenerate code" }),
        `round ${round} asks first`,
      )
      .toBeVisible();
    await dialogs(page).getByRole("button", { name: "Regenerate code" }).click();
    await expect.poll(token, { timeout: 20_000 }).not.toBe(before);
    if (round === 1) await leftOpen(page, r.slug, routes);
  }
});

test("menu categories: a second add starts empty, returns show stored values", async ({
  page,
  browser,
}) => {
  test.setTimeout(600_000);
  const r = await restaurant(page);
  const b = await colleague(browser, r.email);
  const routes = [`/app/${r.slug}/menu`];
  await open(page, r.slug, routes);
  const add = () =>
    page
      .getByRole("button", { name: /Add (your first )?category/ })
      .filter({ visible: true })
      .first();
  const names = () =>
    value(
      `select string_agg(name, ',' order by sort_order) from public.menu_categories where org_id='${r.orgId}'`,
    );
  for (const name of ["Food", "Drinks"]) {
    await openDialog(page, add());
    await expect.soft(field(page, "Name"), `form for ${name} is empty`).toHaveValue("");
    await field(page, "Name").fill(name);
    await dialogs(page).getByRole("button", { name: "Save category" }).click();
    await expect(dialogs(page)).toHaveCount(0, { timeout: 30_000 });
  }
  expect(names()).toBe("Food,Drinks");
  sql(`delete from public.menu_categories where org_id='${r.orgId}' and name='Drinks'`);
  let current = "Food";
  for (const how of HOWS) {
    const next = `Food ${how}`;
    await away(page, r.slug, routes, how, () =>
      edit(
        b,
        routes[0],
        () => button(b, `Edit category ${current}`),
        [["Name", next]],
        "Save category",
      ),
    );
    await openDialog(
      page,
      page.getByRole("button", { name: `Edit category ${next}` }).filter({ visible: true }),
    );
    await expect.soft(field(page, "Name"), how).toHaveValue(next);
    await saveAsIs(page, "Save category");
    expect.soft(names(), `${how}: save unchanged`).toBe(next);
    current = next;
  }
  await openDialog(page, add());
  await field(page, "Name").fill("typed, not saved");
  await leftOpen(page, r.slug, routes);
  await openDialog(page, add());
  await expect.soft(field(page, "Name"), "after leaving, add is empty").toHaveValue("");
});

test("item editor and modifier groups: returns show stored values, a second new group starts empty", async ({
  page,
  browser,
}) => {
  test.setTimeout(600_000);
  const r = await restaurant(page);
  const b = await colleague(browser, r.email);
  seedItems(r.orgId, "Food", ["Soto"]);
  const item = value(`select id from public.menu_items where org_id='${r.orgId}'`);
  const menu = `/app/${r.slug}/menu`;
  const editor = `${menu}/items/${item}`;
  await open(page, r.slug, [menu]);
  await page.getByRole("button", { name: "Expand all" }).click();
  await follow(page, editor);
  const price = page.getByLabel("Price", { exact: true }).filter({ visible: true });
  const stored = () => value(`select price from public.menu_items where id='${item}'`);

  // Two new groups from the same editor.
  for (const name of ["Sambal", "Kerupuk"]) {
    await openDialog(
      page,
      page.getByRole("button", { name: "New group" }).filter({ visible: true }),
    );
    await expect.soft(field(page, "Group name"), `form for ${name} is empty`).toHaveValue("");
    await field(page, "Group name").fill(name);
    await field(page, "Choice 1 name").fill(`${name} a`);
    await dialogs(page).getByRole("button", { name: "Create and attach" }).click();
    await expect(dialogs(page)).toHaveCount(0, { timeout: 30_000 });
  }
  expect(
    value(
      `select string_agg(name, ',' order by created_at) from public.modifier_groups where org_id='${r.orgId}'`,
    ),
  ).toBe("Sambal,Kerupuk");
  await page.getByRole("button", { name: "Save item" }).filter({ visible: true }).click();
  await page.waitForURL((u) => u.pathname === menu, { timeout: 60_000 });
  await settle(page);

  const toEditor = async () => {
    await follow(page, menu);
    if (!(await shownLink(page, editor).isVisible()))
      await page.getByRole("button", { name: "Expand all" }).filter({ visible: true }).click();
    await follow(page, editor);
  };
  await toEditor();
  let amount = 20_000;
  let group = "Sambal";
  for (const how of HOWS) {
    amount += 5_000;
    const next = `Sambal ${how}`;
    const change = async () => {
      await b.goto(editor);
      await settle(b);
      await openDialog(b, button(b, `Edit group ${group}`));
      await field(b, "Group name").fill(next);
      await dialogs(b).getByRole("button", { name: "Save group" }).click();
      await expect(dialogs(b)).toHaveCount(0, { timeout: 30_000 });
      await b.getByLabel("Price", { exact: true }).filter({ visible: true }).fill(String(amount));
      await button(b, "Save item").click();
      await b.waitForURL((u) => u.pathname === menu, { timeout: 60_000 });
      expect(stored()).toBe(String(amount));
    };
    await follow(page, `/app/${r.slug}`);
    if (how === "link") {
      await change();
      await toEditor();
    } else if (how === "back") {
      await change();
      await page.goBack();
    } else {
      await toEditor();
      await page.goBack();
      await settle(page);
      await change();
      await page.goForward();
    }
    await page.waitForURL((u) => u.pathname === editor);
    await settle(page);
    group = next;
    await expect.soft(price, `${how}: the newer price`).toHaveValue(String(amount));
    await openDialog(
      page,
      page.getByRole("button", { name: `Edit group ${next}` }).filter({ visible: true }),
    );
    await expect.soft(field(page, "Group name"), how).toHaveValue(next);
    await saveAsIs(page, "Save group");
    await page.getByRole("button", { name: "Save item" }).filter({ visible: true }).click();
    await page.waitForURL((u) => u.pathname === menu, { timeout: 60_000 });
    await settle(page);
    expect.soft(stored(), `${how}: save unchanged keeps the price`).toBe(String(amount));
    expect
      .soft(
        value(`select count(*) from public.item_modifier_groups where item_id='${item}'`),
        `${how}: both groups stay`,
      )
      .toBe("2");
    await toEditor();
  }
});

test("location overrides: returns show stored values", async ({ page, browser }) => {
  test.setTimeout(600_000);
  const r = await restaurant(page);
  const b = await colleague(browser, r.email);
  seedItems(r.orgId, "Food", ["Soto", "Rawon"]);
  const routes = [`/app/${r.slug}/menu`, `/app/${r.slug}/menu/availability`];
  await open(page, r.slug, routes);
  const change = (name: string) =>
    page.getByRole("button", { name: `Change ${name} here` }).filter({ visible: true });
  const overrides = () =>
    value(
      `select coalesce(string_agg(i.name||':'||coalesce(o.price_override::text,'-'), ',' order by i.name), '') from public.location_menu_overrides o join public.menu_items i on i.id=o.item_id where o.org_id='${r.orgId}'`,
    );
  // A second dialog starts from its own item, not the last one's typed price.
  await openDialog(page, change("Soto"));
  await field(page, "Price here").fill("31000");
  await dialogs(page).getByRole("button", { name: "Save for this location" }).click();
  await expect(dialogs(page)).toHaveCount(0, { timeout: 30_000 });
  await openDialog(page, change("Rawon"));
  await expect.soft(field(page, "Price here"), "the next item's dialog is empty").toHaveValue("");
  await dialogs(page).getByRole("button", { name: "Cancel" }).click();
  expect(overrides()).toBe("Soto:31000");
  let amount = 31_000;
  for (const how of HOWS) {
    amount += 1_000;
    await away(page, r.slug, routes, how, () =>
      edit(
        b,
        routes[1],
        () => button(b, "Change Soto here"),
        [["Price here", String(amount)]],
        "Save for this location",
      ),
    );
    await openDialog(page, change("Soto"));
    await expect.soft(field(page, "Price here"), how).toHaveValue(String(amount));
    await saveAsIs(page, "Save for this location");
    expect.soft(overrides(), `${how}: save unchanged`).toBe(`Soto:${amount}`);
  }
  await openDialog(page, change("Rawon"));
  await field(page, "Price here").fill("99000");
  await leftOpen(page, r.slug, routes);
  await openDialog(page, change("Rawon"));
  await expect
    .soft(field(page, "Price here"), "after leaving, nothing typed is kept")
    .toHaveValue("");
});

test("stations: a second add starts empty, returns show stored values", async ({
  page,
  browser,
}) => {
  test.setTimeout(600_000);
  const r = await restaurant(page);
  const b = await colleague(browser, r.email);
  const routes = [`/app/${r.slug}/venue`, `/app/${r.slug}/venue/stations`];
  await open(page, r.slug, routes);
  const input = page.getByLabel("New station").filter({ visible: true });
  const names = () =>
    value(
      `select string_agg(name, ',' order by name) from public.kitchen_stations where org_id='${r.orgId}' and name like 'QA%'`,
    );
  for (const name of ["QA Grill", "QA Bar"]) {
    await expect.soft(input, `field for ${name} is empty`).toHaveValue("");
    await input.fill(name);
    await page.getByRole("button", { name: "Add station" }).filter({ visible: true }).click();
    await expect(page.getByRole("button", { name: `Rename ${name}` })).toBeVisible({
      timeout: 30_000,
    });
  }
  expect(names()).toBe("QA Bar,QA Grill");
  let current = "QA Grill";
  for (const how of HOWS) {
    const next = `QA Grill ${how}`;
    await away(page, r.slug, routes, how, () =>
      edit(
        b,
        routes[1],
        () => button(b, `Rename ${current}`),
        [["Station name", next]],
        "Save name",
      ),
    );
    await openDialog(
      page,
      page.getByRole("button", { name: `Rename ${next}` }).filter({ visible: true }),
    );
    await expect.soft(field(page, "Station name"), how).toHaveValue(next);
    await saveAsIs(page, "Save name");
    expect.soft(names(), `${how}: save unchanged`).toBe(`QA Bar,${next}`);
    current = next;
  }
  await input.fill("typed, not saved");
  await page.goBack();
  await settle(page);
  await page.goForward();
  await settle(page);
  console.log(
    `stations: unsent add text after leaving and returning = "${await input.inputValue()}"`,
  );
  await openDialog(
    page,
    page.getByRole("button", { name: `Rename ${current}` }).filter({ visible: true }),
  );
  await leftOpen(page, r.slug, routes);
});
