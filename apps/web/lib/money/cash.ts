import { assertWholeNumber } from "./assert";

/**
 * Cash handed over against an amount still due. `applied` is what counts towards the bill (less
 * than `due` is a part payment) and `change` is what goes back to the guest.
 */
export function calculateCash(due: number, tendered: number): { applied: number; change: number } {
  assertWholeNumber(due, "due");
  assertWholeNumber(tendered, "tendered");
  const applied = Math.min(due, tendered);
  return { applied, change: tendered - applied };
}
