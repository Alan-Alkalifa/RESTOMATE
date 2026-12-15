import type { FloorTable } from "@/lib/actions/venue/read";

/** The contract's grid: x and y are integers 0 to 1000 over the area's canvas, not pixels. */
export const GRID = 1000;
/** The canvas is wider than tall; the screen scales the grid onto it. */
export const CANVAS_ASPECT = 3 / 2;
export const NUDGE = 10;
export const NUDGE_FAR = 50;
/** Dropping snaps to this many grid units, so a layout looks tidy. */
export const SNAP = 5;

export type Shape = "square" | "round" | "rect";
export type Rotation = 0 | 90;
export type Pose = { x: number; y: number; shape: Shape; rotation: Rotation };
/** The layout changes made and not yet saved, by table id: the whole pose of each moved table. */
export type Overrides = Readonly<Record<string, Pose>>;

export const SHAPES: readonly Shape[] = ["square", "round", "rect"];

export const clampGrid = (n: number) => Math.max(0, Math.min(GRID, Math.round(n)));

function shapeOf(value: string): Shape {
  return value === "round" || value === "rect" ? value : "square";
}

/** The pose a table has on the server. */
export function poseOf(t: Pick<FloorTable, "x" | "y" | "shape" | "rotation">): Pose {
  return {
    x: clampGrid(t.x),
    y: clampGrid(t.y),
    shape: shapeOf(t.shape),
    rotation: t.rotation === 90 ? 90 : 0,
  };
}

export const samePose = (a: Pose, b: Pose) =>
  a.x === b.x && a.y === b.y && a.shape === b.shape && a.rotation === b.rotation;

/** The pose to show: a pending change, else the saved one. */
export function currentPose(t: FloorTable, overrides: Overrides): Pose {
  return overrides[t.id] ?? poseOf(t);
}

/** Only the changes that differ from what the server has. Tables that are gone are dropped. */
export function pendingChanges(tables: FloorTable[], overrides: Overrides): Overrides {
  const out: Record<string, Pose> = {};
  for (const t of tables) {
    const o = overrides[t.id];
    if (o && !samePose(o, poseOf(t))) out[t.id] = o;
  }
  return out;
}

/** The changes grouped by area, in the shape of `saveTablePositions` (one call per area). */
export function changesByArea(tables: FloorTable[], overrides: Overrides) {
  const pending = pendingChanges(tables, overrides);
  const groups = new Map<
    string,
    { tableId: string; x: number; y: number; shape: Shape; rotation: Rotation }[]
  >();
  for (const t of tables) {
    const pose = pending[t.id];
    if (!pose) continue;
    const list = groups.get(t.areaId) ?? [];
    list.push({ tableId: t.id, ...pose });
    groups.set(t.areaId, list);
  }
  return groups;
}

/** A table's size in grid units across the width of the canvas. A table turned 90 degrees swaps. */
export function sizeOf(pose: Pick<Pose, "shape" | "rotation">): { w: number; h: number } {
  const [w, h] = pose.shape === "rect" ? [150, 90] : [90, 90];
  return pose.rotation === 90 ? { w: h, h: w } : { w, h };
}

/** A table's footprint on the grid: y units are shorter than x units, the canvas being wider than tall. */
function footprint(pose: Pick<Pose, "shape" | "rotation">) {
  const { w, h } = sizeOf(pose);
  return { w, h: h * CANVAS_ASPECT };
}

/**
 * Where a new table starts: the free place nearest the middle, so it never lands on another one and
 * each can be grabbed. Room is kept for the widest shape, the shape being chosen in the same dialog.
 */
export function freeSpot(taken: readonly Pose[]): { x: number; y: number } {
  const room = footprint({ shape: "rect", rotation: 0 });
  const spots: { x: number; y: number }[] = [];
  for (let x = 100; x <= GRID - 100; x += 50) {
    for (let y = 100; y <= GRID - 100; y += 50) spots.push({ x, y });
  }
  const far = (s: { x: number; y: number }) => Math.hypot(s.x - GRID / 2, s.y - GRID / 2);
  spots.sort((a, b) => far(a) - far(b));
  const free = spots.find((s) =>
    taken.every((t) => {
      const other = footprint(t);
      return (
        Math.abs(s.x - t.x) >= (room.w + other.w) / 2 ||
        Math.abs(s.y - t.y) >= (room.h + other.h) / 2
      );
    }),
  );
  // A full room: offset from the middle, so the newest is at least not exactly on another.
  const step = (taken.length % 10) * 20;
  return free ?? { x: GRID / 2 + step, y: GRID / 2 + step };
}

export function snap(n: number): number {
  return clampGrid(Math.round(n / SNAP) * SNAP);
}

/** Where a pointer is on the canvas, in grid units. */
export function pointToGrid(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
): { x: number; y: number } {
  if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
  return {
    x: clampGrid(((clientX - rect.left) / rect.width) * GRID),
    y: clampGrid(((clientY - rect.top) / rect.height) * GRID),
  };
}

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** An arrow key moves the table 10 units; with Shift, 50. Anything else is not a nudge (null). */
export function nudge(pose: Pose, key: string, far = false): Pose | null {
  const dir = ARROWS[key];
  if (!dir) return null;
  const step = far ? NUDGE_FAR : NUDGE;
  return { ...pose, x: clampGrid(pose.x + dir[0] * step), y: clampGrid(pose.y + dir[1] * step) };
}

export function rotated(pose: Pose): Pose {
  return { ...pose, rotation: pose.rotation === 90 ? 0 : 90 };
}

/** Table labels as people read them: T2 before T10. */
export function naturalSort<T extends { label: string }>(items: T[]): T[] {
  return [...items].sort((a, b) =>
    a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: "base" }),
  );
}

/** Undo and redo of the layout: each step is the whole set of pending changes. */
export type History = { past: Overrides[]; present: Overrides; future: Overrides[] };
export const HISTORY_LIMIT = 100;

export const emptyHistory = (): History => ({ past: [], present: {}, future: [] });

/** A new present. Clears redo. A change that equals the present is not a step. */
export function record(h: History, next: Overrides): History {
  if (next === h.present) return h;
  return { past: [...h.past, h.present].slice(-HISTORY_LIMIT), present: next, future: [] };
}

export function undo(h: History): History {
  const previous = h.past.at(-1);
  if (!previous) return h;
  return { past: h.past.slice(0, -1), present: previous, future: [h.present, ...h.future] };
}

export function redo(h: History): History {
  const [next, ...rest] = h.future;
  if (!next) return h;
  return { past: [...h.past, h.present], present: next, future: rest };
}
