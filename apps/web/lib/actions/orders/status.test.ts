import { describe, expect, it } from "vitest";

import { canStaffMove, canTransition, ORDER_STATUSES } from "./status";

const LEGAL = [
  "placed>accepted",
  "placed>cancelled",
  "accepted>preparing",
  "accepted>cancelled",
  "preparing>ready",
  "preparing>cancelled",
  "ready>served",
  "served>completed",
];

const pairs = ORDER_STATUSES.flatMap((from) => ORDER_STATUSES.map((to) => ({ from, to })));

describe("the order state machine", () => {
  it.each(pairs)("$from to $to", ({ from, to }) => {
    const legal = LEGAL.includes(`${from}>${to}`);
    expect(canTransition(from, to)).toBe(legal);
    expect(canStaffMove(from, to)).toBe(legal && to !== "completed");
  });
});
