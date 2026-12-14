import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { linkErrorFrom } from "./gate";

describe("linkErrorFrom", () => {
  it.each(["invalid_link", "unavailable", "outcome_unknown"])("accepts %s", (code) => {
    expect(linkErrorFrom(code)).toBe(code);
    expect(linkErrorFrom([code, "other"])).toBe(code);
  });

  it.each([undefined, "", "unknown", "rate_limited", "<script>"])("drops %s", (value) => {
    expect(linkErrorFrom(value)).toBeUndefined();
  });
});
