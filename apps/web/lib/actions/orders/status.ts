// The order state machine for the UI. It mirrors the database (migration *_order_state_machine.sql),
// which is what enforces it. Pure, safe in a client component.

export const ORDER_STATUSES = [
  "placed",
  "accepted",
  "preparing",
  "ready",
  "served",
  "completed",
  "cancelled",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Every move the database accepts. */
export const ORDER_TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  placed: ["accepted", "cancelled"],
  accepted: ["preparing", "cancelled"],
  preparing: ["ready", "cancelled"],
  ready: ["served"],
  served: ["completed"], // only once paid: see canStaffMove
  completed: [],
  cancelled: [],
};

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}

/** A move staff can make. Never to `completed`: paying a bill does that. */
export function canStaffMove(from: OrderStatus, to: OrderStatus): boolean {
  return to !== "completed" && canTransition(from, to);
}
