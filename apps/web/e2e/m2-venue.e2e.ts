import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import jsQR from "jsqr";
import { PNG } from "pngjs";
import { submitLogin } from "./support/login";
import { sql } from "./support/onboarding";
import {
  acceptInvitationAs,
  createOrganizationAs,
  createUser,
  inviteCashierToLocations,
  locationNamesVisibleTo,
  unique,
} from "./support/users";

// M2-QA-02 (MVA-T27). The venue walkthrough on the desktop and 1280x800 tablet projects: locations, areas,
// floor plan, QR codes (decoded here, on screen, downloaded and as printed) and all-locations staff.

const rootDomain = () => process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "localhost:3000";
const protocol = () => new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").protocol;

async function restaurant(page: Page) {
  const email = `${unique("m2venue")}@example.test`;
  const slug = unique("qa-venue");
  await createUser(email);
  await createOrganizationAs(email, "QA Venue Cafe", slug);
  const orgId = sql(`select id from public.organizations where slug = '${slug}'`);
  sql(
    `update public.subscriptions set package_id = (select id from public.packages where key = 'growth') where org_id = '${orgId}'`,
  );
  const main = sql(`select id from public.locations where org_id = '${orgId}'`);
  await page.goto("/login");
  await submitLogin(page, email, /\/app/, "owner sign in");
  return { email, slug, orgId, main };
}

/** Clicks until the dialog is up: the first click can land before the button is hydrated. */
async function openDialog(page: Page, button: Locator) {
  await expect(async () => {
    if (!(await page.getByRole("dialog").isVisible())) await button.click({ timeout: 5_000 });
    await expect(page.getByRole("dialog")).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 90_000 });
  return page.getByRole("dialog");
}

async function go(page: Page, path: string, heading: string) {
  await page.goto(path, { timeout: 120_000 });
  await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible({
    timeout: 90_000,
  });
}

/** What the QR code in a PNG says, or null when it can't be read. */
function decode(png: Buffer): string | null {
  const image = PNG.sync.read(png);
  return jsQR(new Uint8ClampedArray(image.data), image.width, image.height)?.data ?? null;
}

const tableUrl = (slug: string, orgId: string, label: string) => {
  const token = sql(
    `select qr_token from public.tables where org_id = '${orgId}' and label = '${label}'`,
  );
  return `${protocol()}//${slug}.${rootDomain()}/t/${token}`;
};

async function addTable(page: Page, label: string, seats: number, shape?: string) {
  const dialog = await openDialog(page, page.getByRole("button", { name: "Add table" }).first());
  await dialog.getByLabel("Table label").fill(label);
  await dialog.getByLabel("Seats").fill(String(seats));
  if (shape) await dialog.getByLabel("Shape").selectOption({ label: shape });
  await dialog.getByRole("button", { name: "Add table" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 60_000 });
  await expect(tableOnPlan(page, label)).toBeVisible({ timeout: 60_000 });
}

const tableOnPlan = (page: Page, label: string) =>
  page.getByRole("button", { name: new RegExp(`^${label}, \\d+ seats`) });

/** A drag by finger on a touch project, by mouse otherwise. */
async function drag(page: Page, target: Locator, dx: number, dy: number, touch: boolean) {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  if (!touch) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 8 });
    await page.mouse.up();
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", x?: number, y?: number) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: x === undefined ? [] : [{ x, y: y! }],
    });
  await send("touchStart", from.x, from.y);
  for (let i = 1; i <= 8; i += 1)
    await send("touchMove", from.x + (dx * i) / 8, from.y + (dy * i) / 8);
  await send("touchEnd");
  await cdp.detach();
}

test("locations: add, edit, deactivate with a reason, reactivate, and the plan limit", async ({
  page,
}) => {
  test.setTimeout(420_000);
  const r = await restaurant(page);
  await go(page, `/app/${r.slug}/locations`, "Locations");
  await expect(page.getByText("1 of 3 locations in use")).toBeVisible();

  let dialog = await openDialog(page, page.getByRole("button", { name: "Add location" }).first());
  await dialog.getByLabel("Location name").fill("Harbour");
  await dialog.getByRole("button", { name: "Add location" }).click();
  await expect(page.getByText("2 of 3 locations in use")).toBeVisible({ timeout: 60_000 });
  const row = page.getByRole("row").filter({ hasText: "Harbour" });

  dialog = await openDialog(page, row.getByRole("button", { name: /Edit/ }));
  await dialog.getByLabel("Location name").fill("Harbour side");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(row).toContainText("Harbour side", { timeout: 60_000 });

  dialog = await openDialog(page, row.getByRole("button", { name: /Deactivate/ }));
  await dialog.getByLabel("Why are you deactivating it?").fill("QA closing");
  await dialog.getByRole("button", { name: "Deactivate location" }).click();
  await expect(row).toContainText("Deactivated", { timeout: 60_000 });
  await expect(page.getByText("1 of 3 locations in use")).toBeVisible();
  expect(
    sql(
      `select is_active from public.locations where org_id = '${r.orgId}' and name = 'Harbour side'`,
    ),
  ).toBe("f");

  await row.getByRole("button", { name: /Reactivate/ }).click();
  await expect(row).toContainText("Active", { timeout: 60_000 });
  await expect(page.getByText("2 of 3 locations in use")).toBeVisible();
});

test("areas: moving one up and straight back down stores the order on screen (BUG-017)", async ({
  page,
}) => {
  test.setTimeout(420_000);
  const r = await restaurant(page);
  sql(
    `insert into public.areas (org_id, location_id, name, sort_order) values ('${r.orgId}', '${r.main}', 'Indoor', 0), ('${r.orgId}', '${r.main}', 'Terrace', 1)`,
  );
  const stored = () =>
    sql(
      `select string_agg(name, ',' order by sort_order) from public.areas where location_id = '${r.main}'`,
    );
  await go(page, `/app/${r.slug}/venue`, "Areas");
  await page.waitForLoadState("networkidle");
  // A slow connection: the page's re-read after a save takes 8 s to arrive. The save itself is not held.
  await page.route("**/*", async (route) => {
    if (route.request().headers().rsc) await new Promise((done) => setTimeout(done, 8_000));
    await route.continue();
  });
  // The first click can land before the page is hydrated (slow `next dev`), so it is repeated until saved.
  await expect(async () => {
    if (stored() !== "Terrace,Indoor")
      await page.getByRole("button", { name: "Move Terrace up" }).click({ timeout: 5_000 });
    await expect.poll(stored, { timeout: 12_000 }).toBe("Terrace,Indoor");
  }).toPass({ timeout: 90_000 });
  await page.getByRole("button", { name: "Move Terrace down" }).click();
  await expect(
    page.getByRole("button", { name: "Move Terrace down" }),
    "on screen Terrace is last again",
  ).toBeDisabled();
  await expect.poll(stored, { timeout: 15_000 }).toBe("Indoor,Terrace");
});

test("venue walkthrough: areas, floor plan by touch or mouse, QR download, print and regenerate", async ({
  page,
}, info) => {
  test.setTimeout(900_000);
  const touch = info.project.name === "tablet";
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.addInitScript(() => {
    window.print = () => {
      (window as unknown as { printed: number }).printed =
        ((window as unknown as { printed?: number }).printed ?? 0) + 1;
    };
  });
  const r = await restaurant(page);

  // Areas
  await go(page, `/app/${r.slug}/venue`, "Areas");
  const nameField = page.getByLabel("New area name");
  for (const name of ["Indoor", "Terrace"]) {
    await expect(async () => {
      await nameField.fill(name);
      await page.getByRole("button", { name: "Add area" }).click();
      await expect(page.getByRole("button", { name: `Move ${name} up` })).toBeVisible({
        timeout: 10_000,
      });
    }).toPass({ timeout: 90_000 });
  }
  await page.getByRole("button", { name: "Move Terrace up" }).click();
  await expect
    .poll(() =>
      sql(
        `select string_agg(name, ',' order by sort_order) from public.areas where location_id = '${r.main}'`,
      ),
    )
    .toBe("Terrace,Indoor");
  // A fresh page before moving back: doing it at once is BUG-017, below.
  await page.reload();
  await expect(async () => {
    await page.getByRole("button", { name: "Move Terrace down" }).click({ timeout: 5_000 });
    await expect(page.getByRole("button", { name: "Move Terrace down" })).toBeDisabled({
      timeout: 3_000,
    });
  }).toPass({ timeout: 90_000 });
  await expect
    .poll(() =>
      sql(
        `select string_agg(name, ',' order by sort_order) from public.areas where location_id = '${r.main}'`,
      ),
    )
    .toBe("Indoor,Terrace");

  // Floor plan
  await go(page, `/app/${r.slug}/venue/floor`, "Floor plan");
  await addTable(page, "T1", 2);
  await addTable(page, "T2", 4, "Round");
  await addTable(page, "T3", 6, "Rectangle");
  await addTable(page, "T4", 2);
  const boxes = [];
  for (const label of ["T1", "T2", "T3", "T4"]) {
    boxes.push({ label, ...(await tableOnPlan(page, label).boundingBox())! });
  }
  for (const [i, a] of boxes.entries()) {
    expect(a.width, `${a.label} is a finger target`).toBeGreaterThanOrEqual(40);
    expect(a.height, `${a.label} is a finger target`).toBeGreaterThanOrEqual(40);
    for (const b of boxes.slice(i + 1)) {
      const apart =
        a.x + a.width <= b.x + 1 ||
        b.x + b.width <= a.x + 1 ||
        a.y + a.height <= b.y + 1 ||
        b.y + b.height <= a.y + 1;
      expect(apart, `${a.label} and ${b.label} overlap`).toBe(true);
    }
  }
  const canvas = page.getByRole("group", { name: "Floor plan of Indoor" });
  await page.evaluate(() => window.scrollTo(0, 0));
  const plan = (await canvas.boundingBox())!;
  expect(plan.y + plan.height, "the whole plan fits without scrolling").toBeLessThanOrEqual(
    page.viewportSize()!.height,
  );
  // The seat number stays readable on the smallest table.
  const seats = await tableOnPlan(page, "T1").evaluate((el) => {
    const shown = [...el.querySelectorAll("span")].filter((s) => s.offsetParent !== null);
    return shown.map((s) => ({
      text: s.textContent,
      px: parseFloat(getComputedStyle(s).fontSize),
      clipped: s.scrollWidth > s.clientWidth + 1,
    }));
  });
  info.annotations.push({ type: "table-text", description: JSON.stringify(seats) });
  expect(seats.map((s) => s.text).join(" ")).toMatch(/T1 2( seats)?/);
  for (const s of seats) {
    expect(s.px, `${s.text} font size`).toBeGreaterThanOrEqual(11);
    expect(s.clipped, `${s.text} is cut off`).toBe(false);
  }
  await page.screenshot({ path: info.outputPath("floor-plan.png") });

  const before = (await tableOnPlan(page, "T1").boundingBox())!;
  await drag(page, tableOnPlan(page, "T1"), -120, -60, touch);
  const moved = (await tableOnPlan(page, "T1").boundingBox())!;
  expect(before.x - moved.x, "the table followed the drag").toBeGreaterThan(60);
  await expect(page.getByText("1 unsaved changes")).toBeVisible();
  const position = () =>
    sql(
      `select pos_x || ',' || pos_y from public.tables where org_id = '${r.orgId}' and label = 'T1'`,
    );
  const unsaved = position();
  await page.getByRole("button", { name: "Save layout" }).click();
  await expect(page.getByText("Layout saved.")).toBeVisible({ timeout: 60_000 });
  expect(position()).not.toBe(unsaved);
  await page.reload();
  await expect(tableOnPlan(page, "T1")).toBeVisible({ timeout: 90_000 });
  const reloaded = (await tableOnPlan(page, "T1").boundingBox())!;
  expect(Math.abs(reloaded.x - moved.x)).toBeLessThanOrEqual(3);

  // Offline: a save is refused, says so, and keeps the layout for a later try.
  await drag(page, tableOnPlan(page, "T2"), 0, -80, touch);
  const kept = position();
  const second = () =>
    sql(
      `select pos_x || ',' || pos_y from public.tables where org_id = '${r.orgId}' and label = 'T2'`,
    );
  const stored = second();
  await page.context().setOffline(true);
  await expect(
    page.getByText("Changes aren't saved while offline.", { exact: false }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Save layout" }).click();
  await expect(page.getByText("The layout wasn't saved.", { exact: false }).first()).toBeVisible({
    timeout: 30_000,
  });
  expect(second(), "nothing was written while offline").toBe(stored);
  await page.context().setOffline(false);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect.poll(second, { timeout: 60_000 }).not.toBe(stored);
  expect(position()).toBe(kept);

  // QR codes
  await go(page, `/app/${r.slug}/venue/qr`, "QR codes");
  const oldUrl = tableUrl(r.slug, r.orgId, "T1");
  const oldToken = oldUrl.split("/t/")[1]!;
  const download = async (label: string) => {
    const [file] = await Promise.all([
      page.waitForEvent("download", { timeout: 30_000 }),
      page.getByRole("button", { name: `Download PNG for table ${label}` }).click(),
    ]);
    expect(file.suggestedFilename()).toBe(`qr-${label}.png`);
    return decode(readFileSync((await file.path())!));
  };
  await expect(async () => {
    expect(await download("T1")).toBe(oldUrl);
  }).toPass({ timeout: 90_000 });
  expect(await download("T3")).toBe(tableUrl(r.slug, r.orgId, "T3"));

  // Print: what is on the A4 page, read back from the printed rendering.
  const printed = async (button: RegExp, pageTestId: string) => {
    await page.getByRole("button", { name: button }).first().click();
    await expect(page.getByTestId(pageTestId).first()).toBeAttached();
    await page.emulateMedia({ media: "print" });
    const codes: (string | null)[] = [];
    const images = page.locator(".print-root").getByRole("img");
    for (let i = 0; i < (await images.count()); i += 1) {
      codes.push(decode(await images.nth(i).screenshot()));
    }
    const pdf = await page.pdf({ preferCSSPageSize: true });
    await page.emulateMedia({ media: "screen" });
    const pages = pdf.toString("latin1").match(/\/Type\s*\/Page(?![s\w])/g)?.length ?? 0;
    return { codes, pages };
  };
  const all = ["T1", "T2", "T3", "T4"].map((label) => tableUrl(r.slug, r.orgId, label));
  const sheet = await printed(/^Print A4 sheet/, "sheet-page");
  expect(sheet.codes).toEqual(all);
  expect(sheet.pages, "four codes fit one A4 page").toBe(1);
  const tents = await printed(/^Print table tents/, "tent-page");
  expect(tents.codes, "two faces per table").toEqual(all.flatMap((u) => [u, u]));
  expect(tents.pages, "one A4 page per table").toBe(4);

  // Regenerate: the old code stops resolving, the new one is what downloads and prints.
  const dialog = await openDialog(
    page,
    page.getByRole("button", { name: "Regenerate the code of table T1" }),
  );
  await dialog.getByRole("button", { name: "Regenerate code" }).click();
  await expect(page.getByText("New code for T1")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).last().click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const newUrl = tableUrl(r.slug, r.orgId, "T1");
  expect(newUrl).not.toBe(oldUrl);
  expect(sql(`select public.resolve_table_qr('${oldToken}')`), "the old code is dead").toBe("");
  expect(sql(`select public.resolve_table_qr('${newUrl.split("/t/")[1]}') ->> 'table_label'`)).toBe(
    "T1",
  );
  await expect(async () => {
    expect(await download("T1")).toBe(newUrl);
  }).toPass({ timeout: 30_000 });

  expect(pageErrors).toEqual([]);
});

test("staff: a member switched to all locations reaches one added later", async ({ page }) => {
  test.setTimeout(420_000);
  const r = await restaurant(page);
  const email = `${unique("m2staff")}@example.test`;
  const token = unique("tok").replace(/-/g, "");
  await createUser(email);
  await inviteCashierToLocations(r.email, r.slug, email, token, [r.main]);
  await acceptInvitationAs(email, token);
  sql(`insert into public.locations (org_id, name) values ('${r.orgId}', 'Second')`);
  expect(await locationNamesVisibleTo(email)).toEqual(["Main"]);

  await go(page, `/app/${r.slug}/staff`, "Staff");
  const row = page.getByRole("row").filter({ hasText: email });
  const dialog = await openDialog(page, row.getByRole("button", { name: /Edit/ }));
  await dialog.getByLabel("All locations, including new ones").check();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 60_000 });
  await expect(row).toContainText("All locations", { timeout: 60_000 });

  sql(`insert into public.locations (org_id, name) values ('${r.orgId}', 'Opened later')`);
  expect(await locationNamesVisibleTo(email)).toEqual(["Main", "Opened later", "Second"]);

  // The invite form offers it too.
  const invite = await openDialog(page, page.getByRole("button", { name: "Invite staff" }).first());
  await expect(invite.getByLabel("All locations, including new ones")).toBeVisible();
});
