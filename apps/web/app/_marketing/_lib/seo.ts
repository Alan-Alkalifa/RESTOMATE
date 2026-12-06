import type { Metadata } from "next";
import { getAppEnv } from "@/lib/env";
import { LOCALES, type Locale } from "@/components/i18n/locale";
import { messages } from "@/messages";
import { createTranslate } from "@/components/i18n/translate";
import { LEGAL_DRAFT } from "./legal";
import { LEGAL_PAGES, pathFor, type MarketingPage } from "./paths";

/** The public site's origin: the app URL's scheme with the root domain. `null` when they are not set. */
export function siteOrigin(): string | null {
  try {
    const { NEXT_PUBLIC_APP_URL, NEXT_PUBLIC_ROOT_DOMAIN } = getAppEnv();
    return new URL(`${new URL(NEXT_PUBLIC_APP_URL).protocol}//${NEXT_PUBLIC_ROOT_DOMAIN}`).origin;
  } catch {
    return null;
  }
}

const OG_LOCALE: Record<Locale, string> = { en: "en_US", id: "id_ID" };

/** hreflang pairs for one page: both languages plus `x-default` (English). Addresses are relative to `metadataBase`. */
export function languageAlternates(page: MarketingPage): Record<string, string> {
  return {
    en: pathFor(page, "en"),
    id: pathFor(page, "id"),
    "x-default": pathFor(page, "en"),
  };
}

/** Title, description, canonical, hreflang and social tags for one page in one language. Indexable. */
export function marketingMetadata(locale: Locale, page: MarketingPage): Metadata {
  const t = createTranslate(locale, messages[locale]);
  const legal = (LEGAL_PAGES as readonly string[]).includes(page);
  const scope = legal ? `legal.${page}` : `marketing.${page}`;
  const title = t(`${scope}.meta.title`);
  const description = t(`${scope}.meta.description`);
  const other = LOCALES.find((l) => l !== locale)!;
  return {
    title,
    description,
    alternates: { canonical: pathFor(page, locale), languages: languageAlternates(page) },
    // Legal pages stay out of search until the project owner approves the text (`LEGAL_DRAFT`).
    robots: legal && LEGAL_DRAFT ? { index: false, follow: false } : { index: true, follow: true },
    openGraph: {
      type: "website",
      siteName: t("auth.screen.brand"),
      title,
      description,
      url: pathFor(page, locale),
      locale: OG_LOCALE[locale],
      alternateLocale: [OG_LOCALE[other]],
    },
  };
}
