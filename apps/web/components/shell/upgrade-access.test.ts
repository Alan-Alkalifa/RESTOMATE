import { beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({ getAppEnv: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => env);

import { getUpgradeAccess, pricingUrl } from "./upgrade-access";

beforeEach(() => {
  env.getAppEnv.mockReturnValue({
    NEXT_PUBLIC_APP_URL: "https://app.restomate.test",
    NEXT_PUBLIC_ROOT_DOMAIN: "restomate.test",
  });
});

describe("pricingUrl", () => {
  it("points at the public pricing page in the visitor's language", () => {
    expect(pricingUrl("en")).toBe("https://restomate.test/pricing");
    expect(pricingUrl("id")).toBe("https://restomate.test/id/pricing");
  });
  it("uses the app's scheme, so it works locally over http", () => {
    env.getAppEnv.mockReturnValue({
      NEXT_PUBLIC_APP_URL: "http://app.localhost:3000",
      NEXT_PUBLIC_ROOT_DOMAIN: "localhost:3000",
    });
    expect(pricingUrl("en")).toBe("http://localhost:3000/pricing");
  });
  it("is null when the public URLs aren't configured", () => {
    env.getAppEnv.mockImplementation(() => {
      throw new Error("env");
    });
    expect(pricingUrl("en")).toBeNull();
  });
});

describe("getUpgradeAccess", () => {
  it("gives the link only to someone who manages billing", () => {
    expect(getUpgradeAccess(true, "en")).toEqual({
      canUpgrade: true,
      href: "https://restomate.test/pricing",
    });
    expect(getUpgradeAccess(false, "en")).toEqual({ canUpgrade: false, href: null });
  });
});
