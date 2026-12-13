/** The cache tag of a location's areas. Every area write refreshes it. */
export function areasTag(locationId: string): string {
  return `location:${locationId}:areas`;
}

/** The cache tag of a location's tables. Every table write refreshes it. */
export function tablesTag(locationId: string): string {
  return `location:${locationId}:tables`;
}
