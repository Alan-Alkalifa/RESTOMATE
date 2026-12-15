import { LOCATION_PARAM } from "@/components/shell/location-param";
import { listLocations } from "@/lib/actions/organization/actions";

export type VenueSearch = Record<string, string | string[] | undefined>;
export type VenueLocation = { id: string; name: string };

/** The locations this member reaches, and the one in the URL (the shell's switcher sets it), else the first. */
export async function resolveVenueLocation(orgId: string, query: VenueSearch) {
  const locations = await listLocations({ orgId });
  if (!locations.ok) return { ok: false as const };
  const reachable: VenueLocation[] = locations.data.locations.map(({ id, name }) => ({ id, name }));
  const wanted = query[LOCATION_PARAM];
  const current = reachable.find((l) => l.id === wanted) ?? reachable[0] ?? null;
  return { ok: true as const, reachable, current };
}
