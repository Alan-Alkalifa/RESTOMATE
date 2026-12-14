import type { Station } from "@/lib/actions/venue/read";
import type { CategoryStation } from "@/lib/actions/venue/stations";

/**
 * Where one category goes. `routed` follows its own route; `unassigned` has none and follows the
 * default; `off` has a route to a deactivated station, so it follows the default for now; `none`
 * means the location has no station at all.
 */
export type Routing =
  | { kind: "routed"; station: Station }
  | { kind: "unassigned"; fallback: Station }
  | { kind: "off"; station: Station; fallback: Station }
  | { kind: "none" };

export function routingOf(route: CategoryStation | undefined, stations: Station[]): Routing {
  const fallback = stations.find((s) => s.isDefault);
  if (!fallback) return { kind: "none" };
  const set = stations.find((s) => s.id === route?.routedStationId);
  if (!set) return { kind: "unassigned", fallback };
  return set.isActive ? { kind: "routed", station: set } : { kind: "off", station: set, fallback };
}

/** How many categories have this station set as their route. */
export const routedCount = (categories: CategoryStation[], stationId: string) =>
  categories.filter((c) => c.routedStationId === stationId).length;
