import type { Locale } from "@/components/i18n/locale";

/** The public pages. Each language has its own address, so each can be indexed on its own. */
export const PAGES = ["home", "features", "pricing", "demo"] as const;
/** Terms and Privacy. Listed apart from `PAGES`: they stay out of the sitemap and search results while they are drafts. */
export const LEGAL_PAGES = ["terms", "privacy"] as const;
export type LegalPage = (typeof LEGAL_PAGES)[number];
export type MarketingPage = (typeof PAGES)[number] | LegalPage;

export const MARKETING_PATHS: Record<MarketingPage, Record<Locale, string>> = {
  home: { en: "/", id: "/id" },
  features: { en: "/features", id: "/id/features" },
  pricing: { en: "/pricing", id: "/id/pricing" },
  demo: { en: "/demo", id: "/id/demo" },
  terms: { en: "/terms", id: "/id/terms" },
  privacy: { en: "/privacy", id: "/id/privacy" },
};

export const pathFor = (page: MarketingPage, locale: Locale): string =>
  MARKETING_PATHS[page][locale];
