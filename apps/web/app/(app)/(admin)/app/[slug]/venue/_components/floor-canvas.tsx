"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useI18n } from "@/components/i18n/provider";
import { cn } from "@/components/ui/cn";
import type { FloorTable } from "@/lib/actions/venue/read";
import { CANVAS_ASPECT, GRID, nudge, pointToGrid, sizeOf, snap, type Pose } from "../_lib/plan";

export type PlacedTable = { table: FloorTable; pose: Pose };

/** A drag shorter than this many pixels is a tap: it selects and moves nothing. */
const DRAG_THRESHOLD_PX = 4;

/**
 * The area's canvas: tables at their grid position, scaled onto it. Move one by dragging (mouse, pen
 * or finger) or, once it has focus, with the arrow keys. Nothing needs hover. Tables are large enough
 * to hit with a finger on a tablet standing in the room.
 */
export function FloorCanvas({
  label,
  helpId,
  placed,
  selectedId,
  canManage,
  onSelect,
  onMove,
}: {
  label: string;
  helpId: string;
  placed: PlacedTable[];
  selectedId: string | null;
  canManage: boolean;
  onSelect: (id: string | null) => void;
  /** A finished move: a drop, or one arrow key press (`nudged`). */
  onMove: (id: string, pose: Pose, nudged: boolean) => void;
}) {
  const { t } = useI18n();
  const canvas = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{
    id: string;
    pose: Pose;
    grab: { x: number; y: number };
    start: { x: number; y: number };
    moved: boolean;
  } | null>(null);

  function begin(event: PointerEvent<HTMLDivElement>, item: PlacedTable) {
    onSelect(item.table.id);
    const rect = canvas.current?.getBoundingClientRect();
    if (!canManage || !rect) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const at = pointToGrid(event.clientX, event.clientY, rect);
    setDrag({
      id: item.table.id,
      pose: item.pose,
      grab: { x: at.x - item.pose.x, y: at.y - item.pose.y },
      start: { x: event.clientX, y: event.clientY },
      moved: false,
    });
  }

  function track(event: PointerEvent<HTMLDivElement>) {
    const rect = canvas.current?.getBoundingClientRect();
    if (!drag || !rect) return;
    const far =
      drag.moved ||
      Math.hypot(event.clientX - drag.start.x, event.clientY - drag.start.y) > DRAG_THRESHOLD_PX;
    if (!far) return;
    const at = pointToGrid(event.clientX, event.clientY, rect);
    setDrag({
      ...drag,
      moved: true,
      pose: { ...drag.pose, x: snap(at.x - drag.grab.x), y: snap(at.y - drag.grab.y) },
    });
  }

  function end(event: PointerEvent<HTMLDivElement>) {
    if (!drag) return;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    if (drag.moved) onMove(drag.id, drag.pose, false);
    setDrag(null);
  }

  function key(event: KeyboardEvent<HTMLDivElement>, item: PlacedTable) {
    if (event.key === "Escape") return onSelect(null);
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      return onSelect(item.table.id);
    }
    if (!canManage) return;
    const next = nudge(item.pose, event.key, event.shiftKey);
    if (!next) return;
    event.preventDefault(); // arrows move the table, not the page
    onSelect(item.table.id);
    if (next.x !== item.pose.x || next.y !== item.pose.y) onMove(item.table.id, next, true);
  }

  return (
    <div className="p-4 sm:p-6">
      <div
        ref={canvas}
        role="group"
        aria-label={label}
        aria-describedby={helpId}
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) onSelect(null);
        }}
        // As wide as the page, but no taller than the room left under the toolbar, so the whole plan
        // shows on a 1280x800 tablet. 31rem keeps the smallest table at the 44 px touch size.
        style={{
          aspectRatio: String(CANVAS_ASPECT),
          maxWidth: `max(31rem, calc((100dvh - 29rem) * ${CANVAS_ASPECT}))`,
        }}
        className="relative mx-auto w-full rounded-xl border border-border bg-dominant-50"
      >
        {placed.map((item) => {
          const { table } = item;
          const pose = drag?.id === table.id ? drag.pose : item.pose;
          const size = sizeOf(pose);
          const selected = selectedId === table.id;
          return (
            <div
              key={table.id}
              role="button"
              tabIndex={0}
              aria-pressed={selected}
              aria-label={t(table.isActive ? "venue.floor.table" : "venue.floor.table_inactive", {
                label: table.label,
                capacity: table.capacity,
              })}
              onPointerDown={(event) => begin(event, item)}
              onPointerMove={track}
              onPointerUp={end}
              onPointerCancel={end}
              onKeyDown={(event) => key(event, item)}
              style={{
                left: `${(pose.x / GRID) * 100}%`,
                top: `${(pose.y / GRID) * 100}%`,
                width: `${(size.w / GRID) * 100}%`,
                height: `${(size.h / GRID) * 100 * CANVAS_ASPECT}%`,
              }}
              className={cn(
                "@container absolute flex -translate-x-1/2 -translate-y-1/2 select-none flex-col items-center justify-center overflow-hidden border-2 bg-surface px-1 text-center shadow-xs outline-none",
                "focus-visible:ring-2 focus-visible:ring-secondary-600 focus-visible:ring-offset-2",
                canManage && "cursor-grab touch-none active:cursor-grabbing",
                pose.shape === "round" ? "rounded-full" : "rounded-lg",
                selected ? "border-secondary-600 bg-primary-soft" : "border-border-control",
                !table.isActive && "border-dashed opacity-60",
                drag?.id === table.id && drag.moved && "z-10 shadow-lg",
              )}
            >
              <span className="max-w-full truncate text-body-sm font-semibold text-text">
                {table.label}
              </span>
              {/* A narrow table has no room for the words; its accessible name always has them. */}
              <span className="hidden max-w-full truncate text-caption text-text-secondary @min-[3rem]:block">
                {t("venue.floor.seats", { count: table.capacity })}
              </span>
              <span className="max-w-full text-caption text-text-secondary @min-[3rem]:hidden">
                {table.capacity}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
