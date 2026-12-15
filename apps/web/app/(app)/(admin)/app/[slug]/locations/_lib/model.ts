import type { ManagedLocation } from "@/lib/actions/locations/actions";
/** Active locations count toward the plan; a deactivated one does not. */
export function activeCount(locations: Pick<ManagedLocation, "isActive">[]): number {
  return locations.filter((l) => l.isActive).length;
}

export { errorMessageKey, fieldMessageKey } from "@/components/shell/action-error";
