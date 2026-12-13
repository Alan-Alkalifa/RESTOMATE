import { describe, expect, it } from "vitest";
import type { Station } from "@/lib/actions/venue/read";
import { routedCount, routingOf } from "./stations";

const station = (id: string, more: Partial<Station> = {}): Station => ({
  id,
  name: id,
  sortOrder: 0,
  isDefault: false,
  isActive: true,
  ...more,
});
const stations = [
  station("kitchen", { isDefault: true }),
  station("bar"),
  station("grill", { isActive: false }),
];
const route = (routedStationId: string | null) => ({
  categoryId: "c",
  stationId: "x",
  routedStationId,
});

describe("routingOf", () => {
  it("follows a route, and the default without one", () => {
    expect(routingOf(route("bar"), stations)).toMatchObject({
      kind: "routed",
      station: { id: "bar" },
    });
    expect(routingOf(route(null), stations)).toMatchObject({
      kind: "unassigned",
      fallback: { id: "kitchen" },
    });
    expect(routingOf(undefined, stations).kind).toBe("unassigned");
  });
  it("says when a route waits for a deactivated station", () => {
    expect(routingOf(route("grill"), stations)).toMatchObject({
      kind: "off",
      station: { id: "grill" },
      fallback: { id: "kitchen" },
    });
  });
  it("has nowhere to send anything without a station", () => {
    expect(routingOf(route(null), [])).toEqual({ kind: "none" });
  });
});

describe("routedCount", () => {
  it("counts only explicit routes", () => {
    expect(routedCount([route("bar"), route(null), route("bar")], "bar")).toBe(2);
  });
});
