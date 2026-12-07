// @vitest-environment jsdom
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import {
  seededError,
  stubEnv,
  untilTimerArmed,
  USER_A,
  warmTestingLibrary,
} from "./testing/helpers";

beforeAll(warmTestingLibrary, 120_000);

afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("an unreachable host and blocked storage never throw, block or report themselves", async () => {
  stubEnv();
  const fetch = vi.fn(() => Promise.reject(new TypeError("Failed to fetch")));
  vi.stubGlobal("fetch", fetch);
  for (const method of ["getItem", "setItem", "removeItem"] as const) {
    vi.spyOn(Storage.prototype, method).mockImplementation(() => {
      throw new Error("SecurityError");
    });
  }
  const failures = vi.fn();
  window.addEventListener("unhandledrejection", failures);
  process.on("unhandledRejection", failures);

  // Load first, with real timers (a first load is slow on a busy machine); then time is ours.
  const analytics = await import("./client");
  await import("posthog-js/dist/module.slim.no-external"); // the SDK the client loads lazily
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  // Every call returns on its own, with nothing awaited.
  analytics.initAnalytics();
  analytics.capture("signup_completed", { locale: "en" });
  analytics.setAnalyticsUser(USER_A);
  analytics.captureError(seededError());

  // The batch timer is 3 seconds; the send fails, and nothing is reported or left unhandled.
  await untilTimerArmed(vi);
  await vi.advanceTimersByTimeAsync(3000);
  expect(fetch).toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(100);
  vi.useRealTimers();
  await new Promise((resolve) => setImmediate(resolve)); // real turns, for unhandled rejections
  expect(failures).not.toHaveBeenCalled();
  process.off("unhandledRejection", failures);
}, 120_000);
