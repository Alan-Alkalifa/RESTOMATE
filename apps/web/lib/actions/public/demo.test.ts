import { afterEach, describe, expect, it, vi } from "vitest";
import { getDemoStorefrontUrl } from "./demo";

afterEach(() => vi.unstubAllEnvs());

const env = (appUrl: string, rootDomain: string) => {
  vi.stubEnv("NEXT_PUBLIC_APP_URL", appUrl);
  vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", rootDomain);
};

describe("getDemoStorefrontUrl", () => {
  it("is the demo storefront on the root domain", () => {
    env("https://app.example.test", "example.test");
    expect(getDemoStorefrontUrl()).toBe("https://example.test/s/demo");
  });

  it("keeps the scheme and port of a local setup", () => {
    env("http://app.localhost:3000", "localhost:3000");
    expect(getDemoStorefrontUrl()).toBe("http://localhost:3000/s/demo");
  });

  it.each([
    ["", "example.test"],
    ["https://app.example.test", ""],
    ["not a url", "example.test"],
    ["https://app.example.test", "https://example.test/"],
  ])("is null when the URLs are unset or invalid (%j, %j)", (appUrl, rootDomain) => {
    env(appUrl, rootDomain);
    expect(getDemoStorefrontUrl()).toBeNull();
  });
});
