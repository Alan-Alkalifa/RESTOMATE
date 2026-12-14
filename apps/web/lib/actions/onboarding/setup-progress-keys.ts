/**
 * Setup progress (M1-BE-03): the item keys, the answer's types and the cache tag. Safe to import in
 * a client component. The tag holds the org ID only.
 */

/** In the order the checklist shows them (PROJECT 5.2 step 7). */
export const SETUP_ITEMS = ["menu", "tables", "qr_codes", "invite_staff", "test_order"] as const;
export type SetupItemKey = (typeof SETUP_ITEMS)[number];

export type SetupItem = {
  key: SetupItemKey;
  done: boolean;
  /** False while the feature the item needs does not exist yet; `done` is then false. */
  available: boolean;
};
export type SetupProgress = {
  items: SetupItem[];
  /** Every available item is done: the dashboard hides the checklist. */
  complete: boolean;
};

/**
 * Refresh when an invitation is made, resent, revoked or accepted. Menu and table changes don't
 * refresh it: they show on a read within the cache window.
 */
export const setupProgressTag = (orgId: string) => `org:${orgId}:setup-progress`;
