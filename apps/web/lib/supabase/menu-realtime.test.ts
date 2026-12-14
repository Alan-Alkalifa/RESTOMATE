import { describe, expect, it } from "vitest";
import { menuChannelTopic, parseMenuChange } from "./menu-realtime";

describe("menu realtime helper", () => {
  it("names the channel after the location", () => {
    expect(menuChannelTopic("abc")).toBe("location:abc:menu");
  });
  it("accepts a known kind with an id and ignores anything else", () => {
    expect(parseMenuChange({ kind: "item", id: "x" })).toEqual({ kind: "item", id: "x" });
    expect(parseMenuChange({ kind: "override", id: 5 })).toEqual({ kind: "override", id: null });
    expect(parseMenuChange({ kind: "resync" })).toBeNull();
    expect(parseMenuChange({ kind: "other", id: "x" })).toBeNull();
    expect(parseMenuChange(null)).toBeNull();
    expect(parseMenuChange("item")).toBeNull();
  });
});
