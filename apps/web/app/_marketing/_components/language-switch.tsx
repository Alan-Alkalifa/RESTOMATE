"use client";

import { useRouter } from "next/navigation";
import { useI18n } from "@/components/i18n/provider";
import {
  LOCALES,
  LOCALE_COOKIE,
  LOCALE_COOKIE_MAX_AGE,
  LOCALE_NAMES,
  type Locale,
} from "@/components/i18n/locale";
import { pathFor, type MarketingPage } from "../_lib/paths";

/**
 * The marketing language switch. Unlike the app's, each language here is its own address, so it
 * goes to the same page in the other language. It also stores the choice, so signup and login follow.
 */
export function MarketingLanguageSwitch({ page }: { page: MarketingPage }) {
  const { locale, t } = useI18n();
  const router = useRouter();

  function choose(next: Locale) {
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=${LOCALE_COOKIE_MAX_AGE}; samesite=lax`;
    router.push(pathFor(page, next));
  }

  return (
    <label>
      <span className="sr-only">{t("language.label")}</span>
      <select
        value={locale}
        onChange={(event) => choose(event.target.value as Locale)}
        className="h-control-md min-h-touch max-w-full rounded-md border border-border-control bg-surface px-3 text-body-sm text-text"
      >
        {LOCALES.map((code) => (
          <option key={code} value={code} lang={code}>
            {LOCALE_NAMES[code]}
          </option>
        ))}
      </select>
    </label>
  );
}
