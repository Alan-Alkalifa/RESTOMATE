import { z } from "zod";
import { FEATURE_KEYS, type FeatureKey, UUID } from "../../../auth/keys";

/**
 * The one schema for creating and editing a package (M1-BE-06). Safe to import in a client
 * component. The limits mirror the database checks. Prices are whole rupiah (no decimals);
 * a null limit means unlimited.
 */

const MAX_INT = 2_147_483_647; // the columns are Postgres integers

const whole = (error: string, max = MAX_INT) =>
  z.number({ error }).int({ error }).min(0, { error }).max(max, { error });

const id = z.string({ error: "platform.package.invalid" }).regex(UUID, {
  error: "platform.package.invalid",
});

const features = z.object(
  Object.fromEntries(
    FEATURE_KEYS.map((key) => [key, z.boolean({ error: "platform.features.invalid" })]),
  ) as Record<FeatureKey, z.ZodBoolean>,
  { error: "platform.features.invalid" },
);

const fields = {
  name: z
    .string({ error: "platform.name.invalid" })
    .trim()
    .min(1, { error: "platform.name.invalid" })
    .max(80, { error: "platform.name.invalid" }),
  /** Empty means none. */
  description: z
    .string({ error: "platform.description.invalid" })
    .trim()
    .max(500, { error: "platform.description.invalid" })
    .nullable()
    .transform((d) => d || null),
  currency: z
    .string({ error: "platform.currency.invalid" })
    .regex(/^[A-Z]{3}$/, { error: "platform.currency.invalid" }),
  priceMonthly: whole("platform.price.invalid"),
  priceYearly: whole("platform.price.invalid"),
  trialDays: whole("platform.trial_days.invalid", 365),
  maxLocations: whole("platform.limit.invalid").nullable(),
  maxStaff: whole("platform.limit.invalid").nullable(),
  maxTables: whole("platform.limit.invalid").nullable(),
  features,
  isPublic: z.boolean({ error: "platform.field.invalid" }),
  sortOrder: z
    .number({ error: "platform.sort_order.invalid" })
    .int({ error: "platform.sort_order.invalid" })
    .min(-MAX_INT, { error: "platform.sort_order.invalid" })
    .max(MAX_INT, { error: "platform.sort_order.invalid" }),
};

/** The key is chosen on creation and never changes: code and links refer to it. */
export const createPackageSchema = z.object({
  key: z
    .string({ error: "platform.key.invalid" })
    .regex(/^[a-z][a-z0-9_]{1,31}$/, { error: "platform.key.invalid" }),
  ...fields,
});
export const updatePackageSchema = z.object({ packageId: id, ...fields });
export const packageIdSchema = z.object({ packageId: id });

export type CreatePackageInput = z.input<typeof createPackageSchema>;
export type UpdatePackageInput = z.input<typeof updatePackageSchema>;
export type PackageFields = z.output<z.ZodObject<typeof fields>>;

export type AdminPackage = PackageFields & {
  id: string;
  key: string;
  isActive: boolean;
  isDefault: boolean;
};
