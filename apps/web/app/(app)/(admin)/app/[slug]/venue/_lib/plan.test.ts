import { describe, expect, it } from "vitest";
import type { FloorTable } from "@/lib/actions/venue/read";
import {
  changesByArea,
  clampGrid,
  emptyHistory,
  naturalSort,
  nudge,
  pendingChanges,
  pointToGrid,
  poseOf,
  record,
  redo,
  rotated,
  sizeOf,
  snap,
  undo,
  type Pose,
} from "./plan";

const table = (id: string, over: Partial<FloorTable> = {}): FloorTable => ({
  id,
  areaId: "a1",
  label: id,
  capacity: 4,
  x: 100,
  y: 200,
  shape: "square",
  rotation: 0,
  isActive: true,
  ...over,
});
const pose: Pose = { x: 100, y: 200, shape: "square", rotation: 0 };

describe("keyboard nudging", () => {
  it("moves 10 units, or 50 with Shift, one arrow at a time", () => {
    expect(nudge(pose, "ArrowRight")).toMatchObject({ x: 110, y: 200 });
    expect(nudge(pose, "ArrowLeft")).toMatchObject({ x: 90 });
    expect(nudge(pose, "ArrowUp")).toMatchObject({ y: 190 });
    expect(nudge(pose, "ArrowDown", true)).toMatchObject({ y: 250 });
  });
  it("stops at the edges of the grid", () => {
    expect(nudge({ ...pose, x: 3 }, "ArrowLeft")?.x).toBe(0);
    expect(nudge({ ...pose, x: 995, y: 1000 }, "ArrowRight", true)).toMatchObject({
      x: 1000,
      y: 1000,
    });
  });
  it("ignores other keys, and keeps shape and rotation", () => {
    expect(nudge(pose, "a")).toBeNull();
    expect(nudge({ ...pose, shape: "rect", rotation: 90 }, "ArrowDown")).toMatchObject({
      shape: "rect",
      rotation: 90,
    });
  });
});

describe("undo and redo", () => {
  const one = { t1: { ...pose, x: 110 } };
  const two = { t1: { ...pose, x: 120 } };
  it("undoes one step at a time, and redoes it", () => {
    let h = emptyHistory();
    h = record(h, one);
    h = record(h, two);
    expect(h.present).toBe(two);
    h = undo(h);
    expect(h.present).toBe(one);
    h = undo(h);
    expect(h.present).toEqual({});
    expect(undo(h)).toBe(h); // nothing left to undo
    h = redo(h);
    expect(h.present).toBe(one);
    h = redo(redo(h));
    expect(h.present).toBe(two);
    expect(redo(h)).toBe(h);
  });
  it("a new change after an undo drops the redo steps", () => {
    let h = record(record(emptyHistory(), one), two);
    h = undo(h);
    h = record(h, { t1: { ...pose, x: 999 } });
    expect(h.future).toEqual([]);
  });
  it("recording the same present is not a step", () => {
    const h = record(emptyHistory(), one);
    expect(record(h, h.present)).toBe(h);
  });
});

describe("pending changes", () => {
  it("keeps only what differs from the server, and drops tables that are gone", () => {
    const tables = [table("t1"), table("t2", { areaId: "a2" })];
    const overrides = {
      t1: { ...pose, x: 400 },
      t2: poseOf(tables[1]!), // the same as saved: not a change
      gone: { ...pose, x: 1 },
    };
    expect(Object.keys(pendingChanges(tables, overrides))).toEqual(["t1"]);
  });
  it("groups by area for saveTablePositions, with all five fields", () => {
    const tables = [table("t1"), table("t2", { areaId: "a2" })];
    const groups = changesByArea(tables, { t1: { ...pose, x: 5 }, t2: { ...pose, rotation: 90 } });
    expect(groups.get("a1")).toEqual([
      { tableId: "t1", x: 5, y: 200, shape: "square", rotation: 0 },
    ]);
    expect(groups.get("a2")).toEqual([
      { tableId: "t2", x: 100, y: 200, shape: "square", rotation: 90 },
    ]);
  });
});

describe("grid helpers", () => {
  it("scales the pointer onto 0 to 1000 and clamps", () => {
    const rect = { left: 100, top: 50, width: 600, height: 400 };
    expect(pointToGrid(400, 250, rect)).toEqual({ x: 500, y: 500 });
    expect(pointToGrid(0, 9999, rect)).toEqual({ x: 0, y: 1000 });
  });
  it("snaps and clamps", () => {
    expect(snap(502)).toBe(500);
    expect(snap(503)).toBe(505);
    expect(clampGrid(-4)).toBe(0);
    expect(clampGrid(1200)).toBe(1000);
  });
  it("swaps a rectangle's sides when it is turned", () => {
    expect(sizeOf({ shape: "rect", rotation: 0 })).toEqual({ w: 150, h: 90 });
    expect(sizeOf({ shape: "rect", rotation: 90 })).toEqual({ w: 90, h: 150 });
    expect(rotated({ ...pose, rotation: 90 }).rotation).toBe(0);
  });
  it("sorts labels naturally", () => {
    expect(
      naturalSort([{ label: "T10" }, { label: "T2" }, { label: "T1" }]).map((t) => t.label),
    ).toEqual(["T1", "T2", "T10"]);
  });
});
