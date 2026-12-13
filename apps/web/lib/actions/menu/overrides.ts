/**
 * Location menu overrides (M2-BE-07), the parts code needs. The database resolves the effective
 * price, availability and sold-out state in the views `location_menu_items` and
 * `location_menu_variants`; this is the same rule for code that has the raw values (a test, an
 * order check in M3). Pure: no server-only import.
 *
 * Sold out is a date in the LOCATION's timezone. An item is sold out while that date is today
 * there, so it resets at the location's local midnight and nothing has to switch it back.
 */

/** The date (YYYY-MM-DD) it is at `at` in an IANA timezone. */
export function localDate(timezone: string, at: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

/** Sold out now? `soldOutOn` is the stored date (null: never marked). */
export function isSoldOut(
  soldOutOn: string | null,
  timezone: string,
  at: Date = new Date(),
): boolean {
  return soldOutOn !== null && soldOutOn === localDate(timezone, at);
}

/** The override price when there is one (0 is a real price), else the base. */
export function effectivePrice(base: number, override: number | null): number {
  return override ?? base;
}
