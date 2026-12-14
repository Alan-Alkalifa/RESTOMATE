/**
 * Cache tags of the menu (M2-BE-08). IDs only: no name, slug or other personal data in a tag.
 * Safe in a client component.
 */

/** The organization's menu: categories, items, variants, groups and modifiers. */
export const menuTag = (orgId: string) => `org:${orgId}:menu`;

/** One location's overrides: prices, hidden items and sold out. Refreshed by the sold-out toggle. */
export const overridesTag = (locationId: string) => `location:${locationId}:menu-overrides`;
