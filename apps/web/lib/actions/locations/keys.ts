/** The cache tag of an organization's location data. Every location write refreshes it. */
export function locationsTag(orgId: string): string {
  return `org:${orgId}:locations`;
}
