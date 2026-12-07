import { createServer, type Server } from "node:http";
import { gunzipSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";
import { waitForHydratedForm } from "./support/login";
import { findLink, waitForMailWith } from "./support/mailpit";
import { orgId, sql } from "./support/onboarding";
import { pngBytes } from "./support/onboarding";
import { TEST_PASSWORD, unique } from "./support/users";

// M1-QA-03 Funnel payloads. The funnel (signup_completed -> onboarding_step_completed -> onboarding_completed ->
// trial_started) must carry no personal data, and the browser's page URLs must be masked.
//
// How: a fake PostHog is started here (a plain HTTP sink that records every body the app sends it), and a SECOND
// app server is started with NEXT_PUBLIC_POSTHOG_KEY and NEXT_PUBLIC_POSTHOG_HOST pointing at it:
//
//   NEXT_PUBLIC_POSTHOG_KEY=phc_qa_sink NEXT_PUBLIC_POSTHOG_HOST=http://127.0.0.1:4318 \
//     pnpm exec next dev --port 3100          (all other variables as for the normal local run)
//   E2E_FUNNEL_BASE_URL=http://localhost:3100 pnpm exec playwright test funnel-qa --project=desktop
//
// Then a real user signs up, confirms by email, creates a restaurant and finishes onboarding, and every byte sent is
// searched for what must never leave: the email, the name, the restaurant name, the web address, the password, the
// confirmation token and any session token. Nothing real is contacted: the sink is on this machine.

const BASE = process.env.E2E_FUNNEL_BASE_URL;
const SINK_PORT = Number(process.env.E2E_FUNNEL_SINK_PORT ?? 4318);

test.skip(!BASE, "needs a second app server pointed at the sink: see the header of this file");
test.use({ baseURL: BASE });

type Captured = { url: string; text: string };

function startSink(captured: Captured[]): Promise<Server> {
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const headers = {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "*",
        "access-control-allow-methods": "POST, GET, OPTIONS",
      };
      if (req.method === "OPTIONS") {
        res.writeHead(204, headers).end();
        return;
      }
      let raw = Buffer.concat(chunks);
      if (raw.length > 2 && raw[0] === 0x1f && raw[1] === 0x8b) raw = gunzipSync(raw);
      let text = raw.toString("utf8");
      // The browser SDK may send `data=<base64 json>` as a form.
      if (text.startsWith("data=")) {
        try {
          text = Buffer.from(decodeURIComponent(text.slice(5)), "base64").toString("utf8");
        } catch {
          /* keep the raw text */
        }
      }
      captured.push({ url: `${req.method} ${req.url ?? ""}`, text: `${req.url ?? ""}\n${text}` });
      res.writeHead(200, { ...headers, "content-type": "application/json" }).end('{"status":1}');
    });
  });
  return new Promise((resolve) => server.listen(SINK_PORT, "127.0.0.1", () => resolve(server)));
}

/** Every event object in every captured body: a batch, a single event or an array of them. */
function eventsOf(captured: Captured[]): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  const take = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(take);
    else if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      if (typeof o.event === "string") out.push(o);
      else if (o.batch) take(o.batch);
    }
  };
  for (const c of captured) {
    const body = c.text.slice(c.text.indexOf("\n") + 1);
    try {
      take(JSON.parse(body));
    } catch {
      /* not JSON: still searched for personal data below */
    }
  }
  return out;
}

const props = (e: Record<string, unknown>) => (e.properties ?? {}) as Record<string, unknown>;
const distinctId = (e: Record<string, unknown>) =>
  String(e.distinct_id ?? props(e).distinct_id ?? "");

test.describe.configure({ mode: "serial" });

const captured: Captured[] = [];
let sink: Server | undefined;

test.beforeAll(async () => {
  sink = await startSink(captured);
});
test.afterAll(async () => {
  await new Promise((r) => sink?.close(() => r(null)));
});

async function heading(page: Page, name: string) {
  await expect(page.getByRole("heading", { name })).toBeVisible({ timeout: 90_000 });
}

test("signup to trial: every funnel event arrives once, with an opaque id and no personal data", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(600_000);
  const tag = unique("fn").replace(/-/g, "");
  const email = `funnel.${tag}@example.test`;
  const person = `Zorbax Quillen ${tag.slice(-4)}`;
  const restaurant = `Zorbax Bistro ${tag.slice(-4)}`;
  const slug = `zorbax-${tag.slice(-8)}`;

  // Sign up, confirm by the link in the mail (rewritten to this server), create, finish.
  await page.goto("/signup", { timeout: 150_000 });
  await waitForHydratedForm(page, "signup form");
  await page.getByLabel("Your name").fill(person);
  await page.getByLabel("Email").fill(email);
  await page.locator('input[name="password"]').fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await heading(page, "Check your email");
  const mail = await waitForMailWith(email, "/auth/confirm");
  const link = new URL(findLink(mail.html + mail.text, "/auth/confirm"));
  const tokenHash = link.searchParams.get("token_hash") ?? "";
  expect(tokenHash.length).toBeGreaterThan(10);
  await page.goto(`${link.pathname}${link.search}`, { timeout: 150_000 });
  await heading(page, "Set up your restaurant");

  await waitForHydratedForm(page, "create-restaurant form");
  await page.locator('input[name="name"]').fill(restaurant);
  await page.locator('input[name="slug"]').fill(slug);
  await expect(page.getByText(/This address is available/i)).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Create restaurant" }).click();
  await page.waitForURL(new RegExp(`/onboarding/${slug}`), { timeout: 90_000 });
  await heading(page, "Your first location");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await heading(page, "Logo and colours");
  await page.locator('input[name="brandPrimary"]').fill("#1A7F5A");
  await page
    .locator('input[name="logo"]')
    .setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: pngBytes() });
  await page.getByRole("button", { name: "Save and continue" }).click();
  await heading(page, "Choose your plan");
  await page.getByRole("radio", { name: /Growth/ }).check();
  await page.getByRole("button", { name: "Finish setup" }).click();
  await page.waitForURL(new RegExp(`/app/${slug}`), { timeout: 90_000 });
  // Let the last sends finish.
  await page.waitForTimeout(8_000);

  const userId = sql(`select id from auth.users where email = '${email}'`);
  const org = orgId(slug);
  expect(userId).toMatch(/^[0-9a-f-]{36}$/);

  const events = eventsOf(captured);
  test.info().annotations.push({
    type: "captured",
    description: `${captured.length} requests, ${events.length} events: ${[...new Set(events.map((e) => e.event))].join(", ")}`,
  });
  expect(captured.length, "the app sent something to the sink").toBeGreaterThan(0);

  // The funnel: each step once, the ids opaque and the same user all the way.
  const named = (n: string) => events.filter((e) => e.event === n);
  expect(named("signup_completed"), "signup_completed").toHaveLength(1);
  expect(named("onboarding_completed"), "onboarding_completed").toHaveLength(1);
  expect(named("trial_started"), "trial_started").toHaveLength(1);
  const steps = named("onboarding_step_completed").map((e) => props(e).step);
  expect([...steps].sort(), "one event per onboarding step").toEqual([
    "branding",
    "location",
    "plan",
  ]);
  for (const n of [
    "signup_completed",
    "onboarding_step_completed",
    "onboarding_completed",
    "trial_started",
  ]) {
    for (const e of named(n)) expect(distinctId(e), `${n} distinct id`).toBe(userId);
  }
  expect(props(named("signup_completed")[0]!).locale).toBe("en");
  expect(props(named("onboarding_completed")[0]!).package_key).toBe("growth");
  expect(props(named("trial_started")[0]!).package_key).toBe("growth");
  // The restaurant is only ever the PostHog group, by its opaque id.
  for (const e of events.filter(
    (x) => x.event !== "signup_completed" && String(x.event).startsWith("onboarding"),
  )) {
    const groups = props(e).$groups as Record<string, unknown> | undefined;
    if (groups) expect(Object.values(groups)).toEqual([org]);
  }

  // No identify, no person properties, no IP.
  for (const e of events) {
    const p = props(e);
    expect(e.event, "no identify").not.toBe("$identify");
    expect(p.$set, `${e.event}: $set`).toBeUndefined();
    expect(p.$set_once, `${e.event}: $set_once`).toBeUndefined();
    // The app sends `$ip: null` and `$geoip_disable: true` on purpose (lib/analytics/payload.ts): PostHog is told
    // not to record the address. Anything else, a real address or a missing flag, is a leak.
    expect(p.$ip ?? null, `${e.event}: $ip`).toBeNull();
    if (p.$ip !== undefined) expect(p.$geoip_disable, `${e.event}: $geoip_disable`).toBe(true);
    expect(e.$set, `${e.event}: top-level $set`).toBeUndefined();
  }

  // Every byte sent: nothing that identifies the person, the restaurant, or opens an account.
  const everything = captured.map((c) => c.text).join("\n");
  const decoded = `${everything}\n${decodeURIComponent(everything.replace(/%(?![0-9A-Fa-f]{2})/g, "%25"))}`;
  const forbidden: Record<string, string> = {
    email: email,
    "email local part": email.split("@")[0]!,
    "email domain": "@example.test",
    "person name": person,
    "first name": "Zorbax",
    "restaurant name": restaurant,
    "web address (slug)": slug,
    password: TEST_PASSWORD,
    "confirmation token": tokenHash,
  };
  for (const [what, value] of Object.entries(forbidden)) {
    expect(decoded.includes(value), `${what} was sent to analytics`).toBe(false);
  }
  expect(decoded, "a JWT (session token) was sent").not.toMatch(
    /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./,
  );

  // Page URLs are masked: no slug or token, only known words and `:id`.
  const origin = new URL(baseURL ?? "http://localhost:3100").origin;
  const urls = events
    .map((e) => props(e).$current_url)
    .filter((u): u is string => typeof u === "string");
  test.info().annotations.push({ type: "page-urls", description: [...new Set(urls)].join(" ") });
  for (const u of urls) {
    expect(u.startsWith(origin) || u.startsWith("https://"), `${u} host`).toBe(true);
    expect(u, "a page URL carries a token").not.toMatch(/token|hash|code=/i);
    expect(u).not.toContain(slug);
  }
});
