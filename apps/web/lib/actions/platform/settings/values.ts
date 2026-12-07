import {
  type PlatformSettings,
  defaultCurrenciesSchema,
  maintenanceBannerSchema,
  taxPresetsSchema,
} from "./schemas";

/** The keys of `platform_settings`. */
export const SETTING_KEYS = {
  signupEnabled: "signup_enabled",
  maintenanceBanner: "maintenance_banner",
  defaultCurrencies: "default_currencies",
  taxPresets: "tax_presets",
} as const;

export const PLATFORM_SETTINGS_TAG = "platform:settings";

type Rows = { key: string; value: unknown }[];

/**
 * Stored rows to typed settings. A missing row has its default. A stored value that does not parse
 * also falls back, except the signup flag: anything there but `true` means closed.
 */
export function readSettingRows(rows: Rows): PlatformSettings {
  const stored = new Map(rows.map((row) => [row.key, row.value]));
  const signup = stored.get(SETTING_KEYS.signupEnabled);
  const banner = maintenanceBannerSchema.safeParse(stored.get(SETTING_KEYS.maintenanceBanner));
  const currencies = defaultCurrenciesSchema.safeParse({
    currencies: stored.get(SETTING_KEYS.defaultCurrencies),
  });
  const presets = taxPresetsSchema.safeParse({ presets: stored.get(SETTING_KEYS.taxPresets) });
  return {
    signupEnabled: signup === undefined || signup === true,
    maintenanceBanner: banner.success
      ? banner.data
      : { enabled: false, level: "info", message: { en: "", id: "" } },
    defaultCurrencies: currencies.success ? currencies.data.currencies : ["IDR"],
    taxPresets: presets.success ? presets.data.presets : [],
  };
}
