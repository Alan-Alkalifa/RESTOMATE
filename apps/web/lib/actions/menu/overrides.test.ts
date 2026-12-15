import { describe, expect, it } from "vitest";

import { effectivePrice, isSoldOut, localDate } from "./overrides";

// 2026-12-07 17:00:00Z is midnight on the 8th in Jakarta (UTC+7) and 07:00 on the 7th in Honolulu.
const justBefore = new Date("2026-12-07T16:59:59Z");
const midnightJakarta = new Date("2026-12-07T17:00:00Z");
const midnightHonolulu = new Date("2026-12-08T10:00:00Z");

describe("sold out resets on the location's local day", () => {
  it("is the same instant, two different days", () => {
    expect(localDate("Asia/Jakarta", justBefore)).toBe("2026-12-07");
    expect(localDate("Asia/Jakarta", midnightJakarta)).toBe("2026-12-08");
    expect(localDate("Pacific/Honolulu", midnightJakarta)).toBe("2026-12-07");
  });

  it("Jakarta resets at its midnight, Honolulu still sold out", () => {
    expect(isSoldOut("2026-12-07", "Asia/Jakarta", justBefore)).toBe(true);
    expect(isSoldOut("2026-12-07", "Asia/Jakarta", midnightJakarta)).toBe(false);
    expect(isSoldOut("2026-12-07", "Pacific/Honolulu", midnightJakarta)).toBe(true);
  });

  it("Honolulu resets at its own midnight", () => {
    expect(isSoldOut("2026-12-07", "Pacific/Honolulu", new Date("2026-12-08T09:59:59Z"))).toBe(
      true,
    );
    expect(isSoldOut("2026-12-07", "Pacific/Honolulu", midnightHonolulu)).toBe(false);
  });

  it("a future date is not sold out yet, and null never is", () => {
    expect(isSoldOut("2026-12-08", "Asia/Jakarta", justBefore)).toBe(false);
    expect(isSoldOut(null, "Asia/Jakarta", justBefore)).toBe(false);
  });
});

describe("effective price", () => {
  it("the override wins, 0 included, and null inherits", () => {
    expect(effectivePrice(25000, 27500)).toBe(27500);
    expect(effectivePrice(25000, 0)).toBe(0);
    expect(effectivePrice(25000, null)).toBe(25000);
  });
});
