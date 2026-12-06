import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanProperties } from "./payload";
import {
  eventsIn,
  expectNoSeeds,
  ORG,
  readRequest,
  SEEDS as S,
  stubEnv,
  USER_A,
  type Sent,
  type SentEvent,
} from "./testing/helpers";

const REQUEST_CONTEXT = Symbol.for("@next/request-context");
const CREATED = "2026-12-01T00:00:00Z";
const DONE = "2026-12-01T00:10:00Z";
const member = { userId: USER_A, orgId: ORG };
const completion = {
  packageKey: "growth",
  startedAt: CREATED,
  completedAt: DONE,
  trialEndsAt: "2026-12-15T00:00:00Z",
};

let sent: Promise<Sent>[];
let tasks: Promise<unknown>[];

/** Everything sent so far, after checking that no seed is in it. */
async function events(): Promise<(SentEvent & { uuid?: string })[]> {
  await Promise.all(tasks);
  const requests = await Promise.all(sent);
  expectNoSeeds(requests);
  return eventsIn(requests);
}

/** A property of ours, without the ones the SDK and the cleaner add (all `$...`, and the token). */
const own = (event: SentEvent) =>
  Object.fromEntries(
    Object.entries(event.properties).filter(([key]) => !key.startsWith("$") && key !== "token"),
  );

// Load the heavy modules once, outside any test's own time limit (see server.test.ts).
beforeAll(async () => {
  await import("./funnel");
}, 120_000);

beforeEach(() => {
  vi.resetModules();
  stubEnv();
  sent = [];
  tasks = [];
  Object.assign(globalThis, {
    [REQUEST_CONTEXT]: { get: () => ({ waitUntil: (t: Promise<unknown>) => tasks.push(t) }) },
  });
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    sent.push(readRequest(String(url), init));
    return Promise.resolve(new Response(JSON.stringify({ status: 1 }), { status: 200 }));
  });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, REQUEST_CONTEXT);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("funnel events", () => {
  it("use the user ID as the distinct ID, the org as the group and only allowed properties", async () => {
    const funnel = await import("./funnel");
    funnel.trackSignupCompleted({ userId: USER_A, locale: "id" });
    funnel.trackOnboardingStep(member, "location", CREATED);
    funnel.trackOnboardingCompleted(member, completion);

    const all = await events();
    const named = Object.fromEntries(all.map((e) => [e.event, e]));
    expect(all.map((e) => e.event).sort()).toEqual([
      "onboarding_completed",
      "onboarding_step_completed",
      "signup_completed",
      "trial_started",
    ]);
    for (const event of all) {
      expect(event.distinct_id).toBe(USER_A);
      expect(event.properties).not.toHaveProperty("$set");
      expect(event.properties).not.toHaveProperty("$set_once");
    }
    expect(named.signup_completed.properties.$groups).toBeUndefined(); // no org yet
    expect(own(named.signup_completed)).toEqual({ locale: "id" });
    expect(own(named.onboarding_step_completed)).toEqual({
      step: "location",
      duration_seconds: expect.any(Number),
    });
    expect(own(named.onboarding_completed)).toEqual({
      package_key: "growth",
      duration_seconds: 600,
    });
    expect(own(named.trial_started)).toEqual({ package_key: "growth" });
    for (const name of ["onboarding_step_completed", "onboarding_completed", "trial_started"]) {
      expect(named[name].properties.$groups).toEqual({ organization: ORG });
    }
    expect(Date.parse(named.onboarding_completed.timestamp!)).toBe(Date.parse(DONE));
    expect(Date.parse(named.trial_started.timestamp!)).toBe(Date.parse(DONE) + 1);
  });

  it("drop whatever is not allowed, personal data included", async () => {
    const funnel = await import("./funnel");
    funnel.trackSignupCompleted({
      userId: USER_A,
      locale: S.email as "en",
    });
    funnel.trackOnboardingStep(member, S.firstName as "plan", S.email);
    funnel.trackOnboardingCompleted(member, { ...completion, packageKey: S.slug });

    for (const event of await events()) {
      expect(Object.keys(own(event)).filter((key) => key !== "duration_seconds")).toEqual([]);
    }
  });

  it("give a repeat the same event ID, and another transition another one", async () => {
    const funnel = await import("./funnel");
    funnel.trackOnboardingStep(member, "location", CREATED);
    funnel.trackOnboardingStep(member, "location", CREATED);
    funnel.trackOnboardingStep(member, "branding", CREATED);

    const ids = (await events()).map((e) => e.uuid);
    expect(ids[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  });

  it.each([null, "2026-11-30T00:00:00Z"])(
    "report no trial start for a trial ending at %s",
    async (trialEndsAt) => {
      const funnel = await import("./funnel");
      funnel.trackOnboardingCompleted(member, { ...completion, trialEndsAt });
      await Promise.all(tasks);
      expect(eventsIn(await Promise.all(sent)).map((e) => e.event)).toEqual([
        "onboarding_completed",
      ]);
    },
  );

  it.each([-1, 1.5, Number.NaN, 6281234567890, "60"])("do not send %j as seconds", (value) => {
    expect(cleanProperties("onboarding_completed", { duration_seconds: value })).not.toHaveProperty(
      "duration_seconds",
    );
  });
});
