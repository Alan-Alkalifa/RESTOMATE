import { Suspense } from "react";
import { getTranslate } from "@/components/i18n/server";
import { FreshOnReturn } from "@/components/shell/fresh-on-return";
import { Skeleton } from "@/components/ui/skeleton";
import { getPlatformSettings } from "@/lib/actions/platform/settings/actions";
import { LoadError } from "../tenants/_components/load-error";
import { BannerSetting } from "./_components/banner-setting";
import { CurrenciesSetting } from "./_components/currencies-setting";
import { SignupSetting } from "./_components/signup-setting";
import { TaxSetting } from "./_components/tax-setting";

/** The four platform settings, each with its own Save. Read fresh: a save must show at once. */
async function Settings() {
  const [{ t }, result] = await Promise.all([getTranslate(), getPlatformSettings()]);
  return (
    <FreshOnReturn fallback={<SettingsLoading />}>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-1">
          <h1 className="text-h1 text-text">{t("platform.settings.title")}</h1>
          <p className="text-body-sm text-text-secondary">{t("platform.settings.description")}</p>
        </div>
        {result.ok ? (
          // Keyed by the stored values, so each form starts again from what the server now holds.
          <>
            <SignupSetting
              key={`s-${result.data.signupEnabled}`}
              enabled={result.data.signupEnabled}
            />
            <BannerSetting
              key={`b-${JSON.stringify(result.data.maintenanceBanner)}`}
              banner={result.data.maintenanceBanner}
            />
            <CurrenciesSetting
              key={`c-${result.data.defaultCurrencies.join(",")}`}
              currencies={result.data.defaultCurrencies}
            />
            <TaxSetting
              key={`t-${JSON.stringify(result.data.taxPresets)}`}
              presets={result.data.taxPresets}
            />
          </>
        ) : (
          <LoadError titleKey="platform.settings.error.title" />
        )}
      </div>
    </FreshOnReturn>
  );
}

function SettingsLoading() {
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-4">
      <Skeleton className="h-9 w-1/3" />
      <Skeleton className="h-32 w-full" />
      <Skeleton className="h-64 w-full" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<SettingsLoading />}>
      <Settings />
    </Suspense>
  );
}
