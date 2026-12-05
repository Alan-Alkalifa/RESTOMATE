import { z } from "zod";

/**
 * The platform settings (M1-BE-07): one schema each, shared by the forms and the server. Safe to
 * import in a client component. The schema's output is what `platform_settings.value` stores.
 */

export const BANNER_LEVELS = ["info", "warning", "critical"] as const;
export const BANNER_MESSAGE_MAX = 300;
export const MAX_CURRENCIES = 20;
export const MAX_TAX_PRESETS = 20;

const CURRENCIES = new Set(Intl.supportedValuesOf("currency"));

export const signupEnabledSchema = z.object({
  enabled: z.boolean({ error: "platform.signup.invalid" }),
});

const message = z
  .string({ error: "platform.banner.message.invalid" })
  .trim()
  .max(BANNER_MESSAGE_MAX, { error: "platform.banner.message.too_long" });

/** Both languages are required while the banner is on. */
export const maintenanceBannerSchema = z
  .object({
    enabled: z.boolean({ error: "platform.banner.invalid" }),
    level: z.enum(BANNER_LEVELS, { error: "platform.banner.level.invalid" }),
    message: z.object({ en: message, id: message }, { error: "platform.banner.message.invalid" }),
  })
  .superRefine((banner, ctx) => {
    if (!banner.enabled) return;
    for (const locale of ["en", "id"] as const) {
      if (!banner.message[locale]) {
        ctx.addIssue({
          code: "custom",
          path: ["message", locale],
          message: "platform.banner.message.required",
        });
      }
    }
  });

export const defaultCurrenciesSchema = z.object({
  currencies: z
    .array(
      z
        .string({ error: "platform.currencies.invalid" })
        .refine((c) => CURRENCIES.has(c), { error: "platform.currencies.invalid" }),
      { error: "platform.currencies.invalid" },
    )
    .min(1, { error: "platform.currencies.required" })
    .max(MAX_CURRENCIES, { error: "platform.currencies.too_many" })
    .refine((list) => new Set(list).size === list.length, {
      error: "platform.currencies.duplicate",
    }),
});

const taxPreset = z.object(
  {
    name: z
      .string({ error: "platform.tax.name.invalid" })
      .trim()
      .min(1, { error: "platform.tax.name.invalid" })
      .max(60, { error: "platform.tax.name.invalid" }),
    /** Basis points: 1000 is 10%. */
    rateBps: z
      .number({ error: "platform.tax.rate.invalid" })
      .int({ error: "platform.tax.rate.invalid" })
      .min(0, { error: "platform.tax.rate.invalid" })
      .max(10_000, { error: "platform.tax.rate.invalid" }),
    inclusive: z.boolean({ error: "platform.tax.inclusive.invalid" }),
  },
  { error: "platform.tax.invalid" },
);

export const taxPresetsSchema = z.object({
  presets: z
    .array(taxPreset, { error: "platform.tax.invalid" })
    .max(MAX_TAX_PRESETS, { error: "platform.tax.too_many" })
    .refine((list) => new Set(list.map((p) => p.name.toLowerCase())).size === list.length, {
      error: "platform.tax.duplicate",
    }),
});

export type MaintenanceBanner = z.output<typeof maintenanceBannerSchema>;
export type TaxPreset = z.output<typeof taxPreset>;

export type PlatformSettings = {
  signupEnabled: boolean;
  maintenanceBanner: MaintenanceBanner;
  defaultCurrencies: string[];
  taxPresets: TaxPreset[];
};

/** What anyone may see: the signup flag, and the banner while it is on. */
export type PublicSettings = {
  signupEnabled: boolean;
  maintenanceBanner: Pick<MaintenanceBanner, "level" | "message"> | null;
};

/** Field -> message keys, with the full path ("message.en", "presets.0.name") for the form. */
export function settingFieldErrors(error: z.ZodError): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const field = issue.path.join(".") || "form";
    const key = issue.message.startsWith("platform.") ? issue.message : "platform.field.invalid";
    const list = (out[field] ??= []);
    if (!list.includes(key)) list.push(key);
  }
  return out;
}
