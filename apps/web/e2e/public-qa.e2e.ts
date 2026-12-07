import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { submitLogin } from "./support/login";
import { sql } from "./support/onboarding";
import { createPlatformAdmin, removeAdmin } from "./support/platform";
import { unique } from "./support/users";

// M1-QA-03 Public pages: both languages, accessibility (WCAG 2.1 A and AA), pricing against the database.
// Funnel payloads are in funnel-qa.e2e.ts (they need a second server pointed at a fake PostHog).
//
// Accessibility is checked with axe-core on every page and, for what axe cannot see, by hand: one h1, a main
// landmark, a visible keyboard focus on everything reachable, no keyboard trap, no horizontal scroll at 320 px
// (WCAG 1.4.10). axe's "incomplete" results (it could not decide) are listed in the test annotations, never hidden.

const MARKETING = ["/", "/features", "/demo", "/pricing", "/terms", "/privacy"] as const;
const LEGAL = new Set(["/terms", "/privacy"]);
const AUTH = ["/signup", "/login", "/forgot-password"] as const;

const idPath = (p: string) => (p === "/" ? "/id" : `/id${p}`);

const AXE = readFileSync(path.join(process.cwd(), "node_modules/axe-core/axe.min.js"), "utf8");
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

type AxeNode = { target: unknown[]; failureSummary?: string };
type AxeIssue = { id: string; impact?: string; help: string; nodes: AxeNode[] };

async function runAxe(page: Page): Promise<{ violations: AxeIssue[]; incomplete: AxeIssue[] }> {
  await page.addScriptTag({ content: AXE });
  return page.evaluate(async (tags) => {
    // @ts-expect-error axe is injected above
    const r = await window.axe.run(document, { runOnly: { type: "tag", values: tags } });
    return { violations: r.violations, incomplete: r.incomplete };
  }, TAGS);
}

const describeIssues = (issues: AxeIssue[]) =>
  issues
    .map(
      (i) =>
        `${i.id} (${i.impact}): ${i.help} -> ${i.nodes
          .slice(0, 3)
          .map((n) => n.target.join(" "))
          .join(" | ")}${i.nodes.length > 3 ? ` +${i.nodes.length - 3}` : ""}`,
    )
    .join("\n");

/** Opens a page and waits for it to be there and hydrated enough to be tested. */
async function open(page: Page, url: string, lang?: "en" | "id") {
  await page.goto(url, { timeout: 150_000 });
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 90_000 });
  if (lang) await expect(page.locator("html")).toHaveAttribute("lang", lang);
  await page.evaluate(() => document.fonts.ready);
  await settle(page);
}

/**
 * Scroll-reveal animations are still fading in when the page first looks ready, and axe measures a half-faded card
 * as low contrast. WCAG judges the finished state, so scroll through the page and let every animation end first.
 */
async function settle(page: Page) {
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 400) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 80));
    }
    window.scrollTo(0, 0);
    await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined)));
  });
  await page.waitForTimeout(800);
}

/** The auth screens have no URL per language: they follow the language picker. */
async function openAuth(page: Page, url: string, lang: "en" | "id") {
  await open(page, url);
  if ((await page.locator("html").getAttribute("lang")) !== lang) {
    await page.locator("select").first().selectOption(lang);
    await expect(page.locator("html")).toHaveAttribute("lang", lang, { timeout: 60_000 });
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  }
}

const targets: Array<{ name: string; lang: "en" | "id"; go: (p: Page) => Promise<void> }> = [
  ...MARKETING.flatMap((p) => [
    { name: p, lang: "en" as const, go: (pg: Page) => open(pg, p, "en") },
    { name: idPath(p), lang: "id" as const, go: (pg: Page) => open(pg, idPath(p), "id") },
  ]),
  ...AUTH.flatMap((p) => [
    { name: p, lang: "en" as const, go: (pg: Page) => openAuth(pg, p, "en") },
    { name: `${p} (id)`, lang: "id" as const, go: (pg: Page) => openAuth(pg, p, "id") },
  ]),
];

test.describe("accessibility: WCAG 2.1 A and AA on every public page, both languages", () => {
  for (const t of targets) {
    test(`${t.name} [${t.lang}]`, async ({ page }) => {
      test.setTimeout(240_000);
      await t.go(page);

      const { violations, incomplete } = await runAxe(page);
      if (incomplete.length) {
        test.info().annotations.push({
          type: "axe-needs-review",
          description: describeIssues(incomplete).slice(0, 1500),
        });
      }
      expect(violations, `axe violations:\n${describeIssues(violations)}`).toEqual([]);

      // One h1, a main landmark, a language that matches the page.
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await expect(page.getByRole("main")).toHaveCount(1);

      // Keyboard: real Tab presses. Every stop shows where it is, and Tab does not get stuck.
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      const seen: Array<{ tag: string; label: string; visible: boolean }> = [];
      const unique = new Set<string>();
      for (let i = 0; i < 80; i++) {
        await page.keyboard.press("Tab");
        const stop = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          if (!el || el === document.body) return null;
          const cs = getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          return {
            id: `${el.tagName}|${el.getAttribute("href") ?? ""}|${el.getAttribute("name") ?? ""}|${Math.round(rect.x)},${Math.round(rect.y)}`,
            tag: el.tagName.toLowerCase(),
            label: (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 30),
            visible:
              (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) ||
              cs.boxShadow !== "none",
          };
        });
        if (!stop) break; // back to the browser's own UI: a full lap
        if (stop.tag === "nextjs-portal") continue; // the dev-server overlay, not the product
        if (unique.has(stop.id)) break;
        unique.add(stop.id);
        seen.push(stop);
      }
      const stops = { seen, count: unique.size };
      expect(stops.count, "focusable controls on the page").toBeGreaterThanOrEqual(2);
      const hidden = stops.seen.filter((s) => !s.visible);
      expect(
        hidden,
        `focused with no outline or ring (WCAG 2.4.7): ${JSON.stringify(hidden.slice(0, 5))}`,
      ).toEqual([]);
    });
  }
});

// BUG-010: on the marketing header the language picker and "Get started" are 375 px wide together, so every
// marketing page scrolls sideways on a phone narrower than 407 px. These are expected failures until it is fixed:
// when it is, the test passes, Playwright reports "expected to fail", and the marker is removed.
const MARKETING_PAGE = (name: string) =>
  name === "/" || name.startsWith("/id") || MARKETING.some((p) => p === name);

test.describe("reflow: no horizontal scroll at 320 px and at 375 px (WCAG 1.4.10)", () => {
  for (const width of [320, 375]) {
    for (const t of targets) {
      test(`${t.name} [${t.lang}] at ${width} px`, async ({ page }) => {
        test.setTimeout(240_000);
        // Measured: English fails at both widths; Indonesian (shorter picker label) fails at 320 px, and at 375 px only
        // on /id/pricing (the comparison table). Every other combination fits and must stay passing.
        const failsToday =
          MARKETING_PAGE(t.name) && (t.lang === "en" || width === 320 || t.name === "/id/pricing");
        test.fail(failsToday, "BUG-010: the marketing header does not fit a phone");
        await page.setViewportSize({ width, height: 800 });
        await t.go(page);
        const m = await page.evaluate(() => {
          const w = window.innerWidth;
          const scrolls = (el: Element | null): boolean => {
            for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
              const o = getComputedStyle(e).overflowX;
              if (o === "auto" || o === "scroll" || o === "hidden") return true;
            }
            return false;
          };
          const offenders = Array.from(document.querySelectorAll("body *"))
            .filter((el) => el.getBoundingClientRect().right > w + 1 && !scrolls(el.parentElement))
            .slice(0, 4)
            .map(
              (el) =>
                `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)} right=${Math.round(el.getBoundingClientRect().right)}`,
            );
          return { scrollWidth: document.documentElement.scrollWidth, innerWidth: w, offenders };
        });
        expect(
          m.scrollWidth,
          `page is ${m.scrollWidth}px wide in a ${m.innerWidth}px window; not in a scroller: ${m.offenders.join(" | ")}`,
        ).toBeLessThanOrEqual(m.innerWidth + 1);
        const { violations } = await runAxe(page);
        expect(violations, `axe at ${width} px:\n${describeIssues(violations)}`).toEqual([]);
      });
    }
  }
});

test.describe("both languages: the same page in each, indexable, no leftovers", () => {
  const sitemap: { xml: string } = { xml: "" };
  test.beforeAll(async ({ request }) => {
    sitemap.xml = await (await request.get("/sitemap.xml")).text();
  });

  for (const p of MARKETING) {
    test(`${p} and ${idPath(p)}`, async ({ page, baseURL }) => {
      test.setTimeout(300_000);
      const origin = new URL(baseURL ?? "http://localhost:3000").origin;
      const meta = async (lang: "en" | "id", url: string) => {
        await open(page, url, lang);
        return page.evaluate(() => {
          const get = (sel: string, attr: string) =>
            document.querySelector(sel)?.getAttribute(attr) ?? null;
          return {
            title: document.title,
            description: get('meta[name="description"]', "content"),
            robots: get('meta[name="robots"]', "content"),
            canonical: get('link[rel="canonical"]', "href"),
            alternates: Object.fromEntries(
              Array.from(document.querySelectorAll('link[rel="alternate"][hreflang]')).map((l) => [
                l.getAttribute("hreflang"),
                l.getAttribute("href"),
              ]),
            ),
            text: document.body.innerText,
          };
        });
      };
      const en = await meta("en", p);
      const id = await meta("id", idPath(p));

      for (const [lang, m, own] of [
        ["en", en, p],
        ["id", id, idPath(p)],
      ] as const) {
        expect(m.title.length, `${lang} title`).toBeGreaterThan(3);
        expect(m.description?.length ?? 0, `${lang} description`).toBeGreaterThan(20);
        expect(m.canonical, `${lang} canonical`).toBe(`${origin}${own === "/" ? "" : own}`);
        expect(m.alternates, `${lang} hreflang`).toEqual({
          en: `${origin}${p === "/" ? "" : p}`,
          id: `${origin}${idPath(p)}`,
          "x-default": `${origin}${p === "/" ? "" : p}`,
        });
        // No placeholder, key or JS leftover on screen.
        expect(m.text, `${lang} leftovers`).not.toMatch(
          /\{[a-zA-Z_]+\}|\bundefined\b|\bNaN\b|\[object Object\]/,
        );
        expect(m.text, `${lang} raw message keys`).not.toMatch(/\b[a-z]+\.[a-z_]+\.[a-z_.]+\b/);
      }
      // "Demo" is the same word in both languages, so that one title may match.
      if (p !== "/demo") expect(id.title, "titles differ by language").not.toBe(en.title);
      expect(id.description, "descriptions differ by language").not.toBe(en.description);

      // Not an English page with an Indonesian frame: few full lines are identical.
      const lines = (t: string) =>
        new Set(
          t
            .split("\n")
            .map((l) => l.trim())
            .filter((l) => l.length >= 25),
        );
      const enLines = lines(en.text);
      const idLines = [...lines(id.text)];
      const packageCopy = new Set(
        JSON.parse(
          sql(`select coalesce(json_agg(description), '[]') from public.packages`),
        ) as string[],
      );
      const same = idLines.filter((l) => enLines.has(l) && !packageCopy.has(l));
      const dataCopy = idLines.filter((l) => packageCopy.has(l));
      if (dataCopy.length) {
        test.info().annotations.push({
          type: "package-description-not-translated",
          description: `${dataCopy.length} line(s) of plan copy from the database are the same in both languages`,
        });
      }
      expect(
        same.length / Math.max(1, idLines.length),
        `identical long lines in the id page: ${JSON.stringify(same.slice(0, 5))}`,
      ).toBeLessThan(0.1);

      // Indexing: a draft legal page is noindex and out of the sitemap; every other page is the opposite.
      const inSitemap = (url: string) => sitemap.xml.includes(`<loc>${url}</loc>`);
      const urlEn = `${origin}${p}`;
      const urlId = `${origin}${idPath(p)}`;
      if (LEGAL.has(p)) {
        for (const m of [en, id]) expect(m.robots ?? "").toMatch(/noindex/);
        expect(inSitemap(urlEn) || inSitemap(urlId), "draft legal page in the sitemap").toBe(false);
      } else {
        for (const m of [en, id]) expect(m.robots ?? "index").not.toMatch(/noindex/);
        const enUrl = p === "/" ? `${origin}/` : urlEn;
        expect(inSitemap(enUrl), `${enUrl} in the sitemap`).toBe(true);
        expect(inSitemap(urlId), `${urlId} in the sitemap`).toBe(true);
      }

      // The language picker goes to the same page in the other language.
      await open(page, p, "en");
      await page.locator("select").first().selectOption("id");
      await expect(page).toHaveURL(new RegExp(`${idPath(p).replace("/", "\\/")}/?$`), {
        timeout: 60_000,
      });
      await expect(page.locator("html")).toHaveAttribute("lang", "id");
      await page.locator("select").first().selectOption("en");
      await expect(page).toHaveURL(new RegExp(`${p === "/" ? "" : p}/?$`), { timeout: 60_000 });
    });
  }

  const titleOf = async (page: Page, p: string) => {
    await open(page, p, "en");
    return page.title();
  };

  test("every marketing page has its own title (WCAG 2.4.2)", async ({ page }) => {
    test.setTimeout(300_000);
    const titles = new Map<string, string[]>();
    for (const p of MARKETING) titles.set(await titleOf(page, p), [p]);
    expect(titles.size, "marketing pages with distinct titles").toBe(MARKETING.length);
  });

  // BUG-011: the sign-in screens all have the title "Restomate".
  test("each sign-in screen has its own title (WCAG 2.4.2)", async ({ page }) => {
    test.fail(true, "BUG-011: signup, login and forgot-password share the title 'Restomate'");
    test.setTimeout(300_000);
    const titles = new Set<string>();
    for (const p of AUTH) titles.add(await titleOf(page, p));
    expect(titles.size, "distinct titles across signup, login and forgot-password").toBe(
      AUTH.length,
    );
  });
});

test.describe("pricing matches the database, in both languages", () => {
  type Row = {
    key: string;
    name: string;
    price_monthly: number;
    price_yearly: number;
    trial_days: number;
    max_locations: number | null;
    max_staff: number | null;
  };
  const publicPlans = (): Row[] =>
    JSON.parse(
      sql(
        `select coalesce(json_agg(p order by p.sort_order, p.name), '[]') from (select key, name, price_monthly, price_yearly, trial_days, max_locations, max_staff, sort_order from public.packages where is_public and is_active) p`,
      ),
    );
  const digits = (s: string) => s.replace(/\D/g, "");

  for (const lang of ["en", "id"] as const) {
    test(`plans, order, limits and trial on /pricing [${lang}]`, async ({ page }) => {
      test.setTimeout(240_000);
      const plans = publicPlans();
      expect(plans.length).toBeGreaterThan(0);
      await open(page, lang === "en" ? "/pricing" : "/id/pricing", lang);

      // One card per public, active plan, in sort order, and nothing else.
      const names = await page.locator("h2, h3").allInnerTexts();
      const shown = plans.map((p) => p.name).filter((n) => names.includes(n));
      expect(shown, "cards in database order").toEqual(plans.map((p) => p.name));
      const inactive = JSON.parse(
        sql(
          `select coalesce(json_agg(name), '[]') from public.packages where not (is_public and is_active)`,
        ),
      ) as string[];
      for (const n of inactive) {
        expect(
          await page.getByRole("heading", { name: n, exact: true }).count(),
          `${n} is not public`,
        ).toBe(0);
      }

      const body = await page.locator("body").innerText();
      for (const p of plans) {
        // A plan that costs nothing says so; a priced one shows its amount in whole rupiah.
        if (p.price_monthly === 0) expect(body).toMatch(/Free|Gratis/);
        else expect(digits(body)).toContain(String(p.price_monthly));
        if (p.price_yearly > 0) expect(digits(body)).toContain(String(p.price_yearly));
        if (p.max_locations !== null) expect(body).toMatch(new RegExp(`\\b${p.max_locations}\\b`));
        if (p.max_staff !== null) expect(body).toMatch(new RegExp(`\\b${p.max_staff}\\b`));
        expect(body).toMatch(new RegExp(`\\b${p.trial_days}\\b`));
      }
      // The comparison table has a column for each plan.
      const headers = await page.locator("table thead th, table tr:first-child th").allInnerTexts();
      for (const p of plans) expect(headers.join("|")).toContain(p.name);
    });
  }

  test("an edit by a platform admin shows on /pricing in both languages, then is put back", async ({
    browser,
  }) => {
    test.setTimeout(600_000);
    const admin = `${unique("pr-adm")}@example.test`;
    const adminId = await createPlatformAdmin(admin);
    const ctx = await browser.newContext();
    const pg = await ctx.newPage();
    const visitor = await (await browser.newContext()).newPage();
    const original = sql(
      `select price_monthly||'|'||price_yearly from public.packages where key = 'growth'`,
    ).split("|");
    const monthly = 300000 + Math.floor(Math.random() * 90000);
    const yearly = monthly * 10;
    const set = async (m: string, y: string) => {
      await pg.goto("/admin/packages", { timeout: 150_000 });
      await pg
        .getByRole("row", { name: /Growth/ })
        .getByRole("link", { name: "Edit" })
        .click();
      await expect(pg.getByRole("heading", { name: /Edit Growth/ })).toBeVisible({
        timeout: 150_000,
      });
      await pg.getByLabel("Price per month").fill(m);
      await pg.getByLabel("Price per year").fill(y);
      await expect(async () => {
        if (!(await pg.getByRole("dialog").isVisible()))
          await pg.getByRole("button", { name: "Save changes" }).click({ timeout: 5_000 });
        await expect(pg.getByRole("dialog")).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: 90_000 });
      await pg.getByRole("dialog").getByRole("button", { name: "Save and apply" }).click();
      await expect
        .poll(() => sql(`select price_monthly from public.packages where key = 'growth'`), {
          timeout: 60_000,
        })
        .toBe(m);
    };
    try {
      await pg.goto("/login");
      await submitLogin(
        pg,
        admin,
        /\/(app|admin|create-restaurant|onboarding)/,
        "platform admin sign in",
      );
      // Warm both cached pages first so a stale cache would show.
      for (const url of ["/pricing", "/id/pricing"]) await open(visitor, url);
      await set(String(monthly), String(yearly));
      for (const [url, lang] of [
        ["/pricing", "en"],
        ["/id/pricing", "id"],
      ] as const) {
        await expect
          .poll(
            async () => {
              await open(visitor, url, lang);
              return digits(await visitor.locator("body").innerText());
            },
            { timeout: 60_000, message: `${url} shows ${monthly}` },
          )
          .toContain(String(monthly));
        expect(digits(await visitor.locator("body").innerText())).toContain(String(yearly));
      }
    } finally {
      await set(original[0]!, original[1]!).catch(() =>
        sql(
          `update public.packages set price_monthly = ${original[0]}, price_yearly = ${original[1]} where key = 'growth'`,
        ),
      );
      removeAdmin(adminId);
      await ctx.close();
    }
  });
});
