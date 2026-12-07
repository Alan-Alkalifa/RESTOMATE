/** The cache tag of a location's areas. Every area write refreshes it. */
export function areasTag(locationId: string): string {
  return `location:${locationId}:areas`;
}
