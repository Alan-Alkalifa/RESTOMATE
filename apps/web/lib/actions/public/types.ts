/** Public data for the marketing site (M1-BE-01). Safe to import in a client component. */

/**
 * The cache tag of `getPublicPackages()`. Whatever changes a package (create, edit, archive,
 * default, visibility, order) calls `updateTag(PUBLIC_PACKAGES_TAG)` from its Server Action.
 */
export const PUBLIC_PACKAGES_TAG = "packages:public";

/** The slug of the seeded Demo Restaurant. */
export const DEMO_SLUG = "demo";

export type PublicPackage = {
  /** Stable identifier. The database id is not public. */
  key: string;
  name: string;
  description: string | null;
  /** ISO 4217 code. */
  currency: string;
  /** Integers in the smallest unit of `currency` (IDR has no decimals). */
  priceMonthly: number;
  priceYearly: number;
  trialDays: number;
  /** `null` means unlimited. */
  limits: { locations: number | null; staff: number | null; tables: number | null };
  features: {
    onlinePayments: boolean;
    reservations: boolean;
    customers: boolean;
    customRoles: boolean;
    staffSchedules: boolean;
    advancedReports: boolean;
    csvExport: boolean;
    themeCustomization: boolean;
    customDomain: boolean;
    loyalty: boolean;
  };
};
