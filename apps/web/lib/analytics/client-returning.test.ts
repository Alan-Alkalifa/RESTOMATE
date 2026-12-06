// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://app.restomate.test/app/orders/first"}
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import {
  eventsIn,
  readRequest,
  stubEnv,
  untilTimerArmed,
  USER_A,
  type Sent,
  warmTestingLibrary,
} from "./testing/helpers";

beforeAll(warmTestingLibrary, 120_000);

afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("a returning user keeps the ID until sign-out, and each masked page still counts", async () => {
  stubEnv();
  const sent: Promise<Sent>[] = [];
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    sent.push(readRequest(String(url), init));
    return Promise.resolve(new Response('{"status":1}', { status: 200 }));
  });
  localStorage.setItem("restomate.analytics_user", USER_A);

  // Load first, with real timers (a first load is slow on a busy machine); then time is ours.
  const analytics = await import("./client");
  await import("posthog-js/dist/module.slim.no-external"); // the SDK the client loads lazily
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  analytics.initAnalytics();
  analytics.setAnalyticsUser(USER_A);
  analytics.capturePageview("/app/orders/second"); // the same masked URL, another page
  analytics.capturePageview("/app/orders/second"); // the same page
  analytics.setAnalyticsUser(null);
  analytics.capturePageview("/login");

  // The batch timer is 3 seconds.
  await untilTimerArmed(vi);
  await vi.advanceTimersByTimeAsync(3000);
  await vi.advanceTimersByTimeAsync(200);
  vi.useRealTimers();
  const events = eventsIn(await Promise.all(sent));
  expect(events.map((e) => e.event)).toEqual(["$pageview", "$pageview", "$pageview"]);

  const ids = events.map((e) => e.distinct_id ?? e.properties.distinct_id);
  expect(ids.slice(0, 2)).toEqual([USER_A, USER_A]);
  expect(ids[2]).not.toBe(USER_A);
  expect(localStorage.getItem("restomate.analytics_user")).toBeNull();
  expect(localStorage.getItem("restomate.analytics_id")).toBe(ids[2]);
}, 120_000);
