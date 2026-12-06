import type { Locale } from "@/components/i18n/locale";

/** The public pages. Each language has its own address, so each can be indexed on its own. */
export const PAGES = ["home", "features", "pricing", "demo"] as const;
export type MarketingPage = (typeof PAGES)[number];

export const MARKETING_PATHS: Record<MarketingPage, Record<Locale, string>> = {
  home: { en: "/", id: "/id" },
  features: { en: "/features", id: "/id/features" },
  pricing: { en: "/pricing", id: "/id/pricing" },
  demo: { en: "/demo", id: "/id/demo" },
};

export const pathFor = (page: MarketingPage, locale: Locale): string =>
  MARKETING_PATHS[page][locale];
